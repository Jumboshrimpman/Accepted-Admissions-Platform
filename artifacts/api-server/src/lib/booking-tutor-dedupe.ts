import { SOPHIA_LAMAS_TUTOR_EMAIL, SOPHIA_LAMAS_TUTOR_NAME } from "./admin-calendar-fallback.ts";
import { XAVIER_PROFILE_EMAIL } from "./xavier-identity.ts";

const CANONICAL_TUTOR_EMAILS: Record<string, string> = {
  "xavier morales": XAVIER_PROFILE_EMAIL,
  "eunice chon": "eunice_chon@berkeley.edu",
  "nika raiffe": "nika.raiffe@gmail.com",
  [SOPHIA_LAMAS_TUTOR_NAME.toLowerCase()]: SOPHIA_LAMAS_TUTOR_EMAIL,
};

export type BookingTutorDedupeRow = {
  id: string;
  name: string;
  email?: string | null;
  calendarStatus?: string | null;
  userId?: string | null;
};

function tutorNameKey(name: string): string {
  return name.trim().toLowerCase();
}

function canonicalEmailForTutor(name: string): string | null {
  return CANONICAL_TUTOR_EMAILS[tutorNameKey(name)] ?? null;
}

function bookingTutorPreferenceScore(tutor: BookingTutorDedupeRow): number {
  const email = tutor.email?.trim().toLowerCase() ?? "";
  const canonical = canonicalEmailForTutor(tutor.name);
  let score = 0;
  if (canonical && email === canonical) score += 100;
  if (tutor.calendarStatus === "connected") score += 10;
  if (tutor.userId) score += 1;
  return score;
}

function preferBookingTutor<T extends BookingTutorDedupeRow>(current: T, candidate: T): T {
  const currentScore = bookingTutorPreferenceScore(current);
  const candidateScore = bookingTutorPreferenceScore(candidate);
  if (candidateScore !== currentScore) {
    return candidateScore > currentScore ? candidate : current;
  }
  return candidate.id < current.id ? candidate : current;
}

/** Keep one booking row per tutor name, preferring the canonical or connected profile. */
export function dedupeBookingTutorsByName<T extends BookingTutorDedupeRow>(tutors: T[]): T[] {
  const winners = new Map<string, T>();
  for (const tutor of tutors) {
    const key = tutorNameKey(tutor.name);
    const current = winners.get(key);
    winners.set(key, current ? preferBookingTutor(current, tutor) : tutor);
  }
  const winnerIds = new Set([...winners.values()].map((tutor) => tutor.id));
  return tutors.filter((tutor) => winnerIds.has(tutor.id));
}
