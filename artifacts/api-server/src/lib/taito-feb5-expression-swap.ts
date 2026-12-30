import { and, asc, eq, ne, sql } from "drizzle-orm";
import {
  assignmentQuestionsTable,
  assignmentsTable,
  attemptsTable,
  bankQuestionsTable,
  db,
  questionsTable,
  sessionsTable,
  usersTable,
} from "@workspace/db";
import { logger } from "./logger.ts";
import {
  materializeHardSatQuestion,
  upsertBankRecords,
} from "./sat-bank-service.ts";
import { loadSeenSatBankUsage } from "./sat-bank-usage.ts";
import {
  questionContentFingerprint,
  questionIsAlreadyAssignedToStudent,
} from "./student-question-fingerprint.ts";
import { TAITO_STUDENT_EMAIL } from "./session-schedule.ts";
import { taitoTerm3ExpressionBankRecords } from "./taito-term3-expression.ts";
import {
  TAITO_FEB5_ASSIGNMENT_PREFIX,
  TAITO_FEB5_QUIZ_COUNT,
  TAITO_FEB5_SESSION_ID,
  TAITO_TERM3_CLIENT_USER_ID,
  isHardExpressionCandidate,
  planTaitoFeb5ExpressionSwap,
  skillFromPrompt,
  type Feb5QuizItem,
  type Feb5SwapCandidate,
} from "./taito-feb5-expression-swap-plan.ts";

export {
  TAITO_FEB5_ASSIGNMENT_PREFIX,
  TAITO_FEB5_QUIZ_COUNT,
  TAITO_FEB5_SESSION_ID,
  TAITO_TERM3_CLIENT_USER_ID,
  feb5QuizAlreadySwapped,
  isHardExpressionCandidate,
  planTaitoFeb5ExpressionSwap,
  skillFromPrompt,
} from "./taito-feb5-expression-swap-plan.ts";
export type {
  Feb5QuizItem,
  Feb5SwapCandidate,
  Feb5SwapPlan,
} from "./taito-feb5-expression-swap-plan.ts";

async function ensureTerm3ExpressionBank(): Promise<void> {
  const records = taitoTerm3ExpressionBankRecords();
  const written = await upsertBankRecords(records);
  logger.info(
    { inserted: written.inserted, updated: written.updated },
    "Taito Term 3 expression bank ready",
  );
}

async function loadAssignmentItems(
  assignmentId: string,
): Promise<Feb5QuizItem[]> {
  const rows = await db
    .select({
      questionId: assignmentQuestionsTable.questionId,
      position: assignmentQuestionsTable.position,
      prompt: questionsTable.prompt,
      stimulus: questionsTable.stimulus,
      choices: questionsTable.choices,
      skill: questionsTable.skill,
      sourceKey: bankQuestionsTable.sourceKey,
      tags: questionsTable.tags,
      module: bankQuestionsTable.module,
      questionNumber: bankQuestionsTable.questionNumber,
      section: bankQuestionsTable.section,
      sourceKind: bankQuestionsTable.sourceKind,
    })
    .from(assignmentQuestionsTable)
    .innerJoin(
      questionsTable,
      eq(questionsTable.id, assignmentQuestionsTable.questionId),
    )
    .leftJoin(
      bankQuestionsTable,
      eq(
        bankQuestionsTable.linkedQuestionId,
        assignmentQuestionsTable.questionId,
      ),
    )
    .where(eq(assignmentQuestionsTable.assignmentId, assignmentId))
    .orderBy(asc(assignmentQuestionsTable.position));
  return rows.map((row) => {
    const tagged = Array.isArray(row.tags)
      ? row.tags.find(
          (tag): tag is string =>
            typeof tag === "string" &&
            /^(sat-pt|psat-pt|original-hard-)/i.test(tag),
        )
      : undefined;
    return {
      questionId: row.questionId,
      sourceKey: row.sourceKey || tagged || row.questionId,
      skill: skillFromPrompt(row.prompt, row.skill, row.stimulus),
      prompt: row.prompt,
      stimulus: row.stimulus,
      choices: row.choices,
      module: row.module,
      questionNumber: row.questionNumber,
      section: row.section,
      sourceKind: row.sourceKind,
    };
  });
}

async function loadExpressionCandidates(
  studentUserId: string,
  assignmentId: string,
): Promise<Feb5SwapCandidate[]> {
  const seen = await loadSeenSatBankUsage(studentUserId, [assignmentId]);
  const rows = await db.select().from(bankQuestionsTable);
  const candidates: Feb5SwapCandidate[] = [];
  for (const row of rows) {
    if (
      !isHardExpressionCandidate({
        sourceKey: row.sourceKey,
        sourceKind: row.sourceKind,
        section: row.section,
        module: Number(row.module),
        questionNumber: Number(row.questionNumber),
        skill: row.skill,
        prompt: row.prompt,
        stimulus: row.stimulus,
        examFamily: row.examFamily,
        practiceTestNumber: row.practiceTestNumber,
      })
    ) {
      continue;
    }
    if (
      questionIsAlreadyAssignedToStudent(
        {
          questionId: row.linkedQuestionId,
          sourceKey: row.sourceKey,
          prompt: row.prompt,
          stimulus: row.stimulus,
          choices: row.choices,
        },
        seen,
      )
    ) {
      continue;
    }
    candidates.push({
      bankId: row.id,
      sourceKey: row.sourceKey,
      skill: skillFromPrompt(row.prompt, row.skill, row.stimulus),
      prompt: row.prompt,
      stimulus: row.stimulus,
      choices: row.choices,
      official: (row.sourceKind ?? "").trim().toLowerCase() !== "original_hard",
      examFamily: row.examFamily,
      practiceTestNumber: row.practiceTestNumber,
    });
  }
  candidates.sort((left, right) => {
    if (left.official !== right.official) return left.official ? 1 : -1;
    return left.sourceKey.localeCompare(right.sourceKey);
  });
  return candidates;
}

export type TaitoFeb5SwapResult = {
  action: "missing" | "blocked" | "unchanged" | "replaced" | "skipped";
  reason: string | null;
  questionCount: number;
  assignmentId: string | null;
};

/**
 * Idempotent Feb 5 in-session swap. Touches one Taito assignment, and only
 * when that assignment has no attempts.
 */
export async function ensureTaitoFeb5ExpressionSwap(): Promise<TaitoFeb5SwapResult> {
  await ensureTerm3ExpressionBank();
  const [session] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.id, TAITO_FEB5_SESSION_ID))
    .limit(1);
  if (!session)
    return {
      action: "missing",
      reason: "session-not-found",
      questionCount: 0,
      assignmentId: null,
    };
  if (session.clientUserId !== TAITO_TERM3_CLIENT_USER_ID) {
    return {
      action: "skipped",
      reason: "wrong-client",
      questionCount: 0,
      assignmentId: null,
    };
  }
  const [student] = await db
    .select({ email: usersTable.email })
    .from(usersTable)
    .where(eq(usersTable.id, TAITO_TERM3_CLIENT_USER_ID))
    .limit(1);
  if ((student?.email ?? "").trim().toLowerCase() !== TAITO_STUDENT_EMAIL) {
    return {
      action: "skipped",
      reason: "wrong-student-email",
      questionCount: 0,
      assignmentId: null,
    };
  }
  const live = (
    await db
      .select()
      .from(assignmentsTable)
      .where(
        and(
          eq(assignmentsTable.sessionId, TAITO_FEB5_SESSION_ID),
          eq(assignmentsTable.deliveryPhase, "during_session"),
          ne(assignmentsTable.status, "archived"),
        ),
      )
  ).filter(
    (row) =>
      !row.hardChallengeReserve &&
      row.id.startsWith(TAITO_FEB5_ASSIGNMENT_PREFIX),
  );
  const assignment =
    live.find((row) => /^Hard SAT in-session \(20\)/.test(row.title)) ??
    live[0] ??
    null;
  if (!assignment) {
    return {
      action: "missing",
      reason: "assignment-not-found",
      questionCount: 0,
      assignmentId: null,
    };
  }
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(attemptsTable)
    .where(eq(attemptsTable.assignmentId, assignment.id));
  const attemptCount = Number(count ?? 0);
  const items = await loadAssignmentItems(assignment.id);
  const candidates = await loadExpressionCandidates(
    TAITO_TERM3_CLIENT_USER_ID,
    assignment.id,
  );
  const plan = planTaitoFeb5ExpressionSwap({ attemptCount, items, candidates });
  if (plan.action !== "replace") {
    return {
      action: plan.action === "blocked" ? "blocked" : "unchanged",
      reason: plan.reason,
      questionCount: items.length,
      assignmentId: assignment.id,
    };
  }
  const fingerprints = new Set<string>();
  for (const item of [...plan.keep, ...plan.add]) {
    const fingerprint = questionContentFingerprint(item);
    if (fingerprints.has(fingerprint)) {
      return {
        action: "blocked",
        reason: "duplicate-content",
        questionCount: items.length,
        assignmentId: assignment.id,
      };
    }
    fingerprints.add(fingerprint);
  }
  const questionIds: string[] = [];
  for (const item of plan.keep) questionIds.push(item.questionId);
  for (const item of plan.add)
    questionIds.push(await materializeHardSatQuestion(item.bankId));
  if (questionIds.length !== TAITO_FEB5_QUIZ_COUNT) {
    return {
      action: "blocked",
      reason: "materialize-count",
      questionCount: items.length,
      assignmentId: assignment.id,
    };
  }
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`select id from assignments where id = ${assignment.id} for update`,
    );
    const [{ count: lockedCount }] = await tx
      .select({ count: sql<number>`count(*)` })
      .from(attemptsTable)
      .where(eq(attemptsTable.assignmentId, assignment.id));
    if (Number(lockedCount ?? 0) > 0) return;
    await tx
      .delete(assignmentQuestionsTable)
      .where(eq(assignmentQuestionsTable.assignmentId, assignment.id));
    for (const [index, questionId] of questionIds.entries()) {
      await tx.insert(assignmentQuestionsTable).values({
        assignmentId: assignment.id,
        questionId,
        position: index,
        predictionFirst: false,
      });
    }
  });
  const [{ count: afterAttempts }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(attemptsTable)
    .where(eq(attemptsTable.assignmentId, assignment.id));
  if (Number(afterAttempts ?? 0) > 0) {
    return {
      action: "blocked",
      reason: "attempted-during-write",
      questionCount: items.length,
      assignmentId: assignment.id,
    };
  }
  logger.info(
    {
      assignmentId: assignment.id,
      removed: plan.remove.map((item) => item.sourceKey),
      added: plan.add.map((item) => item.sourceKey),
    },
    "Taito Feb 5 in-session expression swap applied",
  );
  return {
    action: "replaced",
    reason: plan.reason,
    questionCount: TAITO_FEB5_QUIZ_COUNT,
    assignmentId: assignment.id,
  };
}
