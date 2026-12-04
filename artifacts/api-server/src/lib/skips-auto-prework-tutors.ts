/**
 * Tutors who assign their own modules. Sessions they tutor do not get
 * automatic or hard SAT pre-work. The in-session hard set is still
 * provisioned and still required. Keyed by session.tutorUserId, not the student.
 */
export const XAVIER_MORALES_USER_ID = "f2cf65f6-724d-461a-aad6-3eda59491c95";

export function skipsAutoPreworkForTutor(session: {
  tutorUserId?: string | null;
}): boolean {
  const id = session.tutorUserId?.trim().toLowerCase();
  return id === XAVIER_MORALES_USER_ID;
}
