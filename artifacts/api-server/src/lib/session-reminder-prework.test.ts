import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { sessionReminderEmail } from "./session-reminders.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { SESSION_REMINDER_NO_PREWORK } from "./session-reminder-prework.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { assignmentQuestionShape } from "./assignment-visibility.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { isStudentUsableServedQuestion } from "./sat-bank-diagnostic-quality.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { isStudentAnswerableQuizQuestion } from "../../../accepted-admissions/src/lib/quiz-figure-primary.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import {
  sessionReminderQuestionCounts,
  sessionReminderQuizUrl,
  summarizeSessionReminderPrework,
  type ReminderPreworkAssignment,
  type ReminderPreworkQuestion,
} from "./session-reminder-prework.ts";

const STUDENT = "taito-id";

function question(id: string, extra: Partial<ReminderPreworkQuestion> = {}): ReminderPreworkQuestion {
  return {
    id,
    reviewStatus: "reviewed",
    prompt: "x/4 + 1 = 33 Which equation has the same solution as the given equation?",
    questionType: "mcq",
    correctAnswer: "A",
    subject: "Math",
    choices: [
      { id: "a", label: "A", text: "x/4 = 32" },
      { id: "b", label: "B", text: "x/4 = 5 extra" },
      { id: "c", label: "C", text: "x/4 = 1 extra" },
      { id: "d", label: "D", text: "x/4 = -32" },
    ],
    ...extra,
  };
}

const SESSION = "this-session";

function assignment(
  overrides: Partial<ReminderPreworkAssignment> & Pick<ReminderPreworkAssignment, "id" | "title">,
): ReminderPreworkAssignment {
  return {
    sessionId: SESSION,
    deliveryPhase: "before_session",
    status: "published",
    hardChallengeReserve: false,
    resolved: false,
    questions: [question(`${overrides.id}-q`)],
    attempts: [],
    ...overrides,
  };
}

function summary(assignments: ReminderPreworkAssignment[], sessionId = SESSION) {
  return summarizeSessionReminderPrework({ studentUserId: STUDENT, sessionId, assignments });
}

test("question totals skip items students cannot answer and keep IELTS items", () => {
  assert.equal(sessionReminderQuestionCounts(question("ok")), true);
  assert.equal(
    sessionReminderQuestionCounts(question("blank", { prompt: "x", choices: [], correctAnswer: "A" })),
    false,
  );
  assert.equal(
    sessionReminderQuestionCounts(question("draft-review", { reviewStatus: "draft" })),
    false,
  );
  const ielts = question("ielts", {
    subject: "IELTS Reading",
    section: "reading",
    examFamily: "ielts",
    prompt: "Which statement is supported by the table?",
    stimulus: "The harbour night-market fee schedule is described in prose only.",
    choices: [
      { id: "a", label: "A", text: "Vendors pay a fee scaled to reserved space" },
      { id: "b", label: "B", text: "The harbour banned all overnight storage" },
      { id: "c", label: "C", text: "The rowing club owns the refrigeration loft" },
      { id: "d", label: "D", text: "Membership is free for every stallholder" },
    ],
    correctAnswer: "a",
  });
  assert.equal(sessionReminderQuestionCounts(ielts), true);
});

test("a reviewed SPR that is answerable but not served does not count", () => {
  const spr = question("spr-math", {
    questionType: "spr",
    presentation: "text",
    prompt: "A rectangle is 12 feet long and 8 feet wide. What is its area in square feet?",
    choices: [],
    correctAnswer: "96",
    tags: [],
  });
  const shaped = assignmentQuestionShape(spr, { position: 0 });
  assert.equal(isStudentAnswerableQuizQuestion(shaped), true);
  assert.equal(isStudentUsableServedQuestion(spr), false);
  assert.equal(sessionReminderQuestionCounts(spr), false);
  const counted = summary([
    assignment({
      id: "mixed",
      title: "Mixed set",
      questions: [question("shown"), spr],
    }),
  ]);
  assert.equal(counted.items[0]?.statusLabel, "Not started");
  const paused = summary([
    assignment({
      id: "mixed",
      title: "Mixed set",
      questions: [question("shown"), spr],
      attempts: [
        {
          status: "active",
          startedAt: "2026-11-27T16:00:00.000Z",
          answers: [{ questionId: "shown", finalAnswer: "A" }],
        },
      ],
    }),
  ]);
  assert.equal(paused.items[0]?.statusLabel, "In progress — 1 of 1 answered");
});

test("none, partial, all submitted, and paused pre-work", () => {
  const empty = summary([]);
  assert.equal(empty.tutorLine, null);
  assert.equal(empty.items.length, 0);
  assert.equal(empty.noneAssigned, true);

  const started = assignment({
    id: "module-1",
    title: "Module 1",
    questions: [question("m1-a"), question("m1-b"), question("m1-hidden", { prompt: "x", choices: [] })],
  });
  const second = assignment({ id: "module-2", title: "Module 2" });
  const none = summary([started, second]);
  assert.equal(none.total, 2);
  assert.equal(none.incomplete, 2);
  assert.equal(none.items[0]?.statusLabel, "Not started");
  assert.equal(none.items[0]?.href, sessionReminderQuizUrl("module-1"));
  assert.equal(none.tutorLine, "Pre-work: 2 of 2 not submitted (Module 1 — not started; Module 2 — not started)");
  assert.equal(none.items[0]?.statusLabel.includes("3 of"), false);

  const partial = summary([
    assignment({
      id: "module-1",
      title: "Module 1",
      attempts: [{ status: "submitted", startedAt: "2026-11-27T12:00:00.000Z", answers: [] }],
    }),
    second,
  ]);
  assert.equal(partial.total, 2);
  assert.equal(partial.incomplete, 1);
  assert.equal(partial.items[0]?.title, "Module 2");
  assert.equal(partial.tutorLine, "Pre-work: 1 of 2 not submitted (Module 2 — not started)");

  const done = summary([
    assignment({
      id: "module-1",
      title: "Module 1",
      attempts: [{ status: "submitted", startedAt: "2026-11-27T12:00:00.000Z", answers: [] }],
    }),
    assignment({
      id: "module-2",
      title: "Module 2",
      attempts: [{ status: "expired", startedAt: "2026-11-27T13:00:00.000Z", answers: [] }],
    }),
  ]);
  assert.equal(done.incomplete, 0);
  assert.equal(done.tutorLine, null);
  assert.equal(done.total, 2);
  assert.equal(done.noneAssigned, false);

  const paused = summary([
    assignment({
      id: "module-1",
      title: "Module 1",
      questions: [question("p1"), question("p2")],
      attempts: [
        {
          status: "paused",
          startedAt: "2026-11-27T15:00:00.000Z",
          answers: [
            { questionId: "p1", finalAnswer: "A" },
            { questionId: "p2", finalAnswer: "   " },
            { questionId: "hidden", finalAnswer: "B" },
          ],
        },
      ],
    }),
  ]);
  assert.equal(paused.items[0]?.statusLabel, "In progress — 1 of 2 answered (Resume)");
  assert.match(paused.tutorLine ?? "", /Module 1 — paused, 1 of 2/);

  const active = summary([
    assignment({
      id: "module-1",
      title: "Module 1",
      questions: [question("a1"), question("a2")],
      attempts: [
        {
          status: "active",
          startedAt: "2026-11-27T16:00:00.000Z",
          answers: [{ questionId: "a1", finalAnswer: "C" }],
        },
      ],
    }),
  ]);
  assert.equal(active.items[0]?.statusLabel, "In progress — 1 of 2 answered");
  assert.doesNotMatch(active.items[0]?.statusLabel ?? "", /Resume/);
});

test("resolved quizzes, the hard reserve, and drafts stay out; hard SAT pre-work stays in", () => {
  const result = summary([
    assignment({ id: "resolved", title: "Old quiz", resolved: true }),
    assignment({
      id: "reserve",
      title: "Hard challenge set (5) — Taito",
      hardChallengeReserve: true,
    }),
    assignment({ id: "draft", title: "Draft set", status: "draft" }),
    assignment({ id: "during", title: "During session practice", deliveryPhase: "during_session" }),
    assignment({
      id: "hard-sat",
      title: "Hard SAT pre-work — Taito",
      questions: [question("hard-ok"), question("hard-bad", { prompt: "x", choices: [] })],
    }),
    assignment({
      id: "ielts",
      title: "IELTS-style reading pre-work",
      questions: [
        question("ielts-q", {
          subject: "IELTS Reading",
          section: "reading",
          examFamily: "ielts",
          prompt: "Which statement is supported by the table?",
          stimulus: "The harbour night-market fee schedule is described in prose only.",
          choices: [
            { id: "a", label: "A", text: "Vendors pay a fee scaled to reserved space" },
            { id: "b", label: "B", text: "The harbour banned all overnight storage" },
            { id: "c", label: "C", text: "The rowing club owns the refrigeration loft" },
            { id: "d", label: "D", text: "Membership is free for every stallholder" },
          ],
          correctAnswer: "a",
        }),
      ],
    }),
  ]);
  assert.deepEqual(
    result.items.map((item) => item.title),
    ["Hard SAT pre-work — Taito", "IELTS-style reading pre-work"],
  );
  assert.equal(result.tutorLine, "Pre-work: 2 of 2 not submitted (Hard SAT pre-work — Taito — not started; IELTS-style reading pre-work — not started)");
});

test("the reminder email includes unfinished pre-work and omits the section when it is done", () => {
  const open = summary([
    assignment({ id: "module-1", title: "Module 1" }),
    assignment({
      id: "module-2",
      title: "Module 2",
      attempts: [{ status: "submitted", startedAt: "2026-11-27T12:00:00.000Z", answers: [] }],
    }),
  ]);
  const base = {
    recipientName: "Taito Goto",
    studentName: "Taito Goto",
    tutorName: "Eunice Chon",
    sessionTitle: "Taito's SAT Session with Eunice",
    start: new Date("2026-11-28T17:30:00.000Z"),
    durationMinutes: 60,
    meetUrl: "https://meet.google.com/rih-iayt-okb",
    kind: "1_day" as const,
    timezone: "America/New_York",
    timezoneSource: "admin",
    now: new Date("2026-11-27T18:00:00.000Z"),
  };
  const student = sessionReminderEmail({ ...base, audience: "student", prework: open });
  const tutor = sessionReminderEmail({
    ...base,
    audience: "tutor",
    recipientName: "Eunice Chon",
    prework: open,
  });
  assert.match(student.text, /Pre-work still to finish:/);
  assert.match(student.text, /Module 1 — Not started/);
  assert.match(student.text, new RegExp(sessionReminderQuizUrl("module-1").replace(/[.]/g, "\\.")));
  assert.doesNotMatch(student.text, /Module 2/);
  assert.match(student.text, /\nAccepted Admissions$/);
  assert.doesNotMatch(student.text, /^Sama$/m);
  assert.doesNotMatch(tutor.text, /Pre-work/);
  assert.doesNotMatch(tutor.text, /Module 1/);
  assert.match(tutor.text, /Student: Taito Goto/);
  assert.match(tutor.text, /Join: https:\/\/meet\.google\.com\/rih-iayt-okb/);
  assert.match(tutor.text, /\nAccepted Admissions$/);
  assert.doesNotMatch(tutor.text, /^Sama$/m);

  const finished = summary([
    assignment({
      id: "module-1",
      title: "Module 1",
      attempts: [{ status: "submitted", startedAt: "2026-11-27T12:00:00.000Z", answers: [] }],
    }),
  ]);
  const clearStudent = sessionReminderEmail({ ...base, audience: "student", prework: finished });
  const clearTutor = sessionReminderEmail({ ...base, audience: "tutor", recipientName: "Eunice Chon", prework: finished });
  assert.doesNotMatch(clearStudent.text, /Pre-work/);
  assert.doesNotMatch(clearStudent.text, /No pre-work assigned/);
  assert.doesNotMatch(clearTutor.text, /Pre-work/);
  assert.doesNotMatch(clearTutor.text, /No pre-work assigned/);
  assert.equal(finished.tutorLine, null);

  const none = summary([]);
  for (const kind of ["1_day", "1_hour"] as const) {
    const emptyStudent = sessionReminderEmail({ ...base, kind, audience: "student", prework: none });
    const emptyTutor = sessionReminderEmail({
      ...base,
      kind,
      audience: "tutor",
      recipientName: "Eunice Chon",
      prework: none,
    });
    assert.match(emptyStudent.text, new RegExp(SESSION_REMINDER_NO_PREWORK.replace(/[.]/g, "\\.")));
    assert.match(emptyStudent.html, /No pre-work assigned for this session\./);
    assert.doesNotMatch(emptyTutor.text, /No pre-work assigned/);
    assert.doesNotMatch(emptyTutor.html, /No pre-work assigned/);
    const clearHour = sessionReminderEmail({ ...base, kind, audience: "student", prework: finished });
    assert.doesNotMatch(clearHour.text, /No pre-work assigned/);
    assert.doesNotMatch(clearHour.html, /No pre-work assigned/);
    assert.doesNotMatch(clearHour.text, /Pre-work/);
  }

  const otherOnly = summary([
    assignment({ id: "later", title: "Next month", sessionId: "later-session" }),
  ]);
  const otherStudent = sessionReminderEmail({ ...base, audience: "student", prework: otherOnly });
  assert.match(otherStudent.text, /No pre-work assigned for this session\./);
  assert.doesNotMatch(otherStudent.text, /Next month/);
});

test("only this session's unfinished pre-work is listed", () => {
  const result = summary([
    assignment({ id: "next", title: "Module 1" }),
    assignment({ id: "earlier", title: "Last week's quiz", sessionId: "earlier-session" }),
    assignment({ id: "later", title: "Next month", sessionId: "later-session" }),
    assignment({
      id: "expired",
      title: "Expired quiz",
      attempts: [{ status: "expired", startedAt: "2026-11-20T12:00:00.000Z", answers: [] }],
    }),
  ]);
  assert.deepEqual(
    result.items.map((item) => item.title),
    ["Module 1"],
  );
  assert.equal(result.total, 2);
  assert.equal(result.noneAssigned, false);
  assert.doesNotMatch(result.tutorLine ?? "", /Last week's quiz|Next month|Expired quiz/);

  const onlyOtherSession = summary([
    assignment({ id: "earlier", title: "Last week's quiz", sessionId: "earlier-session" }),
    assignment({ id: "later", title: "Next month", sessionId: "later-session" }),
  ]);
  assert.equal(onlyOtherSession.noneAssigned, true);
  assert.equal(onlyOtherSession.items.length, 0);
});
