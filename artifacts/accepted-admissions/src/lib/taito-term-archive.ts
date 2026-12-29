import {
  isTaitoSessionPerson,
  resolveClientDisplayTimezone,
  sessionDateKey,
} from "./session-display.ts";
import { type QuizSessionRef } from "./student-quiz-list.ts";

/** Taito's primary portal year. Pre-2027 / Fall 2026 items park in the archive. */
export const TAITO_CURRENT_PORTAL_YEAR = 2027;

export const FALL_2026_ARCHIVE_LABEL = "Fall 2026";

type PortalPerson = {
  name?: string | null;
  email?: string | null;
  displayName?: string | null;
};

/**
 * Taito's student dashboard, his parent viewer, and the matching admin preview.
 * `twelveSessionPlan` is the server flag for that client context.
 */
export function isTaitoClientPortal(input: {
  twelveSessionPlan?: boolean | null;
  email?: string | null;
  displayName?: string | null;
  viewingAs?: PortalPerson | null;
}): boolean {
  if (input.twelveSessionPlan === true) return true;
  if (isTaitoSessionPerson({ email: input.email })) return true;
  if (isTaitoSessionPerson({ email: input.viewingAs?.email })) return true;
  return false;
}

export function portalCalendarYear(
  dateTime: string | Date | null | undefined,
  timezone?: string | null,
): number | null {
  if (dateTime == null || dateTime === "") return null;
  const zone = timezone?.trim() || "UTC";
  const key = sessionDateKey({ dateTime, timezone: zone });
  const year = Number(key.slice(0, 4));
  return Number.isFinite(year) && year > 0 ? year : null;
}

export function isPre2027PortalDate(
  dateTime: string | Date | null | undefined,
  timezone?: string | null,
): boolean {
  const year = portalCalendarYear(dateTime, timezone);
  return year != null && year < TAITO_CURRENT_PORTAL_YEAR;
}

export function isTaitoFall2026Session(
  session: { dateTime: string | Date; timezone?: string | null },
  clientTimezone?: string | null,
): boolean {
  const timezone = resolveClientDisplayTimezone(
    clientTimezone,
    session.timezone,
  );
  return isPre2027PortalDate(session.dateTime, timezone);
}

export function splitTaitoPortalSessions<
  T extends { dateTime: string | Date; timezone?: string | null },
>(
  sessions: readonly T[],
  clientTimezone?: string | null,
): { current: T[]; archive: T[] } {
  const current: T[] = [];
  const archive: T[] = [];
  for (const session of sessions) {
    if (isTaitoFall2026Session(session, clientTimezone)) archive.push(session);
    else current.push(session);
  }
  return { current, archive };
}

type ArchiveQuiz = {
  id: string;
  sessionId?: string | null;
  deadline?: string | Date | null;
};

/**
 * Year used to park a quiz. Deadline wins, then the linked session date.
 * Undated, unlinked quizzes stay in the 2027 list so new work is not hidden.
 */
export function studentQuizPortalYear(
  assignment: ArchiveQuiz,
  sessions: readonly QuizSessionRef[],
  clientTimezone?: string | null,
): number | null {
  if (assignment.deadline) {
    return portalCalendarYear(
      assignment.deadline,
      clientTimezone?.trim() || "UTC",
    );
  }
  const session =
    (assignment.sessionId
      ? sessions.find((candidate) => candidate.id === assignment.sessionId)
      : undefined) ??
    sessions.find((candidate) => candidate.preparation?.id === assignment.id);
  if (!session) return null;
  const timezone = resolveClientDisplayTimezone(
    clientTimezone,
    session.timezone,
  );
  return portalCalendarYear(session.dateTime, timezone);
}

export function isTaitoFall2026Quiz(
  assignment: ArchiveQuiz,
  sessions: readonly QuizSessionRef[],
  clientTimezone?: string | null,
): boolean {
  const year = studentQuizPortalYear(assignment, sessions, clientTimezone);
  return year != null && year < TAITO_CURRENT_PORTAL_YEAR;
}

export function splitTaitoPortalQuizzes<T extends ArchiveQuiz>(
  assignments: readonly T[],
  sessions: readonly QuizSessionRef[],
  clientTimezone?: string | null,
): { current: T[]; archive: T[] } {
  const current: T[] = [];
  const archive: T[] = [];
  for (const assignment of assignments) {
    if (isTaitoFall2026Quiz(assignment, sessions, clientTimezone))
      archive.push(assignment);
    else current.push(assignment);
  }
  return { current, archive };
}

export function splitTaitoPortalMaterials<T extends { sessionId: string }>(
  materials: readonly T[],
  sessions: readonly {
    id: string;
    dateTime: string | Date;
    timezone?: string | null;
  }[],
  clientTimezone?: string | null,
): { current: T[]; archive: T[] } {
  const sessionById = new Map(sessions.map((session) => [session.id, session]));
  const current: T[] = [];
  const archive: T[] = [];
  for (const material of materials) {
    const session = sessionById.get(material.sessionId);
    if (session && isTaitoFall2026Session(session, clientTimezone))
      archive.push(material);
    else current.push(material);
  }
  return { current, archive };
}

export function fall2026ArchiveSummary(count: number, noun: string): string {
  return `${FALL_2026_ARCHIVE_LABEL} ${noun} (${count})`;
}
