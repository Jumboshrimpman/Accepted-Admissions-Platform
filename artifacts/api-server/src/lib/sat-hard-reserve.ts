import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  assignmentQuestionsTable,
  assignmentsTable,
  attemptsTable,
  auditLogsTable,
  bankQuestionsTable,
  db,
  sessionsTable,
} from "@workspace/db";
import { MICHELLE_MAKAREM_USER_ID, skipsAutoPrework } from "./no-auto-prework-clients.ts";
import { isOfficialSatExtract } from "./sat-bank-diagnostic-quality.ts";
import { materializeHardSatQuestion } from "./sat-bank-service.ts";
import { loadSeenSatBankUsage } from "./sat-bank-usage.ts";
import { filterUnseenBankItems } from "./student-question-usage.ts";
import { sessionMeetingHasStarted } from "./assessment-analysis.ts";
import {
  CURATED_RW_IN_SESSION_QUESTIONS,
  isMichelleSophiaLamasCuratedRwSourceKey,
} from "./michelle-sophia-lamas-curated-rw.ts";
import { inSessionTargetForSession, satSectionsForSession, sourceKeysForAssignment } from "./sat-hard-sets.ts";
import { logger } from "./logger.ts";
import { normalizedSessionSubject } from "./session-schedule.ts";
import {
  HARD_CHALLENGE_FOLD_ACTION,
  HARD_RESERVE_DEFAULT,
  hardChallengeKeysToAttach,
  hardChallengeSelectionIsComplete,
  hardChallengeSourceKeysFromMetadata,
  inSessionQuizIsFullHardSet,
  isHardChallengeReserve,
  planHardChallengeWrite,
  selectHardReserve,
  type HardChallengeAssignmentRow,
  type HardReserveCandidate,
} from "./sat-hard-reserve-plan.ts";
import {
  HARD_SAT_IN_SESSION_TIME_LIMIT_MINUTES,
  isOfficialHardTailItem,
  isIeltsContent,
  isRenderableHardSatItem,
  isSatExamFamily,
  toRenderableHardSatInput,
} from "./sat-set-difficulty.ts";

export {
  HARD_CHALLENGE_FOLD_ACTION,
  HARD_CHALLENGE_TITLE_PREFIX,
  HARD_RESERVE_DEFAULT,
  HARD_RESERVE_MAX,
  decideHardReserveWrite,
  duringSessionAcceptsSessionWork,
  hardChallengeKeysToAttach,
  hardChallengeSelectionIsComplete,
  hardChallengeSetTitle,
  hardChallengeSourceKeysFromMetadata,
  inSessionQuizIsFullHardSet,
  hardChallengeTitleIsPrework,
  hardReserveTarget,
  isHardChallengeReserve,
  isHardChallengeSetTitle,
  planHardChallengeWrite,
  resolveDuringSessionAssignment,
  selectHardReserve,
} from "./sat-hard-reserve-plan.ts";
export type { HardReserveCandidate, HardReservePick } from "./sat-hard-reserve-plan.ts";

async function loadOfficialHardReservePool(): Promise<HardReserveCandidate[]> {
  const rows = await db
    .select()
    .from(bankQuestionsTable)
    .orderBy(asc(bankQuestionsTable.position), asc(bankQuestionsTable.questionNumber));
  const selected: HardReserveCandidate[] = [];
  for (const row of rows) {
    const item = toRenderableHardSatInput(row);
    if (!isRenderableHardSatItem(item)) continue;
    if (!isSatExamFamily(row.examFamily) || isIeltsContent(row)) continue;
    const official = isOfficialSatExtract(item);
    const michelleOriginal =
      (row.sourceKind ?? "").trim().toLowerCase() === "original_hard" &&
      (row.sourceKey ?? "").startsWith("original-hard-michelle-");
    if (!official && !michelleOriginal) continue;
    if (official && !isOfficialHardTailItem(item)) continue;
    selected.push({
      id: row.id,
      sourceKey: row.sourceKey,
      examFamily: row.examFamily,
      sourceKind: row.sourceKind,
      section: row.section,
      domain: row.domain,
      inHardPool: true,
      linkedQuestionId: row.linkedQuestionId,
      prompt: row.prompt,
      stimulus: row.stimulus,
      choices: row.choices,
    });
  }
  return selected;
}

async function sourceKeysOnSession(sessionId: string, client: SqlClient = db): Promise<Set<string>> {
  const assignments = await client
    .select({ id: assignmentsTable.id })
    .from(assignmentsTable)
    .where(
      and(eq(assignmentsTable.sessionId, sessionId), ne(assignmentsTable.status, "archived")),
    );
  const keys = new Set<string>();
  for (const row of assignments) {
    for (const sourceKey of await sourceKeysForAssignment(row.id)) {
      keys.add(sourceKey);
    }
  }
  return keys;
}

const SINGLE_IN_SESSION_TITLE = "Hard SAT in-session";

function singleInSessionTitle(count: number, sessionTitle: string): string {
  return `${SINGLE_IN_SESSION_TITLE} (${count}) — ${sessionTitle}`;
}

function singleInSessionInstructions(count: number): string {
  return `${count} hard module 2 questions from official SAT practice tests the student has not already been assigned. Work through them with your tutor. This is not a timed prediction quiz.`;
}

export type HardReserveResult = {
  action: "skipped" | "kept" | "created" | "shortfall";
  assignmentId: string | null;
  questionCount: number;
  shortfall: number;
  target: number;
};


type SqlClient = typeof db;

async function loadDuringRows(client: SqlClient, sessionId: string): Promise<HardChallengeAssignmentRow[]> {
  const rows = await client
    .select({
      id: assignmentsTable.id,
      title: assignmentsTable.title,
      status: assignmentsTable.status,
      hardChallengeReserve: assignmentsTable.hardChallengeReserve,
      createdAt: assignmentsTable.createdAt,
    })
    .from(assignmentsTable)
    .where(
      and(
        eq(assignmentsTable.sessionId, sessionId),
        eq(assignmentsTable.deliveryPhase, "during_session"),
      ),
    )
    .orderBy(asc(assignmentsTable.createdAt));
  if (rows.length === 0) return [];
  const counts = await client
    .select({
      assignmentId: attemptsTable.assignmentId,
      count: sql<number>`count(*)`,
    })
    .from(attemptsTable)
    .where(inArray(attemptsTable.assignmentId, rows.map((row) => row.id)))
    .groupBy(attemptsTable.assignmentId);
  const byId = new Map(counts.map((row) => [row.assignmentId, Number(row.count ?? 0)]));
  return rows.map((row) => ({ ...row, attemptCount: byId.get(row.id) ?? 0 }));
}

async function storedHardChallengeKeys(client: SqlClient, sessionId: string): Promise<string[] | null> {
  const [row] = await client
    .select({ metadata: auditLogsTable.metadata })
    .from(auditLogsTable)
    .where(
      and(
        eq(auditLogsTable.entityType, "session"),
        eq(auditLogsTable.entityId, sessionId),
        eq(auditLogsTable.action, HARD_CHALLENGE_FOLD_ACTION),
      ),
    )
    .orderBy(desc(auditLogsTable.createdAt))
    .limit(1);
  return hardChallengeSourceKeysFromMetadata(row?.metadata);
}

async function questionIdsOnSession(sessionId: string): Promise<Set<string>> {
  const rows = await db
    .select({ questionId: assignmentQuestionsTable.questionId })
    .from(assignmentQuestionsTable)
    .innerJoin(assignmentsTable, eq(assignmentsTable.id, assignmentQuestionsTable.assignmentId))
    .where(
      and(eq(assignmentsTable.sessionId, sessionId), ne(assignmentsTable.status, "archived")),
    );
  return new Set(rows.map((row) => row.questionId));
}

async function hardItemsForSourceKeys(sourceKeys: readonly string[]): Promise<HardReserveCandidate[]> {
  if (sourceKeys.length === 0) return [];
  const pool = await loadOfficialHardReservePool();
  const byKey = new Map(pool.map((item) => [item.sourceKey, item]));
  const ordered: HardReserveCandidate[] = [];
  for (const key of sourceKeys) {
    const item = byKey.get(key);
    if (item) ordered.push(item);
  }
  return ordered;
}

async function lockedSessionHasStarted(client: SqlClient, sessionId: string): Promise<boolean> {
  const [row] = await client
    .select({ dateTime: sessionsTable.dateTime })
    .from(sessionsTable)
    .where(eq(sessionsTable.id, sessionId))
    .limit(1);
  return sessionMeetingHasStarted(row?.dateTime);
}

async function quizIsFullHardSet(
  session: {
    subject: string;
    title: string;
    dateTime?: Date | string | null;
    timezone?: string | null;
    clientUserId?: string | null;
  },
  assignmentId: string,
  client: SqlClient = db,
): Promise<boolean> {
  const parsed = session.dateTime ? new Date(session.dateTime) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return false;
  const inSessionTarget = await inSessionTargetForSession({
    subject: session.subject || "SAT",
    title: session.title,
    dateTime: parsed,
    timezone: session.timezone,
    clientUserId: session.clientUserId,
  });
  const questionCount = await assignmentQuestionCount(assignmentId, client);
  const keys = await sourceKeysForAssignment(assignmentId);
  if (keys.length !== questionCount) return false;
  const rows =
    keys.length === 0
      ? []
      : await client
          .select()
          .from(bankQuestionsTable)
          .where(inArray(bankQuestionsTable.sourceKey, keys));
  const hardKeys = new Set<string>();
  let curatedHardCount = 0;
  for (const row of rows) {
    if (hardKeys.has(row.sourceKey)) continue;
    if (isMichelleSophiaLamasCuratedRwSourceKey(row.sourceKey)) {
      hardKeys.add(row.sourceKey);
      curatedHardCount += 1;
      continue;
    }
    const item = toRenderableHardSatInput(row);
    if (!isRenderableHardSatItem(item) || !isSatExamFamily(row.examFamily) || isIeltsContent(row)) continue;
    hardKeys.add(row.sourceKey);
  }
  return inSessionQuizIsFullHardSet({
    questionCount,
    hardSourceKeyCount: keys.filter((key) => hardKeys.has(key)).length,
    inSessionTarget,
    curatedHardCount: keys.filter((key) => isMichelleSophiaLamasCuratedRwSourceKey(key)).length || curatedHardCount,
    curatedFullCount: CURATED_RW_IN_SESSION_QUESTIONS,
  });
}

/**
 * Put hard-challenge questions on the session's one in-session quiz.
 * A live "Hard challenge set" row is left untouched. Quizzes with attempts
 * or a completed status are not changed, and no second quiz is created.
 */
export async function ensureHardChallengeReserve(session: {
  id: string;
  courseId: string;
  subject: string;
  title: string;
  clientUserId?: string | null;
  tutorUserId?: string | null;
  dateTime?: Date | string | null;
  timezone?: string | null;
}): Promise<HardReserveResult> {
  const target = HARD_RESERVE_DEFAULT;
  if (normalizedSessionSubject(session.subject) !== "SAT") {
    return { action: "skipped", assignmentId: null, questionCount: 0, shortfall: 0, target };
  }
  if (skipsAutoPrework(session)) {
    return { action: "skipped", assignmentId: null, questionCount: 0, shortfall: 0, target };
  }
  if (sessionMeetingHasStarted(session.dateTime)) {
    return { action: "skipped", assignmentId: null, questionCount: 0, shortfall: 0, target };
  }
  const during = await loadDuringRows(db, session.id);
  const plan = planHardChallengeWrite(during);
  if (plan.action === "keep-reserve") {
    const questionCount = await assignmentQuestionCount(plan.assignmentId);
    return {
      action: "kept",
      assignmentId: plan.assignmentId,
      questionCount,
      shortfall: Math.max(0, target - questionCount),
      target,
    };
  }
  if (plan.action === "leave-closed") {
    const questionCount = await assignmentQuestionCount(plan.assignmentId);
    return {
      action: "skipped",
      assignmentId: plan.assignmentId,
      questionCount,
      shortfall: 0,
      target,
    };
  }
  if (plan.action === "hold") {
    const questionCount = await assignmentQuestionCount(plan.assignmentId);
    return {
      action: "kept",
      assignmentId: plan.assignmentId,
      questionCount,
      shortfall: 0,
      target,
    };
  }

  const created = await db.transaction(async (tx) => {
    const runner = tx as unknown as SqlClient;
    await runner.execute(sql`select id from sessions where id = ${session.id} for update`);
    if (await lockedSessionHasStarted(runner, session.id)) {
      return { assignmentId: null as string | null, created: false };
    }
    const live = await loadDuringRows(runner, session.id);
    const again = planHardChallengeWrite(live);
    if (again.action !== "create-draft") {
      return { assignmentId: again.assignmentId, created: false };
    }
    const [assignment] = await runner
      .insert(assignmentsTable)
      .values({
        courseId: session.courseId,
        sessionId: session.id,
        deliveryPhase: "during_session",
        title: `During session practice — ${session.title}`,
        subject: session.subject || "SAT",
        instructions:
          "Work through these problems together with your tutor. Discuss, choose an answer, and record the outcome. This is collaborative session practice — not a timed prediction quiz.",
        status: "draft",
        timeLimitMinutes: HARD_SAT_IN_SESSION_TIME_LIMIT_MINUTES,
        maxAttempts: 1,
        hardChallengeReserve: false,
      })
      .returning({ id: assignmentsTable.id });
    return { assignmentId: assignment!.id, created: true };
  });
  return {
    action: created.created ? "created" : "kept",
    assignmentId: created.assignmentId,
    questionCount: 0,
    shortfall: 0,
    target,
  };
}

type HardChallengeSession = {
  id: string;
  courseId: string;
  subject: string;
  title: string;
  clientUserId?: string | null;
  tutorUserId?: string | null;
  dateTime?: Date | string | null;
  timezone?: string | null;
};

/**
 * Publish a draft in-session quiz and attach the full hard-challenge set.
 * Only the draft-to-published transition attaches. A quiz that already has an
 * attempt is published without new hard questions. A short pool writes nothing.
 * Releasing during the meeting still attaches; background setup does not.
 */
export async function attachHardChallengeOnRelease(
  client: SqlClient,
  session: HardChallengeSession,
  assignmentId: string,
): Promise<HardReserveResult> {
  const target = HARD_RESERVE_DEFAULT;
  const skipped = {
    action: "skipped" as const,
    assignmentId,
    questionCount: 0,
    shortfall: 0,
    target,
  };
  await client.execute(sql`select id from assignments where id = ${assignmentId} for update`);
  const [assignment] = await client
    .select({
      id: assignmentsTable.id,
      status: assignmentsTable.status,
      title: assignmentsTable.title,
      deliveryPhase: assignmentsTable.deliveryPhase,
      hardChallengeReserve: assignmentsTable.hardChallengeReserve,
      sessionId: assignmentsTable.sessionId,
    })
    .from(assignmentsTable)
    .where(eq(assignmentsTable.id, assignmentId))
    .limit(1);
  if (
    !assignment ||
    assignment.sessionId !== session.id ||
    assignment.deliveryPhase !== "during_session" ||
    isHardChallengeReserve(assignment)
  ) {
    return skipped;
  }
  const [{ count: attemptRows }] = await client
    .select({ count: sql<number>`count(*)` })
    .from(attemptsTable)
    .where(eq(attemptsTable.assignmentId, assignmentId));
  const wasDraft = (assignment.status ?? "").trim().toLowerCase() === "draft";
  if (!wasDraft) return skipped;
  await client
    .update(assignmentsTable)
    .set({ status: "published" })
    .where(eq(assignmentsTable.id, assignmentId));
  if (Number(attemptRows ?? 0) > 0) return skipped;
  if (normalizedSessionSubject(session.subject) !== "SAT" || skipsAutoPrework(session)) return skipped;
  if (await quizIsFullHardSet(session, assignmentId, client)) {
    return {
      action: "kept",
      assignmentId,
      questionCount: await assignmentQuestionCount(assignmentId, client),
      shortfall: 0,
      target,
    };
  }

  const stored = await storedHardChallengeKeys(client, session.id);
  const parsedDate = session.dateTime ? new Date(session.dateTime) : undefined;
  const sections = await satSectionsForSession({
    subject: session.subject,
    title: session.title,
    timezone: session.timezone,
    clientUserId: session.clientUserId,
    tutorUserId: session.tutorUserId,
    dateTime: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : undefined,
  });
  const includeMichelleOriginalHard = session.clientUserId === MICHELLE_MAKAREM_USER_ID;
  let planned: HardReserveCandidate[] = [];
  let shortfall = 0;
  if (stored) {
    planned = await hardItemsForSourceKeys(stored);
    shortfall = Math.max(0, target - planned.length);
  } else {
    const seen = session.clientUserId
      ? await loadSeenSatBankUsage(session.clientUserId, [])
      : {
          sourceKeys: new Set<string>(),
          practiceTests: new Set<number>(),
          questionIds: new Set<string>(),
          fingerprints: new Set<string>(),
        };
    const onSession = await sourceKeysOnSession(session.id, client);
    const exclude = new Set<string>([...seen.sourceKeys, ...onSession]);
    const pool = await loadOfficialHardReservePool();
    const unseenPool = filterUnseenBankItems(pool, {
      questionIds: seen.questionIds ?? new Set(),
      sourceKeys: seen.sourceKeys,
      fingerprints: seen.fingerprints ?? new Set(),
    });
    const picked = selectHardReserve(unseenPool, {
      seed: session.id,
      target,
      excludeSourceKeys: exclude,
      sections,
      includeMichelleOriginalHard,
    });
    planned = picked.selected;
    shortfall = picked.shortfall;
  }
  if (!hardChallengeSelectionIsComplete({ selected: planned.length, target, shortfall })) {
    logger.info(
      { sessionId: session.id, target, shortfall, selected: planned.length },
      "Hard challenge questions were not attached",
    );
    return {
      action: "shortfall",
      assignmentId,
      questionCount: 0,
      shortfall: Math.max(shortfall, target - planned.length),
      target,
    };
  }

  const presentKeys = await sourceKeysOnSession(session.id, client);
  const missingKeys = new Set(
    hardChallengeKeysToAttach(
      planned.map((item) => item.sourceKey),
      presentKeys,
    ),
  );
  const usedQuestionIds = await questionIdsOnSession(session.id);
  const questionIds: string[] = [];
  for (const item of planned) {
    if (!missingKeys.has(item.sourceKey)) continue;
    const questionId = await materializeHardSatQuestion(item.id);
    if (usedQuestionIds.has(questionId)) continue;
    usedQuestionIds.add(questionId);
    questionIds.push(questionId);
  }
  if (questionIds.length !== missingKeys.size) {
    return { action: "shortfall", assignmentId, questionCount: 0, shortfall: target, target };
  }
  const existing = await client
    .select({
      questionId: assignmentQuestionsTable.questionId,
      position: assignmentQuestionsTable.position,
    })
    .from(assignmentQuestionsTable)
    .where(eq(assignmentQuestionsTable.assignmentId, assignmentId));
  const already = new Set(existing.map((row) => row.questionId));
  let position = existing.reduce((max, row) => Math.max(max, Number(row.position ?? 0)), -1) + 1;
  let attached = 0;
  for (const questionId of questionIds) {
    if (already.has(questionId)) continue;
    await client
      .insert(assignmentQuestionsTable)
      .values({
        assignmentId,
        questionId,
        position,
        predictionFirst: false,
      })
      .onConflictDoNothing();
    already.add(questionId);
    position += 1;
    attached += 1;
  }
  if (!stored) {
    await client.insert(auditLogsTable).values({
      actorUserId: null,
      action: HARD_CHALLENGE_FOLD_ACTION,
      entityType: "session",
      entityId: session.id,
      metadata: { sourceKeys: planned.map((item) => item.sourceKey) },
    });
  }
  return {
    action: attached > 0 ? "created" : "kept",
    assignmentId,
    questionCount: planned.length,
    shortfall: 0,
    target,
  };
}

async function assignmentQuestionCount(assignmentId: string, client: SqlClient = db): Promise<number> {
  const [{ count }] = await client
    .select({ count: sql<number>`count(*)` })
    .from(assignmentQuestionsTable)
    .where(eq(assignmentQuestionsTable.assignmentId, assignmentId));
  return Number(count ?? 0);
}
