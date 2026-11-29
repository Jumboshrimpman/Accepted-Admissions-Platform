/**
 * Incomplete pre-work listed inside a session reminder.
 * Published before-session work only. Resolved quizzes and the tutor-held
 * hard challenge reserve are omitted. Hard SAT and IELTS pre-work stay.
 * Question totals use the same gates students see.
 */

// @ts-expect-error Node's strip-types runner resolves the source extension directly.
import { isStudentAnswerableQuizQuestion } from "../../../accepted-admissions/src/lib/quiz-figure-primary.ts";
// @ts-expect-error Node's strip-types runner resolves the source extension directly.
import { assignmentQuestionShape } from "./assignment-visibility.ts";
// @ts-expect-error Node's strip-types runner resolves the source extension directly.
import { isCuratedFullLengthPracticeQuestion } from "./curated-full-length.ts";
// @ts-expect-error Node's strip-types runner resolves the source extension directly.
import { PREWORK_REMINDER_PORTAL_BASE_URL } from "./prework-reminders.ts";
// @ts-expect-error Node's strip-types runner resolves the source extension directly.
import { isStudentUsableServedQuestion } from "./sat-bank-diagnostic-quality.ts";
// @ts-expect-error Node's strip-types runner resolves the source extension directly.
import { isHardChallengeReserve } from "./sat-hard-reserve-plan.ts";
// @ts-expect-error Node's strip-types runner resolves the source extension directly.
import { isRecordedAnswer } from "./student-attempt-guards.ts";
// @ts-expect-error Node's strip-types runner resolves the source extension directly.
import { isXavierAuthoredFollowUpQuestion } from "./xavier-follow-up-content.ts";

export type ReminderPreworkChoice = { id?: string | null; label?: string | null; text?: string | null };

export type ReminderPreworkQuestion = {
  id: string;
  reviewStatus?: string | null;
  prompt?: string | null;
  stimulus?: string | null;
  choices?: ReminderPreworkChoice[] | null;
  presentation?: string | null;
  questionType?: string | null;
  curated?: boolean | null;
  correctAnswer?: string | null;
  subject?: string | null;
  domain?: string | null;
  section?: string | null;
  examFamily?: string | null;
  tags?: string[] | null;
  skill?: string | null;
  difficulty?: string | null;
  explanation?: string | null;
  extractGaps?: Record<string, unknown> | null;
  position?: number | null;
  predictionFirst?: boolean | null;
};

export type ReminderPreworkAttempt = {
  status: string;
  startedAt: Date | string;
  answers: Array<{ questionId: string; finalAnswer?: string | null }>;
};

export type ReminderPreworkAssignment = {
  id: string;
  sessionId?: string | null;
  title: string;
  deliveryPhase?: string | null;
  status?: string | null;
  assignedStudentUserId?: string | null;
  hardChallengeReserve?: boolean | null;
  resolved?: boolean;
  questions: ReminderPreworkQuestion[];
  attempts: ReminderPreworkAttempt[];
};

export type SessionReminderPreworkItem = {
  assignmentId: string;
  title: string;
  statusLabel: string;
  tutorStatus: string;
  href: string;
};

export const SESSION_REMINDER_NO_PREWORK = "No pre-work assigned for this session.";

export type SessionReminderPreworkSummary = {
  items: SessionReminderPreworkItem[];
  total: number;
  incomplete: number;
  /** True when this session has no published, non-reserve pre-work. */
  noneAssigned: boolean;
  tutorLine: string | null;
};

const DONE_ATTEMPT = new Set(["submitted", "expired"]);

export function sessionReminderQuizUrl(assignmentId: string): string {
  return `${PREWORK_REMINDER_PORTAL_BASE_URL}/portal/assignments/${assignmentId}`;
}

/**
 * Count a question only when the student quiz would show it.
 * The serve list is reviewed or approved, and usable or an authored/curated
 * exception. The page then drops anything `isStudentAnswerableQuizQuestion`
 * rejects on the shaped item. Both have to pass.
 */
export function sessionReminderQuestionCounts(question: ReminderPreworkQuestion, index = 0): boolean {
  const review = (question.reviewStatus ?? "").trim().toLowerCase();
  if (review !== "reviewed" && review !== "approved") return false;
  const served =
    isStudentUsableServedQuestion({
      id: question.id,
      prompt: question.prompt,
      stimulus: question.stimulus,
      choices: question.choices,
      questionType: question.questionType,
      correctAnswer: question.correctAnswer,
      subject: question.subject,
      domain: question.domain,
      section: question.section,
      examFamily: question.examFamily,
    }) ||
    isXavierAuthoredFollowUpQuestion(question) ||
    isCuratedFullLengthPracticeQuestion(question);
  if (!served) return false;
  const shaped = assignmentQuestionShape(
    {
      id: question.id,
      subject: question.subject,
      questionType: question.questionType,
      prompt: question.prompt,
      stimulus: question.stimulus,
      choices: question.choices,
      correctAnswer: question.correctAnswer,
      explanation: question.explanation,
      skill: question.skill,
      domain: question.domain,
      difficulty: question.difficulty,
      tags: question.tags,
      extractGaps: question.extractGaps,
    },
    { position: question.position ?? index, predictionFirst: question.predictionFirst },
  );
  return isStudentAnswerableQuizQuestion(shaped);
}

function attemptTime(value: Date | string): number {
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isNaN(time) ? 0 : time;
}

function latestAttempt(attempts: readonly ReminderPreworkAttempt[]): ReminderPreworkAttempt | null {
  if (attempts.length === 0) return null;
  return [...attempts].sort((left, right) => attemptTime(right.startedAt) - attemptTime(left.startedAt))[0] ?? null;
}

function answeredCount(
  attempt: ReminderPreworkAttempt | null,
  countableIds: ReadonlySet<string>,
): number {
  if (!attempt) return 0;
  let count = 0;
  const seen = new Set<string>();
  for (const answer of attempt.answers) {
    if (!countableIds.has(answer.questionId) || seen.has(answer.questionId)) continue;
    if (!isRecordedAnswer(answer.finalAnswer)) continue;
    seen.add(answer.questionId);
    count += 1;
  }
  return count;
}

function statusCopy(input: {
  kind: "not_started" | "active" | "paused";
  answered: number;
  total: number;
}): { statusLabel: string; tutorStatus: string } {
  if (input.kind === "not_started") {
    return { statusLabel: "Not started", tutorStatus: "not started" };
  }
  const progress = `${input.answered} of ${input.total} answered`;
  if (input.kind === "paused") {
    return {
      statusLabel: `In progress — ${progress} (Resume)`,
      tutorStatus: `paused, ${input.answered} of ${input.total}`,
    };
  }
  return {
    statusLabel: `In progress — ${progress}`,
    tutorStatus: `in progress, ${input.answered} of ${input.total}`,
  };
}

function listedPrework(
  assignment: ReminderPreworkAssignment,
  studentUserId: string,
  sessionId: string,
): boolean {
  if (!assignment.sessionId || assignment.sessionId !== sessionId) return false;
  if ((assignment.deliveryPhase ?? "before_session") !== "before_session") return false;
  if ((assignment.status ?? "").trim().toLowerCase() !== "published") return false;
  if (assignment.resolved) return false;
  if (isHardChallengeReserve(assignment)) return false;
  const owner = assignment.assignedStudentUserId?.trim();
  if (owner && owner !== studentUserId) return false;
  return true;
}

/**
 * Incomplete published pre-work for one session. Submitted work is counted in
 * the total and left out of the list. No published pre-work sets noneAssigned
 * so the student email can say so. Submitted work leaves the section out.
 */
export function summarizeSessionReminderPrework(input: {
  studentUserId: string;
  sessionId: string;
  assignments: readonly ReminderPreworkAssignment[];
}): SessionReminderPreworkSummary {
  const items: SessionReminderPreworkItem[] = [];
  let assigned = 0;
  let total = 0;
  for (const assignment of input.assignments) {
    if (!listedPrework(assignment, input.studentUserId, input.sessionId)) continue;
    assigned += 1;
    const countable = assignment.questions.filter((question, index) =>
      sessionReminderQuestionCounts(question, index),
    );
    if (countable.length === 0) continue;
    total += 1;
    const ids = new Set(countable.map((question) => question.id));
    const latest = latestAttempt(assignment.attempts);
    const status = (latest?.status ?? "").trim().toLowerCase();
    if (latest && DONE_ATTEMPT.has(status)) continue;
    const kind = !latest ? "not_started" : status === "paused" ? "paused" : "active";
    const answered = Math.min(answeredCount(latest, ids), countable.length);
    const copy = statusCopy({ kind, answered, total: countable.length });
    items.push({
      assignmentId: assignment.id,
      title: assignment.title.trim() || "Pre-work",
      statusLabel: copy.statusLabel,
      tutorStatus: copy.tutorStatus,
      href: sessionReminderQuizUrl(assignment.id),
    });
  }
  const incomplete = items.length;
  const tutorLine =
    incomplete === 0
      ? null
      : `Pre-work: ${incomplete} of ${total} not submitted (${items
          .map((item) => `${item.title} — ${item.tutorStatus}`)
          .join("; ")})`;
  return { items, total, incomplete, noneAssigned: assigned === 0, tutorLine };
}
