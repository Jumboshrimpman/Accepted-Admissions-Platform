import assert from "node:assert/strict";
import test from "node:test";
import {
  fall2026ArchiveSummary,
  isPre2027PortalDate,
  isTaitoClientPortal,
  isTaitoFall2026Quiz,
  isTaitoFall2026Session,
  portalCalendarYear,
  splitTaitoPortalMaterials,
  splitTaitoPortalQuizzes,
  splitTaitoPortalSessions,
} from "./taito-term-archive.ts";

test("Taito portal identity covers the student, parent viewer, and twelve-session flag", () => {
  assert.equal(isTaitoClientPortal({ twelveSessionPlan: true }), true);
  assert.equal(isTaitoClientPortal({ email: "taito0525@gmail.com" }), true);
  assert.equal(
    isTaitoClientPortal({
      email: "ryo@jaac.co.jp",
      viewingAs: { email: "taito0525@gmail.com", displayName: "Taito Goto" },
    }),
    true,
  );
  assert.equal(
    isTaitoClientPortal({
      twelveSessionPlan: false,
      email: "student@example.invalid",
      displayName: "Taito Goto",
    }),
    false,
  );
  assert.equal(
    isTaitoClientPortal({
      twelveSessionPlan: false,
      email: "makaremmichelle7@gmail.com",
      displayName: "Michelle Makarem",
    }),
    false,
  );
});

test("calendar years use the session timezone so Tokyo dates stay on the local day", () => {
  assert.equal(
    portalCalendarYear("2026-12-18T12:00:00.000Z", "Asia/Tokyo"),
    2026,
  );
  assert.equal(
    portalCalendarYear("2027-02-05T12:00:00.000Z", "Asia/Tokyo"),
    2027,
  );
  assert.equal(
    isPre2027PortalDate("2026-10-02T12:00:00.000Z", "Asia/Tokyo"),
    true,
  );
  assert.equal(
    isPre2027PortalDate("2027-01-30T12:00:00.000Z", "Asia/Tokyo"),
    false,
  );
  assert.equal(
    isTaitoFall2026Session({
      dateTime: "2026-12-18T12:00:00.000Z",
      timezone: "Asia/Tokyo",
    }),
    true,
  );
  assert.equal(
    isTaitoFall2026Session({
      dateTime: "2027-02-05T12:00:00.000Z",
      timezone: "Asia/Tokyo",
    }),
    false,
  );
});

test("sessions, quizzes, and materials split Fall 2026 away from 2027 work", () => {
  const sessions = [
    {
      id: "fall",
      dateTime: "2026-10-02T12:00:00.000Z",
      timezone: "Asia/Tokyo",
    },
    {
      id: "term3",
      dateTime: "2027-02-05T12:00:00.000Z",
      timezone: "Asia/Tokyo",
    },
  ];
  assert.deepEqual(
    splitTaitoPortalSessions(sessions).current.map((session) => session.id),
    ["term3"],
  );
  assert.deepEqual(
    splitTaitoPortalSessions(sessions).archive.map((session) => session.id),
    ["fall"],
  );

  const quizzes = [
    { id: "fall-quiz", sessionId: "fall", deadline: null },
    {
      id: "jan-practice",
      sessionId: null,
      deadline: "2027-01-30T12:00:00.000Z",
    },
    { id: "undated", sessionId: null, deadline: null },
  ];
  assert.equal(isTaitoFall2026Quiz(quizzes[0]!, sessions), true);
  assert.equal(isTaitoFall2026Quiz(quizzes[1]!, sessions), false);
  assert.equal(isTaitoFall2026Quiz(quizzes[2]!, sessions), false);
  assert.deepEqual(
    splitTaitoPortalQuizzes(quizzes, sessions).current.map((quiz) => quiz.id),
    ["jan-practice", "undated"],
  );
  assert.deepEqual(
    splitTaitoPortalQuizzes(quizzes, sessions).archive.map((quiz) => quiz.id),
    ["fall-quiz"],
  );

  const materials = [
    { id: "fall-notes", sessionId: "fall" },
    { id: "term3-notes", sessionId: "term3" },
  ];
  assert.deepEqual(
    splitTaitoPortalMaterials(materials, sessions).current.map(
      (item) => item.id,
    ),
    ["term3-notes"],
  );
  assert.deepEqual(
    splitTaitoPortalMaterials(materials, sessions).archive.map(
      (item) => item.id,
    ),
    ["fall-notes"],
  );
  assert.equal(
    fall2026ArchiveSummary(12, "sessions"),
    "Fall 2026 sessions (12)",
  );
});
