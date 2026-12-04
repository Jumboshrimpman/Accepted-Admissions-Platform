import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  adminNotificationsTable,
  assignmentQuestionsTable,
  assignmentsTable,
  attemptsTable,
  bankQuestionsTable,
  curriculumBlocksTable,
  db,
  questionsTable,
  sessionsTable,
  tutorProfilesTable,
  usersTable,
} from "@workspace/db";
import {
  assignPreworkFromBank,
  loadRoutineSatFormPool,
  materializeHardSatQuestion,
  upsertBankRecords,
} from "./sat-bank-service.ts";
import { loadSeenSatBankUsage } from "./sat-bank-usage.ts";
import { filterUnseenBankItems } from "./student-question-usage.ts";
import { selectMichelleFutureHardPrework, selectRoutinePreworkFromOneForm } from "./sat-routine-form.ts";
import { isHardChallengeReserve } from "./sat-hard-reserve-plan.ts";
import { logger } from "./logger.ts";
import {
  composeOct30HardPrework,
  oct30HardRwBankRecords,
  oct30HardRwPreworkAction,
  oct30HardRwPreworkIsCurrent,
  planOct30HardRwBankWrite,
} from "./oct30-hard-rw.ts";
import { listLiveBeforeSessionHomework } from "./session-prework-live.ts";
import { inferSessionPreworkKind } from "./session-prework-dedupe.ts";
import { isT6MathModuleTitle } from "./t6-math-content.ts";
import {
  HARD_SAT_IN_SESSION_TIME_LIMIT_MINUTES,
  HARD_SAT_PREWORK_QUESTIONS,
  inSessionQuestionTargetForStudent,
  isRenderableHardSatItem,
  originalHardSatDateFromKey,
  originalHardSatDateKeyForSession,
  planHardSatSessionSets,
  sameSourceKeySet,
  satDifficultyForStudent,
  satSection,
  satSectionsForStudent,
  toRenderableHardSatInput,
  type SatPracticeSection,
  type HardSatCandidate,
  type SatDifficulty,
  isOfficialOneFormPreworkSet,
  isOfficialHardTailItem,
  isHardSatBankItem,
  officialSatCoordsFromSourceKey,
} from "./sat-set-difficulty.ts";
import {
  EUNICE_TUTOR_EMAIL,
  TAITO_STUDENT_EMAIL,
  matchesTaitoScheduledDate,
  normalizedSessionSubject,
} from "./session-schedule.ts";
import {
  MICHELLE_MAKAREM_USER_ID,
  MICHELLE_NOV16_SOPHIA_LAMAS_SESSION_ID,
  skipsAutoPrework,
} from "./no-auto-prework-clients.ts";
import { skipsAutoPreworkForTutor } from "./skips-auto-prework-tutors.ts";
import { isMichelleOriginalHardSourceKey } from "./michelle-sat-sections.ts";
import { formatMichelleHardAssignmentTitle } from "./michelle-hard-assignment-title.ts";
import { michelleXavierHardMathBankRecords } from "./michelle-xavier-hard-math.ts";
import { allCuratedRwSourceKeys } from "./michelle-sophia-lamas-curated-rw.ts";

const HARD_IN_SESSION_TITLE = "Hard SAT in-session";
const HARD_SAT_SHORTFALL_TITLE = "Hard SAT set needs questions";

function hardInSessionInstructions(target: number, original: boolean): string {
  const source = original
    ? `${target} hard module 2 questions written for this session.`
    : `${target} hard module 2 questions from official SAT practice tests the student has not already been assigned.`;
  return `${source} Work through them with your tutor. This is not a timed prediction quiz.`;
}

async function studentIdentity(clientUserId?: string | null): Promise<{
  email: string | null;
  displayName: string | null;
  userId: string | null;
  clerkUserId: string | null;
}> {
  if (!clientUserId) return { email: null, displayName: null, userId: null, clerkUserId: null };
  const [user] = await db
    .select({
      email: usersTable.email,
      displayName: usersTable.displayName,
      clerkUserId: usersTable.clerkUserId,
    })
    .from(usersTable)
    .where(eq(usersTable.id, clientUserId))
    .limit(1);
  return {
    email: user?.email ?? null,
    displayName: user?.displayName ?? null,
    userId: clientUserId,
    clerkUserId: user?.clerkUserId ?? null,
  };
}


async function tutorIdentity(tutorUserId?: string | null): Promise<{
  email: string | null;
  name: string | null;
}> {
  if (!tutorUserId) return { email: null, name: null };
  const [profile] = await db
    .select({ email: tutorProfilesTable.email, name: tutorProfilesTable.name })
    .from(tutorProfilesTable)
    .where(eq(tutorProfilesTable.userId, tutorUserId))
    .limit(1);
  if (profile?.email || profile?.name) {
    return { email: profile.email ?? null, name: profile.name ?? null };
  }
  const [user] = await db
    .select({ email: usersTable.email, displayName: usersTable.displayName })
    .from(usersTable)
    .where(eq(usersTable.id, tutorUserId))
    .limit(1);
  return { email: user?.email ?? null, name: user?.displayName ?? null };
}

async function hardPlanOptionsForSession(session: {
  dateTime?: Date;
  timezone?: string | null;
  clientUserId?: string | null;
  tutorUserId?: string | null;
  subject?: string | null;
  title?: string | null;
}): Promise<{
  originalDateKey: string | null;
  includeMichelleOriginalHard: boolean;
  balance: "sat" | "even";
  sections: readonly SatPracticeSection[];
}> {
  const identity = await studentIdentity(session.clientUserId);
  const tutor = await tutorIdentity(session.tutorUserId);
  const originalDateKey =
    session.dateTime && identity.email
      ? originalHardSatDateKeyForSession({
          dateTime: session.dateTime,
          timezone: session.timezone,
          email: identity.email,
          clientUserId: session.clientUserId,
        })
      : null;
  return {
    originalDateKey,
    includeMichelleOriginalHard: identity.userId === MICHELLE_MAKAREM_USER_ID && originalDateKey == null,
    balance: originalDateKey ? "even" : "sat",
    sections: satSectionsForStudent({
      email: identity.email,
      displayName: identity.displayName,
      userId: identity.userId,
      clerkUserId: identity.clerkUserId,
      sessionTitle: session.title,
      subject: session.subject ?? "SAT",
      session: session.dateTime ? { dateTime: session.dateTime, timezone: session.timezone } : null,
      tutorEmail: tutor.email,
      tutorName: tutor.name,
    }),
  };
}

export const HARD_SAT_NEEDS_QUESTIONS_SUMMARY =
  "This session still needs questions. The hard SAT bank could not fill the full pre-work set and the full in-session set, so no partial set was assigned and standard items were not used.";

/** Older prep blocks stored the canned sentence that blamed both sets. */
export function isStaleHardSatShortfallCopy(text: string | null | undefined): boolean {
  return /could not fill the full pre-work set and the full in-session set/i.test(text ?? "");
}

/**
 * Smallest one-form official pre-work that counts as complete for the
 * "needs questions" check. New sets are still drawn at 40; this only stops a
 * deliberately shorter set (a form with fewer unseen items left, 30-50 per the
 * pre-work title) from being reported as missing questions.
 */
export const HARD_SAT_PREWORK_MIN_COMPLETE = 30;

type SessionRow = typeof sessionsTable.$inferSelect;

export async function satDifficultyForSession(session: {
  subject: string;
  title: string;
  dateTime: Date;
  timezone?: string | null;
  clientUserId?: string | null;
}): Promise<SatDifficulty> {
  if (normalizedSessionSubject(session.subject) !== "SAT") return "standard";
  const identity = await studentIdentity(session.clientUserId);
  return satDifficultyForStudent({
    email: identity.email,
    displayName: identity.displayName,
    userId: identity.userId,
    clerkUserId: identity.clerkUserId,
    sessionTitle: session.title,
    subject: session.subject,
    session,
  });
}

export async function satSectionsForSession(session: {
  subject?: string | null;
  title?: string | null;
  dateTime?: Date;
  timezone?: string | null;
  clientUserId?: string | null;
  tutorUserId?: string | null;
}): Promise<readonly SatPracticeSection[]> {
  const identity = await studentIdentity(session.clientUserId);
  const tutor = await tutorIdentity(session.tutorUserId);
  return satSectionsForStudent({
    email: identity.email,
    displayName: identity.displayName,
    userId: identity.userId,
    clerkUserId: identity.clerkUserId,
    sessionTitle: session.title,
    subject: session.subject ?? "SAT",
    session: session.dateTime ? { dateTime: session.dateTime, timezone: session.timezone } : null,
    tutorEmail: tutor.email,
    tutorName: tutor.name,
  });
}

export async function inSessionTargetForSession(session: {
  subject: string;
  title: string;
  dateTime: Date;
  timezone?: string | null;
  clientUserId?: string | null;
}): Promise<number> {
  const identity = await studentIdentity(session.clientUserId);
  return inSessionQuestionTargetForStudent({
    email: identity.email,
    displayName: identity.displayName,
    userId: identity.userId,
    clerkUserId: identity.clerkUserId,
    sessionTitle: session.title,
    subject: session.subject,
    session,
  });
}

async function attemptCount(assignmentId: string): Promise<number> {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(attemptsTable)
    .where(eq(attemptsTable.assignmentId, assignmentId));
  return Number(count ?? 0);
}

async function assignmentQuestionCount(assignmentId: string): Promise<number> {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(assignmentQuestionsTable)
    .where(eq(assignmentQuestionsTable.assignmentId, assignmentId));
  return Number(count ?? 0);
}

/**
 * Archive a live pre-work row that has no attempts. Attempt rows are not rewritten.
 * The assignment row is locked for the count and the status change together, so a
 * start that references this assignment cannot land between the check and the archive.
 */
async function archiveUnattemptedAssignment(sessionId: string, assignmentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select id from assignments where id = ${assignmentId} for update`);
    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)` })
      .from(attemptsTable)
      .where(eq(attemptsTable.assignmentId, assignmentId));
    if (Number(count) > 0) return;
    await tx
      .update(assignmentsTable)
      .set({ status: "archived" })
      .where(
        and(
          eq(assignmentsTable.id, assignmentId),
          eq(assignmentsTable.sessionId, sessionId),
          ne(assignmentsTable.status, "archived"),
        ),
      );
  });
}

function sourceKeyFromQuestionTags(tags: unknown): string | null {
  if (!Array.isArray(tags)) return null;
  const tagged = tags.find(
    (tag): tag is string => typeof tag === "string" && /^(sat-pt|psat-pt|original-hard-)/i.test(tag),
  );
  if (tagged) return tagged;
  return typeof tags[0] === "string" ? tags[0] : null;
}

/**
 * Resolve official / original source keys for an assignment.
 * Some official extracts are attached to a `questions` row that is not the
 * bank's linkedQuestionId; fall back to the question's source-key tag.
 */
export async function sourceKeysForAssignment(assignmentId: string): Promise<string[]> {
  const rows = await db
    .select({
      linkedSourceKey: bankQuestionsTable.sourceKey,
      tags: questionsTable.tags,
      position: assignmentQuestionsTable.position,
    })
    .from(assignmentQuestionsTable)
    .innerJoin(questionsTable, eq(questionsTable.id, assignmentQuestionsTable.questionId))
    .leftJoin(
      bankQuestionsTable,
      eq(bankQuestionsTable.linkedQuestionId, assignmentQuestionsTable.questionId),
    )
    .where(eq(assignmentQuestionsTable.assignmentId, assignmentId))
    .orderBy(asc(assignmentQuestionsTable.position));
  return rows.flatMap((row) => {
    const key = row.linkedSourceKey || sourceKeyFromQuestionTags(row.tags);
    return key ? [key] : [];
  });
}

/** Official SAT (not PSAT) routine-form bank items, keyed to their practice form. */
async function officialSatFormByKey(): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (const item of await loadRoutineSatFormPool()) {
    const form = Number(item.practiceTestNumber);
    if (item.sourceKey && Number.isFinite(form) && form > 0) map.set(item.sourceKey, form);
  }
  return map;
}

async function hardPoolSourceKeys(): Promise<Set<string>> {
  const pool = await loadRenderableHardBank();
  return new Set(pool.map((item) => item.sourceKey));
}

function isMichelleHardPoolItem(item: {
  sourceKey?: string | null;
  section?: string | null;
  module?: number | string | null;
  questionNumber?: number | string | null;
}): boolean {
  if (isMichelleOriginalHardSourceKey(item.sourceKey)) return true;
  return isOfficialHardTailItem(item) || isHardSatBankItem({
    section: item.section,
    module: item.module as number | null,
    questionNumber: item.questionNumber as number | null,
  });
}

async function michelleHardPoolSourceKeys(): Promise<Set<string>> {
  const pool = await loadRenderableHardBank();
  return new Set(
    pool.filter((item) => isMichelleHardPoolItem(item)).map((item) => item.sourceKey),
  );
}

async function hardKeysForSession(session: { id: string; clientUserId?: string | null; subject: string; dateTime: Date; timezone?: string | null; status?: string | null; bookingStatus?: string | null; }): Promise<Set<string>> {
  const keys = isMichelleFutureHardSatSession(session)
    ? await michelleHardPoolSourceKeys()
    : await hardPoolSourceKeys();
  for (const key of allCuratedRwSourceKeys()) keys.add(key);
  return keys;
}

/** True only when every attached question is a renderable hard-pool item. */
async function classifyBankAssignment(
  assignmentId: string,
  hardKeys: ReadonlySet<string>,
  knownAttempts?: number,
): Promise<{
  keys: string[];
  questionCount: number;
  attempts: number;
  everyKeyIsHard: boolean;
}> {
  const keys = await sourceKeysForAssignment(assignmentId);
  const questionCount = await assignmentQuestionCount(assignmentId);
  const attempts = knownAttempts ?? (await attemptCount(assignmentId));
  const everyKeyIsHard =
    questionCount > 0 &&
    keys.length === questionCount &&
    keys.every((sourceKey) => hardKeys.has(sourceKey));
  return { keys, questionCount, attempts, everyKeyIsHard };
}

async function loadRenderableHardBank(): Promise<Array<HardSatCandidate & { bankId: string }>> {
  const rows = await db
    .select()
    .from(bankQuestionsTable)
    .orderBy(asc(bankQuestionsTable.position), asc(bankQuestionsTable.questionNumber));
  const selected: Array<HardSatCandidate & { bankId: string }> = [];
  for (const row of rows) {
    const item = toRenderableHardSatInput(row);
    if (!isRenderableHardSatItem(item)) continue;
    selected.push({
      id: row.id,
      bankId: row.id,
      sourceKey: row.sourceKey,
      section: row.section,
      module: Number(row.module),
      questionNumber: Number(row.questionNumber),
      practiceTestNumber: item.practiceTestNumber ?? null,
      examFamily: row.examFamily,
      sourceKind: row.sourceKind,
      domain: row.domain,
      linkedQuestionId: row.linkedQuestionId,
      prompt: row.prompt,
      stimulus: row.stimulus,
      choices: row.choices,
    });
  }
  return selected;
}

async function liveDuringAssignments(sessionId: string) {
  const rows = await db
    .select()
    .from(assignmentsTable)
    .where(
      and(
        eq(assignmentsTable.sessionId, sessionId),
        eq(assignmentsTable.deliveryPhase, "during_session"),
      ),
    )
    .orderBy(asc(assignmentsTable.createdAt));
  return rows.filter((row) => row.status !== "archived" && !isHardChallengeReserve(row));
}

async function markSessionNeedsHardQuestions(sessionId: string, summary: string) {
  const [existing] = await db
    .select()
    .from(curriculumBlocksTable)
    .where(
      and(
        eq(curriculumBlocksTable.sessionId, sessionId),
        eq(curriculumBlocksTable.kind, "adaptive_prep"),
      ),
    )
    .limit(1);
  const config = {
    title: "AI-native session plan",
    mode: "hard_bank",
    text: summary,
    needsQuestions: true,
  };
  if (existing) {
    await db
      .update(curriculumBlocksTable)
      .set({
        status: "published",
        visibility: "tutor",
        config,
        updatedAt: new Date(),
      })
      .where(eq(curriculumBlocksTable.id, existing.id));
    return;
  }
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(curriculumBlocksTable)
    .where(eq(curriculumBlocksTable.sessionId, sessionId));
  await db.insert(curriculumBlocksTable).values({
    sessionId,
    kind: "adaptive_prep",
    position: Number(count ?? 0),
    visibility: "tutor",
    status: "published",
    config,
  });
}

/** Idempotent admin-portal alert. Does not send email. */
export async function raiseHardSatShortfallAlert(session: SessionRow, detail: string): Promise<void> {
  await markSessionNeedsHardQuestions(session.id, HARD_SAT_NEEDS_QUESTIONS_SUMMARY);
  const already = await db
    .select({ id: adminNotificationsTable.id })
    .from(adminNotificationsTable)
    .where(
      and(
        eq(adminNotificationsTable.sessionId, session.id),
        eq(adminNotificationsTable.kind, "hard_sat_shortfall"),
        eq(adminNotificationsTable.status, "unread"),
      ),
    )
    .limit(1);
  if (already.length > 0) return;
  const administrators = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.role, "administrator"));
  if (administrators.length === 0) return;
  await db.insert(adminNotificationsTable).values(
    administrators.map((admin) => ({
      recipientUserId: admin.id,
      kind: "hard_sat_shortfall",
      sessionId: session.id,
      title: HARD_SAT_SHORTFALL_TITLE,
      message: `${session.title} still needs questions. ${detail}`,
      status: "unread" as const,
    })),
  );
}

export type HardSatAssignedSetCheck = {
  questionCount: number;
  everyKeyIsHard: boolean;
};

/**
 * Name only the hard set that is actually short, with the attached count and
 * the count that counts as full. A complete pre-work set is not described as
 * missing, and the note is about the question bank, not the student's work.
 */
export function hardSatShortfallNote(input: {
  preworkSets: readonly HardSatAssignedSetCheck[];
  inSessionSets: readonly HardSatAssignedSetCheck[];
  fullPrework: number;
  fullInSession: number;
  requirePrework?: boolean;
}): string | null {
  const lines: string[] = [];
  const describe = (
    label: string,
    sets: readonly HardSatAssignedSetCheck[],
    target: number,
  ) => {
    if (target <= 0) return;
    const complete = sets.some((set) => set.everyKeyIsHard && set.questionCount >= target);
    if (complete) return;
    const attached = sets.reduce((max, set) => Math.max(max, set.questionCount), 0);
    lines.push(`${label} has ${attached} of ${target} hard questions`);
  };
  if (input.requirePrework !== false) {
    describe("Pre-work set", input.preworkSets, input.fullPrework);
  }
  describe("In-session set", input.inSessionSets, input.fullInSession);
  if (lines.length === 0) return null;
  const which = lines.length === 1 ? "that set" : "those sets";
  return `${lines.join(". ")}. No partial or standard questions were added to ${which}.`;
}

/**
 * The empty-pool alert is stale only when one pre-work assignment and one
 * in-session assignment are each a full hard set. Question counts from
 * separate assignments do not add up, and a set counts only when every
 * attached question is in the hard pool. Tutors who assign their own modules
 * pass requirePrework false, so a missing pre-work set does not keep the alert.
 */
export function hardSatShortfallBlockedByAssignedSet(input: {
  preworkSets: readonly HardSatAssignedSetCheck[];
  inSessionSets: readonly HardSatAssignedSetCheck[];
  fullPrework: number;
  fullInSession: number;
  requirePrework?: boolean;
}): boolean {
  const oneFullHardSet = (sets: readonly HardSatAssignedSetCheck[], size: number) =>
    size > 0 && sets.some((set) => set.everyKeyIsHard && set.questionCount >= size);
  const preworkReady =
    input.requirePrework === false || oneFullHardSet(input.preworkSets, input.fullPrework);
  return preworkReady && oneFullHardSet(input.inSessionSets, input.fullInSession);
}

async function assignedHardSetChecks(session: SessionRow): Promise<{
  preworkSets: HardSatAssignedSetCheck[];
  inSessionSets: HardSatAssignedSetCheck[];
}> {
  const hardKeys = await hardKeysForSession(session);
  const live = await listLiveBeforeSessionHomework(session.id);
  // Official T6 math modules are not interchangeable with the hard pre-work set.
  const routine = live.filter(
    (row) => inferSessionPreworkKind(row) === "routine" && !isT6MathModuleTitle(row.title),
  );
  const officialForms = await officialSatFormByKey();
  const preworkSets: HardSatAssignedSetCheck[] = [];
  for (const row of routine) {
    const info = await classifyBankAssignment(row.id, hardKeys, row.attemptCount);
    preworkSets.push({
      questionCount: info.questionCount,
      everyKeyIsHard:
        info.everyKeyIsHard ||
        (!isMichelleFutureHardSatSession(session) &&
          isOfficialOneFormPreworkSet({
            keys: info.keys,
            questionCount: info.questionCount,
            fullCount: HARD_SAT_PREWORK_MIN_COMPLETE,
            officialFormByKey: officialForms,
          })),
    });
  }
  const inSessionSets: HardSatAssignedSetCheck[] = [];
  for (const row of await liveDuringAssignments(session.id)) {
    const info = await classifyBankAssignment(row.id, hardKeys);
    inSessionSets.push({
      questionCount: info.questionCount,
      everyKeyIsHard: info.everyKeyIsHard,
    });
  }
  return { preworkSets, inSessionSets };
}

/**
 * Mark unread "Hard SAT set needs questions" rows read.
 * Leaves "Oct 30 reading set left in place" unread. Does not email.
 */
export async function resolveHardSatShortfallAlert(sessionId: string): Promise<number> {
  const updated = await db
    .update(adminNotificationsTable)
    .set({ status: "read", readAt: new Date() })
    .where(
      and(
        eq(adminNotificationsTable.sessionId, sessionId),
        eq(adminNotificationsTable.kind, "hard_sat_shortfall"),
        eq(adminNotificationsTable.title, HARD_SAT_SHORTFALL_TITLE),
        eq(adminNotificationsTable.status, "unread"),
      ),
    )
    .returning({ id: adminNotificationsTable.id });
  let clearedNeedsQuestions = false;
  const [block] = await db
    .select()
    .from(curriculumBlocksTable)
    .where(
      and(
        eq(curriculumBlocksTable.sessionId, sessionId),
        eq(curriculumBlocksTable.kind, "adaptive_prep"),
      ),
    )
    .limit(1);
  if (block?.config && typeof block.config === "object" && !Array.isArray(block.config)) {
    const config = block.config as Record<string, unknown>;
    if (config.needsQuestions === true) {
      await db
        .update(curriculumBlocksTable)
        .set({
          config: { ...config, needsQuestions: false },
          updatedAt: new Date(),
        })
        .where(eq(curriculumBlocksTable.id, block.id));
      clearedNeedsQuestions = true;
    }
  }
  if (updated.length > 0 || clearedNeedsQuestions) {
    logger.info(
      { resolved: updated.length, clearedNeedsQuestions },
      "Hard SAT shortfall alert resolved",
    );
  }
  return updated.length;
}

async function suppressShortfallWhenAssigned(session: SessionRow, target: number): Promise<boolean> {
  const sets = await assignedHardSetChecks(session);
  if (
    !hardSatShortfallBlockedByAssignedSet({
      preworkSets: sets.preworkSets,
      inSessionSets: sets.inSessionSets,
      fullPrework: HARD_SAT_PREWORK_MIN_COMPLETE,
      fullInSession: target,
      requirePrework: !skipsAutoPreworkForTutor(session),
    })
  ) {
    return false;
  }
  await resolveHardSatShortfallAlert(session.id);
  return true;
}

export async function describeHardSatSessionPrep(session: SessionRow): Promise<{
  summary: string;
  duringAssignmentId: string | null;
  questionCount: number;
  preworkCount: number;
  needsQuestions: boolean;
}> {
  const target = await inSessionTargetForSession(session);
  const hardKeys = await hardKeysForSession(session);
  const live = await listLiveBeforeSessionHomework(session.id);
  const routine = live.filter(
    (row) => inferSessionPreworkKind(row) === "routine" && !isT6MathModuleTitle(row.title),
  );
  const officialForms = await officialSatFormByKey();
  const preworkSets: HardSatAssignedSetCheck[] = [];
  let preworkCount = 0;
  for (const row of routine) {
    const info = await classifyBankAssignment(row.id, hardKeys, row.attemptCount);
    preworkSets.push({
      questionCount: info.questionCount,
      everyKeyIsHard:
        info.everyKeyIsHard ||
        (!isMichelleFutureHardSatSession(session) &&
          isOfficialOneFormPreworkSet({
            keys: info.keys,
            questionCount: info.questionCount,
            fullCount: HARD_SAT_PREWORK_MIN_COMPLETE,
            officialFormByKey: officialForms,
          })),
    });
    preworkCount += info.questionCount;
  }
  const duringRows = await liveDuringAssignments(session.id);
  const inSessionSets: HardSatAssignedSetCheck[] = [];
  let duringAssignmentId: string | null = null;
  let questionCount = 0;
  let duringAttempted = false;
  for (const row of duringRows) {
    const info = await classifyBankAssignment(row.id, hardKeys);
    inSessionSets.push({
      questionCount: info.questionCount,
      everyKeyIsHard: info.everyKeyIsHard,
    });
    if (!duringAssignmentId) duringAssignmentId = row.id;
    questionCount += info.questionCount;
    if (info.attempts > 0) duringAttempted = true;
  }
  const requirePrework = !skipsAutoPreworkForTutor(session);
  const needsQuestions = !hardSatShortfallBlockedByAssignedSet({
    preworkSets,
    inSessionSets,
    fullPrework: HARD_SAT_PREWORK_MIN_COMPLETE,
    fullInSession: target,
    requirePrework,
  });
  if (duringAttempted && !needsQuestions) {
    return {
      summary: "In-session work already started, so the attached questions were left unchanged.",
      duringAssignmentId,
      questionCount,
      preworkCount,
      needsQuestions: false,
    };
  }
  const summary = needsQuestions
    ? (hardSatShortfallNote({
        preworkSets,
        inSessionSets,
        fullPrework: HARD_SAT_PREWORK_MIN_COMPLETE,
        fullInSession: target,
        requirePrework,
      }) ??
      "The hard SAT bank did not fill a short set. No partial or standard questions were added.")
    : `Hard SAT set: ${preworkCount} pre-work questions and ${questionCount} in-session module 2 questions. The in-session set is not timed.`;
  return { summary, duringAssignmentId, questionCount, preworkCount, needsQuestions };
}

const OCT30_READING_LEFT_TITLE = "Oct 30 reading set left in place";

async function sessionIsTaitoOct30Eunice(session: {
  subject: string;
  dateTime: Date;
  timezone?: string | null;
  clientUserId?: string | null;
  tutorUserId?: string | null;
}): Promise<boolean> {
  if (!session.clientUserId || !session.tutorUserId) return false;
  const [student] = await db
    .select({ email: usersTable.email })
    .from(usersTable)
    .where(eq(usersTable.id, session.clientUserId))
    .limit(1);
  const [tutor] = await db
    .select({ email: tutorProfilesTable.email })
    .from(tutorProfilesTable)
    .where(eq(tutorProfilesTable.userId, session.tutorUserId))
    .limit(1);
  return isTaitoOct30EuniceSession({
    subject: session.subject,
    dateTime: session.dateTime,
    timezone: session.timezone,
    studentEmail: student?.email,
    tutorEmail: tutor?.email,
    clientUserId: session.clientUserId,
  });
}

/**
 * Idempotent bank upsert for the 22 Oct 30 reading items.
 * The plan is logged before any write. Unchanged rows are not rewritten.
 */
export async function ensureOct30HardRwBank(): Promise<{
  insert: number;
  update: number;
  unchanged: number;
}> {
  const records = oct30HardRwBankRecords();
  const keys = records.map((record) => record.sourceKey);
  const existing = await db
    .select({
      sourceKey: bankQuestionsTable.sourceKey,
      prompt: bankQuestionsTable.prompt,
      stimulus: bankQuestionsTable.stimulus,
      correctAnswer: bankQuestionsTable.correctAnswer,
      choices: bankQuestionsTable.choices,
      officialExplanation: bankQuestionsTable.officialExplanation,
      skill: bankQuestionsTable.skill,
      domain: bankQuestionsTable.domain,
    })
    .from(bankQuestionsTable)
    .where(inArray(bankQuestionsTable.sourceKey, keys));
  const plan = planOct30HardRwBankWrite(existing, records);
  logger.info(
    { insert: plan.insert, update: plan.update, unchanged: plan.unchanged, dryRun: true },
    "Oct 30 hard reading bank plan",
  );
  if (plan.writeKeys.length === 0) return { insert: 0, update: 0, unchanged: plan.unchanged };
  const writing = new Set(plan.writeKeys);
  await upsertBankRecords(records.filter((record) => writing.has(record.sourceKey)));
  logger.info(
    { insert: plan.insert, update: plan.update, unchanged: plan.unchanged, dryRun: false },
    "Oct 30 hard reading bank applied",
  );
  return { insert: plan.insert, update: plan.update, unchanged: plan.unchanged };
}

/** In-app flag only. Does not email, and does not mark the session as missing questions. */
async function notifyOct30ReadingLeftInPlace(session: SessionRow): Promise<void> {
  const already = await db
    .select({ id: adminNotificationsTable.id })
    .from(adminNotificationsTable)
    .where(
      and(
        eq(adminNotificationsTable.sessionId, session.id),
        eq(adminNotificationsTable.kind, "hard_sat_shortfall"),
        eq(adminNotificationsTable.title, OCT30_READING_LEFT_TITLE),
      ),
    )
    .limit(1);
  if (already.length > 0) return;
  const administrators = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.role, "administrator"));
  if (administrators.length === 0) return;
  await db.insert(adminNotificationsTable).values(
    administrators.map((admin) => ({
      recipientUserId: admin.id,
      kind: "hard_sat_shortfall",
      sessionId: session.id,
      title: OCT30_READING_LEFT_TITLE,
      message:
        "The Oct 30 SAT pre-work already has attempts, so its reading-and-writing items were left in place.",
      status: "unread" as const,
    })),
  );
}

async function hardReserveSourceKeys(sessionId: string): Promise<Set<string>> {
  const rows = await db
    .select({ sourceKey: bankQuestionsTable.sourceKey })
    .from(assignmentQuestionsTable)
    .innerJoin(assignmentsTable, eq(assignmentsTable.id, assignmentQuestionsTable.assignmentId))
    .innerJoin(
      bankQuestionsTable,
      eq(bankQuestionsTable.linkedQuestionId, assignmentQuestionsTable.questionId),
    )
    .where(
      and(
        eq(assignmentsTable.sessionId, sessionId),
        eq(assignmentsTable.deliveryPhase, "during_session"),
        eq(assignmentsTable.hardChallengeReserve, true),
        ne(assignmentsTable.status, "archived"),
      ),
    );
  return new Set(rows.map((row) => row.sourceKey).filter((key): key is string => Boolean(key)));
}

type ClassifiedRoutinePrework = {
  row: { id: string };
  keys: string[];
  questionCount: number;
  attempts: number;
};

/**
 * Hard-student pre-work other than Oct 30: 40 questions from one official SAT
 * form the student has not used, seeded by the session id. Module 1 stays in
 * the draw. An unattempted set is replaced when it is not that draw, including
 * a previous module-2 hardest-first set and a seeded mini homework.
 * Attempted pre-work is left alone by the caller.
 */
async function assignOfficialFormPrework(
  session: SessionRow,
  actorUserId: string | null | undefined,
  classified: readonly ClassifiedRoutinePrework[],
): Promise<
  | { action: "unchanged"; assignmentId: string | null }
  | { action: "shortfall"; assignmentId: string | null }
  | { action: "assigned"; result: Awaited<ReturnType<typeof assignPreworkFromBank>> }
> {
  const replaceableIds = classified.map((item) => item.row.id);
  const seen = session.clientUserId
    ? await loadSeenSatBankUsage(session.clientUserId, replaceableIds)
    : { sourceKeys: new Set<string>(), practiceTests: new Set<number>() };
  const sections = await satSectionsForSession(session);
  const reserveKeys = await hardReserveSourceKeys(session.id);
  const duringKeys = new Set<string>();
  for (const row of await liveDuringAssignments(session.id)) {
    for (const sourceKey of await sourceKeysForAssignment(row.id)) {
      duringKeys.add(sourceKey);
    }
  }
  const sectionRestricted =
    (sections.includes("rw") && !sections.includes("math")) ||
    (sections.includes("math") && !sections.includes("rw"));
  const michelleHard = isMichelleFutureHardSatSession(session);
  // A full hard-tail Michelle set must stay put. Re-picking from the leftover
  // official pool can choose a different valid 40 and would churn on every deploy.
  const fullHard = classified.find(
    (item) =>
      item.everyKeyIsHard &&
      item.questionCount === HARD_SAT_PREWORK_QUESTIONS &&
      item.keys.length === HARD_SAT_PREWORK_QUESTIONS,
  );
  if (michelleHard && fullHard) {
    await resolveHardSatShortfallAlert(session.id);
    await applyMichelleHardAssignmentTitle(session, fullHard.row.id, "prework");
    return { action: "unchanged", assignmentId: fullHard.row.id };
  }
  const pool = michelleHard
    ? (await loadRenderableHardBank()).filter((item) => {
        if (originalHardSatDateFromKey(item.sourceKey)) return false;
        if (
          (item.sourceKind ?? "").trim().toLowerCase() === "original_hard" &&
          !isMichelleOriginalHardSourceKey(item.sourceKey)
        ) {
          return false;
        }
        if (item.sourceKey && reserveKeys.has(item.sourceKey)) return false;
        if (item.sourceKey && duringKeys.has(item.sourceKey)) return false;
        const section = satSection(item.section);
        if (sections.length === 1 && section !== sections[0]) return false;
        return isMichelleHardPoolItem(item);
      })
    : (await loadRoutineSatFormPool()).filter((item) => {
        if (item.sourceKey && reserveKeys.has(item.sourceKey)) return false;
        if (item.sourceKey && duringKeys.has(item.sourceKey)) return false;
        if (sections.includes("rw") && sections.includes("math")) return true;
        return sections.includes(item.section === "math" ? "math" : "rw");
      });
  const unseenPool = filterUnseenBankItems(
    pool.map((item) => item),
    seen,
  );
  const picked = michelleHard
    ? selectMichelleFutureHardPrework(unseenPool, {
        seed: session.id,
        usedPracticeTests: seen.practiceTests,
        excludeSourceKeys: seen.sourceKeys,
        sections,
      })
    : selectRoutinePreworkFromOneForm(unseenPool, {
        seed: session.id,
        usedPracticeTests: seen.practiceTests,
        requireFullCount: sectionRestricted,
      });
  if (picked.selected.length !== HARD_SAT_PREWORK_QUESTIONS) {
    await raiseHardSatShortfallAlert(
      session,
      michelleHard
        ? `The leftover hard official SAT pool has ${picked.selected.length} pre-work items available. A full set is ${HARD_SAT_PREWORK_QUESTIONS}. No partial set was assigned, and foundational questions were not used.`
        : `No official SAT practice form could supply ${HARD_SAT_PREWORK_QUESTIONS} questions. No partial set was assigned, and seeded mini homework was left in place.`,
    );
    return { action: "shortfall", assignmentId: classified[0]?.row.id ?? null };
  }
  const desiredKeys = picked.selected.flatMap((item) => (item.sourceKey ? [item.sourceKey] : []));
  const current = classified.find(
    (item) =>
      item.questionCount === desiredKeys.length &&
      desiredKeys.length === HARD_SAT_PREWORK_QUESTIONS &&
      sameSourceKeySet(item.keys, desiredKeys),
  );
  if (current) {
    await resolveHardSatShortfallAlert(session.id);
    return { action: "unchanged", assignmentId: current.row.id };
  }
  try {
    const result = await assignPreworkFromBank({
      sessionId: session.id,
      actorUserId,
      homeworkKind: "routine",
      mcqOnly: true,
      skipArchiveExisting: false,
      bankQuestionIds: picked.selected.map((item) => item.id),
      archiveAssignmentIds: replaceableIds,
      allowSingleSection: sectionRestricted,
      ...(michelleHard ? { difficulty: "hard" as const } : {}),
    });
    if (result.questionCount !== HARD_SAT_PREWORK_QUESTIONS) {
      await raiseHardSatShortfallAlert(
        session,
        `Pre-work assignment wrote ${result.questionCount} questions instead of ${HARD_SAT_PREWORK_QUESTIONS}.`,
      );
      return { action: "shortfall", assignmentId: result.assignmentId };
    }
    await resolveHardSatShortfallAlert(session.id);
    if (michelleHard && result.assignmentId) {
      await applyMichelleHardAssignmentTitle(session, result.assignmentId, "prework");
    }
    return { action: "assigned", result };
  } catch (err) {
    logger.warn({ err, sessionId: session.id, michelleHard }, "Official SAT form pre-work assign failed");
    await raiseHardSatShortfallAlert(
      session,
      michelleHard
        ? "The hard official SAT pre-work could not be assigned from the leftover hard pool."
        : "The official SAT form pre-work could not be assigned.",
    );
    return { action: "shortfall", assignmentId: classified[0]?.row.id ?? null };
  }
}

/**
 * Fill hard pre-work. Oct 30 keeps its official-math plus original-reading mix.
 * Every other hard session draws 40 questions from one unused official SAT form.
 * Attempted pre-work stays. A shortfall does not publish a partial set.
 */

async function applyMichelleHardAssignmentTitle(
  session: SessionRow,
  assignmentId: string,
  kind: "prework" | "in-session" | "reserve",
): Promise<void> {
  if (!isMichelleFutureHardSatSession(session)) return;
  const sections = await satSectionsForSession(session);
  const tutor = await tutorIdentity(session.tutorUserId);
  const title = formatMichelleHardAssignmentTitle({
    dateTime: session.dateTime,
    timezone: session.timezone,
    kind,
    tutorName: tutor.name,
    tutorEmail: tutor.email,
    sessionTitle: session.title,
    sections,
  });
  const subject =
    sections.length === 1 && sections[0] === "math"
      ? "SAT Math"
      : sections.length === 1 && sections[0] === "rw"
        ? "SAT English"
        : "SAT";
  await db
    .update(assignmentsTable)
    .set({ title, subject })
    .where(eq(assignmentsTable.id, assignmentId));
}

export async function ensureHardSatPrework(
  session: SessionRow,
  actorUserId?: string | null,
): Promise<
  | { action: "not-hard" }
  | { action: "blocked-by-attempts"; assignmentId: string | null; readingLeftInPlace?: boolean }
  | { action: "unchanged"; assignmentId: string | null }
  | { action: "unavailable"; assignmentId: string | null }
  | { action: "shortfall"; assignmentId: string | null }
  | {
      action: "assigned";
      result: Awaited<ReturnType<typeof assignPreworkFromBank>>;
    }
> {
  if ((await satDifficultyForSession(session)) !== "hard") {
    return { action: "not-hard" };
  }
  const oct30 = await sessionIsTaitoOct30Eunice(session);
  if (oct30) await ensureOct30HardRwBank();
  const target = await inSessionTargetForSession(session);
  const hardKeys = await hardKeysForSession(session);
  const live = await listLiveBeforeSessionHomework(session.id);
  const routine = live.filter(
    (row) => inferSessionPreworkKind(row) === "routine" && !isT6MathModuleTitle(row.title),
  );
  const classified = [];
  for (const row of routine) {
    classified.push({
      row,
      ...(await classifyBankAssignment(row.id, hardKeys, row.attemptCount)),
    });
  }
  const attempted = classified.filter((item) => item.attempts > 0);
  if (attempted.length > 0) {
    const hasFullHard = classified.some(
      (item) => item.everyKeyIsHard && item.keys.length === HARD_SAT_PREWORK_QUESTIONS,
    );
    const everyLiveSetIsHard = classified.every(
      (item) => item.questionCount === 0 || item.everyKeyIsHard,
    );
    if (!hasFullHard || !everyLiveSetIsHard) {
      if (!(await suppressShortfallWhenAssigned(session, target))) {
        await raiseHardSatShortfallAlert(
          session,
          `Pre-work already has attempts and is not a full hard set of ${HARD_SAT_PREWORK_QUESTIONS}. The attempted set was left in place.`,
        );
      }
    } else {
      await suppressShortfallWhenAssigned(session, target);
    }
    for (const item of classified) {
      if (item.attempts > 0 || item.questionCount === 0 || item.everyKeyIsHard) continue;
      await archiveUnattemptedAssignment(session.id, item.row.id);
    }
    let readingLeftInPlace = false;
    if (oct30 && !classified.some((item) => oct30HardRwPreworkIsCurrent(item.keys))) {
      readingLeftInPlace = true;
      await notifyOct30ReadingLeftInPlace(session);
    }
    return { action: "blocked-by-attempts", assignmentId: attempted[0]!.row.id, readingLeftInPlace };
  }
  if (!oct30) {
    return assignOfficialFormPrework(session, actorUserId, classified);
  }
  for (const item of classified) {
    if (item.questionCount > 0 && !item.everyKeyIsHard) {
      await archiveUnattemptedAssignment(session.id, item.row.id);
    }
  }
  const fullHard = classified.find(
    (item) => item.everyKeyIsHard && item.keys.length === HARD_SAT_PREWORK_QUESTIONS,
  );
  if (oct30) {
    const action = oct30HardRwPreworkAction({
      attemptCount: 0,
      assignmentKeyLists: classified.map((item) => item.keys),
    });
    if (action === "unchanged") {
      const current = classified.find((item) => oct30HardRwPreworkIsCurrent(item.keys));
      await suppressShortfallWhenAssigned(session, target);
      return { action: "unchanged", assignmentId: current?.row.id ?? null };
    }
  }
  const shortHard = classified.find(
    (item) => item.everyKeyIsHard && item.keys.length < HARD_SAT_PREWORK_QUESTIONS,
  );
  const replaceableIds = classified.map((item) => item.row.id);
  try {
    const seen = session.clientUserId
      ? await loadSeenSatBankUsage(session.clientUserId, replaceableIds)
      : { sourceKeys: new Set<string>(), practiceTests: new Set<number>() };
    const pool = filterUnseenBankItems(await loadRenderableHardBank(), seen);
    const planned = planHardSatSessionSets(pool, {
      excludeSourceKeys: seen.sourceKeys,
      seenPracticeTests: seen.practiceTests,
      preworkTarget: HARD_SAT_PREWORK_QUESTIONS,
      preworkMin: HARD_SAT_PREWORK_QUESTIONS,
      preworkMax: HARD_SAT_PREWORK_QUESTIONS,
      inSessionMax: target,
      ...(await hardPlanOptionsForSession(session)),
    });
    const duringRows = await liveDuringAssignments(session.id);
    let duringIsFullHard = false;
    for (const row of duringRows) {
      const info = await classifyBankAssignment(row.id, hardKeys);
      if (info.everyKeyIsHard && info.keys.length === target) duringIsFullHard = true;
    }
    const composed = oct30
      ? composeOct30HardPrework({
          pool,
          existingSourceKeys: classified.flatMap((item) => item.keys),
          excludeSourceKeys: seen.sourceKeys,
        })
      : null;
    const preworkItems = oct30 ? (composed?.complete ? composed.prework : []) : planned.prework;
    const inSessionReady = duringIsFullHard || planned.inSession.length === target;
    if (preworkItems.length !== HARD_SAT_PREWORK_QUESTIONS || !inSessionReady) {
      if (await suppressShortfallWhenAssigned(session, target)) {
        const keeper =
          classified.find((item) => item.questionCount >= HARD_SAT_PREWORK_QUESTIONS) ??
          classified[0];
        return { action: "unchanged", assignmentId: keeper?.row.id ?? shortHard?.row.id ?? null };
      }
      if (
        oct30 &&
        fullHard &&
        preworkItems.length !== HARD_SAT_PREWORK_QUESTIONS
      ) {
        // The Oct 30 mix needs 18 official math items. When that mix cannot be
        // built, keep the 40-question hard pre-work already on the session.
        // A shortfall return would skip the in-session set.
        return { action: "unchanged", assignmentId: fullHard.row.id };
      }
      if (shortHard) {
        await raiseHardSatShortfallAlert(
          session,
          `Pre-work has ${shortHard.keys.length} hard questions and was left unchanged. A full set is ${HARD_SAT_PREWORK_QUESTIONS} pre-work and ${target} in-session.`,
        );
        return { action: "unchanged", assignmentId: shortHard.row.id };
      }
      await raiseHardSatShortfallAlert(
        session,
        `The renderable hard pool has ${preworkItems.length} pre-work and ${planned.inSession.length} in-session items available. A full set is ${HARD_SAT_PREWORK_QUESTIONS} and ${target}. No partial set was assigned.`,
      );
      return { action: "shortfall", assignmentId: null };
    }
    const result = await assignPreworkFromBank({
      sessionId: session.id,
      actorUserId,
      homeworkKind: "routine",
      difficulty: "hard",
      mcqOnly: true,
      skipArchiveExisting: false,
      bankQuestionIds: preworkItems.map((item) => item.bankId),
      archiveAssignmentIds: replaceableIds,
    });
    if (result.questionCount !== HARD_SAT_PREWORK_QUESTIONS) {
      await raiseHardSatShortfallAlert(
        session,
        `Pre-work assignment wrote ${result.questionCount} questions instead of ${HARD_SAT_PREWORK_QUESTIONS}.`,
      );
      return { action: "shortfall", assignmentId: result.assignmentId };
    }
    await suppressShortfallWhenAssigned(session, target);
    return { action: "assigned", result };
  } catch {
    await raiseHardSatShortfallAlert(
      session,
      "The hard SAT pre-work set could not be assigned from the renderable pool.",
    );
    return { action: "shortfall", assignmentId: null };
  }
}

/**
 * Official hardest module 2 items for one session.
 * Excludes that session's pre-work, questions the student has already been
 * assigned, placeholders, and seeded originals.
 */
export async function officialHardInSessionItems(
  session: { id: string; clientUserId?: string | null; tutorUserId?: string | null; subject?: string; title?: string; dateTime?: Date; timezone?: string | null },
  ignoreAssignmentIds: readonly string[] = [],
): Promise<Array<HardSatCandidate & { bankId: string }>> {
  const live = await listLiveBeforeSessionHomework(session.id);
  const preworkKeys = new Set<string>();
  for (const row of live) {
    for (const sourceKey of await sourceKeysForAssignment(row.id)) {
      preworkKeys.add(sourceKey);
    }
  }
  const seen = session.clientUserId
    ? await loadSeenSatBankUsage(session.clientUserId, ignoreAssignmentIds)
    : { sourceKeys: new Set<string>(), practiceTests: new Set<number>() };
  const exclude = new Set<string>([...seen.sourceKeys, ...preworkKeys]);
  const rawPool = await loadRenderableHardBank();
  const michelleSession = session.dateTime && session.subject
    ? isMichelleFutureHardSatSession({
        id: session.id,
        clientUserId: session.clientUserId,
        subject: session.subject,
        dateTime: session.dateTime,
        timezone: session.timezone,
      })
    : session.clientUserId === MICHELLE_MAKAREM_USER_ID;
  const pool = filterUnseenBankItems(
    michelleSession ? rawPool.filter((item) => isMichelleHardPoolItem(item)) : rawPool,
    seen,
  );
  const target =
    session.dateTime && session.subject
      ? await inSessionTargetForSession({
          subject: session.subject,
          title: session.title ?? "",
          dateTime: session.dateTime,
          timezone: session.timezone,
          clientUserId: session.clientUserId,
        })
      : await inSessionTargetForSession({
          subject: "SAT",
          title: session.title ?? "",
          dateTime: new Date(),
          clientUserId: session.clientUserId,
        });
  return planHardSatSessionSets(pool, {
    excludeSourceKeys: exclude,
    seenPracticeTests: seen.practiceTests,
    preworkTarget: 0,
    preworkMin: 0,
    preworkMax: 0,
    inSessionMax: target,
    ...(await hardPlanOptionsForSession(session)),
  }).inSession;
}

async function writeOfficialHardInSession(
  duringId: string,
  items: ReadonlyArray<HardSatCandidate & { bankId: string }>,
): Promise<"attempted" | "unchanged" | "updated" | "archived"> {
  const [assignment] = await db
    .select({ status: assignmentsTable.status })
    .from(assignmentsTable)
    .where(eq(assignmentsTable.id, duringId))
    .limit(1);
  if (!assignment || assignment.status === "archived") return "archived";
  if ((await attemptCount(duringId)) > 0) return "attempted";
  const currentKeys = await sourceKeysForAssignment(duringId);
  if (currentKeys.length > 0) return "unchanged";
  const questionIds: string[] = [];
  for (const item of items) {
    questionIds.push(await materializeHardSatQuestion(item.id));
  }
  if ((await attemptCount(duringId)) > 0) return "attempted";
  const [stillLive] = await db
    .select({ status: assignmentsTable.status })
    .from(assignmentsTable)
    .where(eq(assignmentsTable.id, duringId))
    .limit(1);
  if (!stillLive || stillLive.status === "archived") return "archived";
  await db.delete(assignmentQuestionsTable).where(eq(assignmentQuestionsTable.assignmentId, duringId));
  for (const [index, questionId] of questionIds.entries()) {
    await db.insert(assignmentQuestionsTable).values({
      assignmentId: duringId,
      questionId,
      position: index,
      predictionFirst: false,
    });
  }
  return "updated";
}

async function ensureDuringAssignment(session: SessionRow, target: number) {
  const existing = await liveDuringAssignments(session.id);
  if (existing[0]) return existing[0];
  const [created] = await db
    .insert(assignmentsTable)
    .values({
      courseId: session.courseId,
      sessionId: session.id,
      deliveryPhase: "during_session",
      title: `${HARD_IN_SESSION_TITLE} (${target}) — ${session.title}`,
      subject: session.subject,
      instructions: hardInSessionInstructions(target, (await hardPlanOptionsForSession(session)).originalDateKey != null),
      status: "published",
      timeLimitMinutes: HARD_SAT_IN_SESSION_TIME_LIMIT_MINUTES,
      maxAttempts: 1,
    })
    .returning();
  return created!;
}


function sectionFromAssignedSourceKey(sourceKey: string): SatPracticeSection | null {
  const fromKey = officialSatCoordsFromSourceKey(sourceKey);
  if (fromKey?.section) return fromKey.section;
  const key = sourceKey.toLowerCase();
  if (key.includes("-math-") || key.includes("-math")) return "math";
  if (key.includes("-rw-") || key.includes("-rw")) return "rw";
  return null;
}

async function assignmentMatchesRequiredSections(
  assignmentId: string,
  sections: readonly SatPracticeSection[],
): Promise<boolean> {
  if (sections.length !== 1) return true;
  const required = sections[0]!;
  const keys = await sourceKeysForAssignment(assignmentId);
  const questionCount = await assignmentQuestionCount(assignmentId);
  if (keys.length === 0 || keys.length !== questionCount) return false;
  return keys.every((sourceKey) => sectionFromAssignedSourceKey(sourceKey) === required);
}

export async function ensureHardSatInSession(session: SessionRow): Promise<{
  status: "not-hard" | "attempted" | "unchanged" | "updated" | "unavailable";
  questionCount: number;
  duringAssignmentId: string | null;
}> {
  if (skipsAutoPrework(session)) {
    const liveDuring = await liveDuringAssignments(session.id);
    const current = liveDuring[0] ?? null;
    const questionCount = current ? await assignmentQuestionCount(current.id) : 0;
    return { status: "unchanged", questionCount, duringAssignmentId: current?.id ?? null };
  }
  if ((await satDifficultyForSession(session)) !== "hard") {
    return { status: "not-hard", questionCount: 0, duringAssignmentId: null };
  }
  const target = await inSessionTargetForSession(session);
  const hardKeys = await hardKeysForSession(session);
  const liveDuring = await liveDuringAssignments(session.id);
  const classified = [];
  for (const row of liveDuring) {
    classified.push({ row, ...(await classifyBankAssignment(row.id, hardKeys)) });
  }
  const attempted = classified.filter((item) => item.attempts > 0);
  if (attempted.length > 0) {
    const hasFullHard = classified.some(
      (item) => item.everyKeyIsHard && item.keys.length === target,
    );
    const everyLiveSetIsHard = classified.every(
      (item) => item.questionCount === 0 || item.everyKeyIsHard,
    );
    if (!hasFullHard || !everyLiveSetIsHard) {
      if (!(await suppressShortfallWhenAssigned(session, target))) {
        await raiseHardSatShortfallAlert(
          session,
          `In-session work already started and is not a full hard set of ${target}. The attempted set was left in place.`,
        );
      }
    } else {
      await suppressShortfallWhenAssigned(session, target);
    }
    for (const item of classified) {
      if (item.attempts > 0 || item.questionCount === 0 || item.everyKeyIsHard) continue;
      await archiveUnattemptedAssignment(session.id, item.row.id);
    }
    const primary = attempted[0]!;
    return {
      status: "attempted",
      questionCount: primary.keys.length,
      duringAssignmentId: primary.row.id,
    };
  }
  const sections = await satSectionsForSession(session);
  const replaceableIds: string[] = [];
  for (const item of classified) {
    if (item.attempts > 0 || item.questionCount === 0) continue;
    const sectionOk = await assignmentMatchesRequiredSections(item.row.id, sections);
    if (!item.everyKeyIsHard || !sectionOk) {
      await archiveUnattemptedAssignment(session.id, item.row.id);
      replaceableIds.push(item.row.id);
    }
  }
  const remaining = classified.filter((item) => !replaceableIds.includes(item.row.id));
  const fullHard = remaining.find((item) => item.everyKeyIsHard && item.keys.length === target);
  if (fullHard) {
    await suppressShortfallWhenAssigned(session, target);
    await applyMichelleHardAssignmentTitle(session, fullHard.row.id, "in-session");
    return {
      status: "unchanged",
      questionCount: fullHard.keys.length,
      duringAssignmentId: fullHard.row.id,
    };
  }
  const shortHard = remaining.find(
    (item) => item.everyKeyIsHard && item.keys.length < target,
  );
  try {
    const inSession = await officialHardInSessionItems(
      session,
      shortHard ? [...replaceableIds, shortHard.row.id] : replaceableIds,
    );
    if (inSession.length !== target) {
      if (await suppressShortfallWhenAssigned(session, target)) {
        const keeper = fullHard ?? shortHard ?? classified[0];
        return {
          status: "unchanged",
          questionCount: keeper?.questionCount ?? 0,
          duringAssignmentId: keeper?.row.id ?? null,
        };
      }
      if (shortHard) {
        await raiseHardSatShortfallAlert(
          session,
          `In-session has ${shortHard.keys.length} hard questions and was left unchanged. The target is ${target}.`,
        );
        return {
          status: "unchanged",
          questionCount: shortHard.keys.length,
          duringAssignmentId: shortHard.row.id,
        };
      }
      await raiseHardSatShortfallAlert(
        session,
        `The renderable hard pool can supply ${inSession.length} in-session questions. The target is ${target}. No partial in-session set was assigned.`,
      );
      return {
        status: "unavailable",
        questionCount: 0,
        duringAssignmentId: null,
      };
    }
    if (shortHard) {
      await archiveUnattemptedAssignment(session.id, shortHard.row.id);
    }
    const during = (await liveDuringAssignments(session.id))[0] ?? (await ensureDuringAssignment(session, target));
    const written = await writeOfficialHardInSession(during.id, inSession);
    if (written === "attempted" || written === "archived") {
      return {
        status: written === "archived" ? "unchanged" : "attempted",
        questionCount: (await sourceKeysForAssignment(during.id)).length,
        duringAssignmentId: written === "archived" ? null : during.id,
      };
    }
    await publishHardInSession(
      during.id,
      session.title,
      target,
      (await hardPlanOptionsForSession(session)).originalDateKey != null,
    );
    await suppressShortfallWhenAssigned(session, target);
    await applyMichelleHardAssignmentTitle(session, during.id, "in-session");
    return {
      status: written,
      questionCount: inSession.length,
      duringAssignmentId: during.id,
    };
  } catch {
    await raiseHardSatShortfallAlert(session, "The hard in-session set could not be assigned.");
    return {
      status: "unavailable",
      questionCount: 0,
      duringAssignmentId: null,
    };
  }
}

/** Fill an empty in-session assignment from the official hard pool. Assigned sets are not replaced. */
export async function fillUnattemptedOfficialHardInSession(
  session: SessionRow,
  duringId: string,
): Promise<number> {
  const [assignment] = await db
    .select({ status: assignmentsTable.status })
    .from(assignmentsTable)
    .where(eq(assignmentsTable.id, duringId))
    .limit(1);
  if (!assignment || assignment.status === "archived") return 0;
  if ((await attemptCount(duringId)) > 0) return 0;
  const currentKeys = await sourceKeysForAssignment(duringId);
  if (currentKeys.length > 0) return 0;
  const target = await inSessionTargetForSession(session);
  const items = await officialHardInSessionItems(session, [duringId]);
  if (items.length !== target) return 0;
  const written = await writeOfficialHardInSession(duringId, items);
  if (written !== "updated") return 0;
  return items.length;
}

async function publishHardInSession(
  assignmentId: string,
  sessionTitle: string,
  target: number,
  original: boolean,
) {
  const [assignment] = await db
    .select({ status: assignmentsTable.status })
    .from(assignmentsTable)
    .where(eq(assignmentsTable.id, assignmentId))
    .limit(1);
  if (!assignment || assignment.status === "archived") return;
  await db
    .update(assignmentsTable)
    .set({
      status: "published",
      title: `${HARD_IN_SESSION_TITLE} (${target}) — ${sessionTitle}`,
      instructions: hardInSessionInstructions(target, original),
      timeLimitMinutes: HARD_SAT_IN_SESSION_TIME_LIMIT_MINUTES,
    })
    .where(and(eq(assignmentsTable.id, assignmentId), ne(assignmentsTable.status, "archived")));
}

/**
 * Apply the hard pre-work and in-session sets for a session that qualifies.
 * Standard sessions, English sessions, and anything already attempted are unchanged.
 */
export async function ensureHardSatSessionSets(
  session: SessionRow,
  actorUserId?: string | null,
): Promise<{
  difficulty: SatDifficulty;
  inSessionStatus: "not-hard" | "attempted" | "unchanged" | "updated" | "unavailable" | null;
}> {
  const difficulty = await satDifficultyForSession(session);
  if (difficulty !== "hard") return { difficulty, inSessionStatus: null };
  const { ensureMichelleSophiaLamasCuratedRwSets } = await import(
    "./michelle-sophia-lamas-curated-sets.ts"
  );
  const curated = await ensureMichelleSophiaLamasCuratedRwSets(session);
  if (curated.action === "assigned" || curated.action === "unchanged") {
    return {
      difficulty,
      inSessionStatus: curated.action === "assigned" ? "updated" : "unchanged",
    };
  }
  if (curated.action === "blocked-by-attempts") {
    return { difficulty, inSessionStatus: "attempted" };
  }
  // skipped or exhausted: keep the existing official hard picker.
  // Clients with no automatic pre-work, and tutors who assign their own
  // modules, keep their in-session set only.
  const prework =
    skipsAutoPrework(session) || skipsAutoPreworkForTutor(session)
      ? null
      : await ensureHardSatPrework(session, actorUserId);
  const inSession = await ensureHardSatInSession(session);
  if (prework?.action === "shortfall" || inSession.status === "unavailable") {
    return { difficulty, inSessionStatus: "unavailable" };
  }
  if (inSession.duringAssignmentId) {
    await applyMichelleHardAssignmentTitle(session, inSession.duringAssignmentId, "in-session");
  }
  if (prework && "assignmentId" in prework && prework.assignmentId) {
    await applyMichelleHardAssignmentTitle(session, prework.assignmentId, "prework");
  }
  return { difficulty, inSessionStatus: inSession.status };
}

/** Taito's Oct 30 SAT hour with Eunice. Michelle's Oct 25 set is a different student. */
export function isTaitoOct30EuniceSession(input: {
  subject: string;
  dateTime: Date;
  timezone?: string | null;
  studentEmail?: string | null;
  tutorEmail?: string | null;
  clientUserId?: string | null;
}): boolean {
  if (normalizedSessionSubject(input.subject) !== "SAT") return false;
  if ((input.studentEmail ?? "").trim().toLowerCase() !== TAITO_STUDENT_EMAIL) return false;
  if ((input.tutorEmail ?? "").trim().toLowerCase() !== EUNICE_TUTOR_EMAIL) return false;
  return matchesTaitoScheduledDate(
    {
      dateTime: input.dateTime,
      timezone: input.timezone,
      email: input.studentEmail,
      clientUserId: input.clientUserId,
    },
    "2026-10-30",
  );
}

/**
 * Fill the in-session set only once a pre-work copy is already on the session.
 * A shortfall must not create a lone in-session set.
 */
export function taitoOct30PreworkAllowsInSession(
  action: "not-hard" | "blocked-by-attempts" | "unchanged" | "unavailable" | "shortfall" | "assigned",
): boolean {
  return action === "assigned" || action === "unchanged" || action === "blocked-by-attempts";
}

/**
 * Point Taito's Oct 30 pre-work at the hard reading set for that historical session
 * when that copy has no attempts. A started set is left in place and flagged.
 * A full hard pre-work that is already assigned stays when the Oct 30 mix
 * cannot be filled, and the in-session set is still written.
 * The in-session write runs only when exactly one live before-session set
 * is all hard and has at least 40 questions. A shorter all-hard set stays
 * a shortfall and does not get a lone in-session set.
 * Other sessions, including Michelle's Oct 25 set, stay.
 */
async function countLiveFullHardBeforeSessionSets(sessionId: string): Promise<number> {
  const hardKeys = await hardPoolSourceKeys();
  const live = await listLiveBeforeSessionHomework(sessionId);
  let count = 0;
  for (const row of live) {
    const info = await classifyBankAssignment(row.id, hardKeys, row.attemptCount);
    if (info.everyKeyIsHard && info.questionCount >= HARD_SAT_PREWORK_QUESTIONS) count += 1;
  }
  return count;
}

export async function ensureTaitoOct30HardPrework(): Promise<{
  action: "missing" | "unchanged" | "assigned" | "blocked" | "shortfall";
  readingLeftInPlace: boolean;
}> {
  const [student] = await db
    .select({ id: usersTable.id, email: usersTable.email })
    .from(usersTable)
    .where(eq(usersTable.email, TAITO_STUDENT_EMAIL))
    .limit(1);
  if (!student) return { action: "missing", readingLeftInPlace: false };
  const [tutor] = await db
    .select({ userId: tutorProfilesTable.userId, email: tutorProfilesTable.email })
    .from(tutorProfilesTable)
    .where(eq(tutorProfilesTable.email, EUNICE_TUTOR_EMAIL))
    .limit(1);
  if (!tutor?.userId) return { action: "missing", readingLeftInPlace: false };
  const sessions = await db
    .select()
    .from(sessionsTable)
    .where(
      and(
        eq(sessionsTable.clientUserId, student.id),
        eq(sessionsTable.tutorUserId, tutor.userId),
        ne(sessionsTable.status, "archived"),
      ),
    );
  const session = sessions.find((row) =>
    isTaitoOct30EuniceSession({
      subject: row.subject,
      dateTime: row.dateTime,
      timezone: row.timezone,
      studentEmail: student.email,
      tutorEmail: tutor.email,
      clientUserId: row.clientUserId,
    }),
  );
  if (!session) return { action: "missing", readingLeftInPlace: false };
  const result = await ensureHardSatPrework(session);
  const fullHardPreworkCount = await countLiveFullHardBeforeSessionSets(session.id);
  if (taitoOct30PreworkAllowsInSession(result.action) && fullHardPreworkCount === 1) {
    await ensureHardSatInSession(session);
  }
  const readingLeftInPlace =
    result.action === "blocked-by-attempts" && result.readingLeftInPlace === true;
  if (result.action === "assigned") return { action: "assigned", readingLeftInPlace };
  if (result.action === "blocked-by-attempts") return { action: "blocked", readingLeftInPlace };
  if (result.action === "shortfall" || (result.action === "unchanged" && fullHardPreworkCount !== 1)) {
    return { action: "shortfall", readingLeftInPlace: false };
  }
  return { action: "unchanged", readingLeftInPlace: false };
}


/** Idempotent upsert of Michelle's original hard SAT math items. */
export async function ensureMichelleXavierHardMathBank(): Promise<{ insertedOrUpdated: number }> {
  const records = michelleXavierHardMathBankRecords();
  const written = await upsertBankRecords(records);
  logger.info(
    { inserted: written.inserted, updated: written.updated },
    "Michelle Xavier hard math bank ready",
  );
  return { insertedOrUpdated: written.inserted + written.updated };
}

/** Michelle's already-assigned Nov 16 sets must never be auto-refreshed. */
export function isMichelleFutureHardSatSession(session: {
  id: string;
  clientUserId?: string | null;
  subject: string;
  dateTime: Date;
  timezone?: string | null;
  status?: string | null;
  bookingStatus?: string | null;
}): boolean {
  if (session.id === MICHELLE_NOV16_SOPHIA_LAMAS_SESSION_ID) return false;
  if (session.clientUserId !== MICHELLE_MAKAREM_USER_ID) return false;
  if ((session.status ?? "").trim() === "archived") return false;
  if ((session.bookingStatus ?? "").trim() === "cancelled") return false;
  if (skipsAutoPrework(session)) return false;
  return (
    satDifficultyForStudent({
      userId: session.clientUserId,
      subject: session.subject,
      session: { dateTime: session.dateTime, timezone: session.timezone },
    }) === "hard"
  );
}

/**
 * Replace unattempted non-hard sets on Michelle's later SAT sessions with hard
 * equivalents. Leaves completed attempts and the Nov 16 session untouched.
 * Reports a shortfall instead of padding with foundational questions.
 */
export async function ensureMichelleFutureHardSatSets(): Promise<{
  considered: number;
  shortfalls: number;
  results: Array<{
    sessionId: string;
    difficulty: SatDifficulty;
    inSessionStatus: "not-hard" | "attempted" | "unchanged" | "updated" | "unavailable" | null;
  }>;
}> {
  const sessions = await db
    .select()
    .from(sessionsTable)
    .where(
      and(
        eq(sessionsTable.clientUserId, MICHELLE_MAKAREM_USER_ID),
        ne(sessionsTable.id, MICHELLE_NOV16_SOPHIA_LAMAS_SESSION_ID),
        ne(sessionsTable.status, "archived"),
      ),
    );
  const results: Array<{
    sessionId: string;
    difficulty: SatDifficulty;
    inSessionStatus: "not-hard" | "attempted" | "unchanged" | "updated" | "unavailable" | null;
  }> = [];
  for (const session of sessions) {
    if (!isMichelleFutureHardSatSession(session)) continue;
    await ensureMichelleXavierHardMathBank();
    const result = await ensureHardSatSessionSets(session);
    if (!skipsAutoPrework(session)) {
      try {
        const { ensureHardChallengeReserve } = await import("./sat-hard-reserve.ts");
        await ensureHardChallengeReserve(session);
      } catch {
        // Reserve fill is best-effort on startup; a shortfall is logged by the helper.
      }
    }
    try {
      const { ensureMichelleSophiaLamasSatPrepSlidesSafe } = await import(
        "./michelle-sophia-lamas-sat-prep-slides.ts"
      );
      await ensureMichelleSophiaLamasSatPrepSlidesSafe(session.id);
    } catch {
      // Deck attach is best-effort; missing slides are retried on the next refresh.
    }
    results.push({
      sessionId: session.id,
      difficulty: result.difficulty,
      inSessionStatus: result.inSessionStatus,
    });
  }
  return {
    considered: results.length,
    shortfalls: results.filter((row) => row.inSessionStatus === "unavailable").length,
    results,
  };
}
