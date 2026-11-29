import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  OCT23_IN_SESSION_ATTEMPT_ID,
  inSessionDeliverySkipsTimeLimit,
  serverTimeLimitReached,
} from "./in-session-time-limit.ts";
import {
  HARD_SAT_PREWORK_MIN_COMPLETE,
  hardSatShortfallBlockedByAssignedSet,
  hardSatShortfallNote,
  isStaleHardSatShortfallCopy,
  taitoOct30PreworkAllowsInSession,
} from "./sat-hard-sets.ts";
import { HARD_SAT_PREWORK_QUESTIONS } from "./sat-set-difficulty.ts";

test("in-session work never reaches the server time limit", () => {
  assert.equal(inSessionDeliverySkipsTimeLimit("during_session"), true);
  assert.equal(inSessionDeliverySkipsTimeLimit("before_session"), false);
  assert.equal(
    serverTimeLimitReached({
      deliveryPhase: "during_session",
      timeLimitMinutes: 30,
      activeSeconds: 30 * 60 + 5,
    }),
    false,
  );
  assert.equal(
    serverTimeLimitReached({
      deliveryPhase: "before_session",
      timeLimitMinutes: 25,
      activeSeconds: 25 * 60,
    }),
    true,
  );
  assert.equal(
    serverTimeLimitReached({
      deliveryPhase: "before_session",
      timeLimitMinutes: 30,
      activeSeconds: 45 * 60,
      softTimeLimit: true,
    }),
    false,
  );
  assert.equal(
    serverTimeLimitReached({
      deliveryPhase: "before_session",
      timeLimitMinutes: 30,
      activeSeconds: 45 * 60,
      softTimeLimit: false,
    }),
    true,
  );
  assert.equal(
    serverTimeLimitReached({
      deliveryPhase: "before_session",
      timeLimitMinutes: 60,
      activeSeconds: 59 * 60,
    }),
    false,
  );
});

test("opening a result does not wipe stored in-session scores", () => {
  const timeLimit = readFileSync(new URL("./in-session-time-limit.ts", import.meta.url), "utf8");
  const platform = readFileSync(new URL("../routes/platform.ts", import.meta.url), "utf8");
  const startup = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
  assert.equal(OCT23_IN_SESSION_ATTEMPT_ID, "e38f62db-f088-435c-aa84-4c5480707f59");
  assert.doesNotMatch(timeLimit, /result:\s*null|score:\s*null|submittedAt:\s*null|analysis:\s*null/);
  assert.doesNotMatch(timeLimit, /reopenExpiredInSessionAttempt|ensureInSessionAttemptsStayOpen|shouldReopenExpiredInSessionAttempt/);
  assert.doesNotMatch(platform, /reopenExpiredInSessionAttempt|attempt\.result = null|attempt\.score = null/);
  assert.doesNotMatch(startup, /ensureInSessionAttemptsStayOpen/);
  assert.match(platform, /serverTimeLimitReached/);
  assert.match(platform, /OCT23_IN_SESSION_ATTEMPT_ID/);
  assert.match(startup, /ensureTaitoOct23RemainingHomework/);
  assert.doesNotMatch(platform, /sendEmail|nodemailer|resend/i);
});

test("shortfall auto-resolve requires one full hard set, not a sum", () => {
  const full = { fullPrework: 40, fullInSession: 20 };
  const set = (questionCount: number, everyKeyIsHard: boolean) => ({ questionCount, everyKeyIsHard });
  assert.equal(
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [set(40, true)],
      inSessionSets: [set(20, true)],
      ...full,
    }),
    true,
  );
  assert.equal(
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [set(20, true), set(20, true)],
      inSessionSets: [set(20, true)],
      ...full,
    }),
    false,
  );
  assert.equal(
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [set(40, false)],
      inSessionSets: [set(20, true)],
      ...full,
    }),
    false,
  );
  assert.equal(
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [set(40, true)],
      inSessionSets: [set(20, false)],
      ...full,
    }),
    false,
  );
  assert.equal(
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [set(40, true)],
      inSessionSets: [set(10, true), set(10, true)],
      ...full,
    }),
    false,
  );
  assert.equal(
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [set(30, true), set(10, false)],
      inSessionSets: [set(20, true)],
      ...full,
    }),
    false,
  );
  assert.equal(
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [],
      inSessionSets: [set(20, true)],
      fullPrework: 40,
      fullInSession: 20,
      requirePrework: false,
    }),
    true,
  );
  assert.equal(
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [],
      inSessionSets: [set(20, true)],
      ...full,
    }),
    false,
  );
  assert.equal(
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [],
      inSessionSets: [set(10, true)],
      fullPrework: 40,
      fullInSession: 20,
      requirePrework: false,
    }),
    false,
  );
  const hardSets = readFileSync(new URL("./sat-hard-sets.ts", import.meta.url), "utf8");
  assert.match(hardSets, /resolveHardSatShortfallAlert/);
  assert.match(hardSets, /everyKeyIsHard && set\.questionCount >= size/);
  assert.doesNotMatch(hardSets, /assignedHardSetQuestionCounts/);
  assert.doesNotMatch(hardSets, /assignedPrework >= input\.fullPrework/);
  assert.equal(taitoOct30PreworkAllowsInSession("assigned"), true);
  assert.equal(taitoOct30PreworkAllowsInSession("unchanged"), true);
  assert.equal(taitoOct30PreworkAllowsInSession("blocked-by-attempts"), true);
  assert.equal(taitoOct30PreworkAllowsInSession("shortfall"), false);
  assert.equal(taitoOct30PreworkAllowsInSession("not-hard"), false);
  assert.equal(taitoOct30PreworkAllowsInSession("unavailable"), false);
  const oct30Startup = hardSets.slice(hardSets.indexOf("export async function ensureTaitoOct30HardPrework"));
  assert.match(oct30Startup, /taitoOct30PreworkAllowsInSession\(result\.action\)/);
  assert.match(oct30Startup, /ensureHardSatInSession\(session\)/);
  assert.doesNotMatch(oct30Startup, /sendEmail|sendTransactionalEmail/);
});

test("hard SAT shortfall copy names only the set that is short", () => {
  const set = (questionCount: number, everyKeyIsHard = true) => ({ questionCount, everyKeyIsHard });
  const inSessionOnly = hardSatShortfallNote({
    preworkSets: [set(40)],
    inSessionSets: [set(15)],
    fullPrework: 30,
    fullInSession: 20,
  });
  assert.equal(
    inSessionOnly,
    "In-session set has 15 of 20 hard questions. No partial or standard questions were added to that set.",
  );
  assert.doesNotMatch(inSessionOnly ?? "", /pre-work/i);
  assert.doesNotMatch(inSessionOnly ?? "", /did not study|not finished|student/i);
  const both = hardSatShortfallNote({
    preworkSets: [set(12)],
    inSessionSets: [set(15)],
    fullPrework: 30,
    fullInSession: 20,
  });
  assert.match(both ?? "", /Pre-work set has 12 of 30 hard questions/);
  assert.match(both ?? "", /In-session set has 15 of 20 hard questions/);
  assert.equal(
    hardSatShortfallNote({
      preworkSets: [set(40)],
      inSessionSets: [set(20)],
      fullPrework: 30,
      fullInSession: 20,
    }),
    null,
  );
  const tutorInSessionOnly = hardSatShortfallNote({
    preworkSets: [set(0)],
    inSessionSets: [set(15)],
    fullPrework: 30,
    fullInSession: 20,
    requirePrework: false,
  });
  assert.equal(
    tutorInSessionOnly,
    "In-session set has 15 of 20 hard questions. No partial or standard questions were added to that set.",
  );
  assert.doesNotMatch(tutorInSessionOnly ?? "", /pre-work/i);
  assert.equal(isStaleHardSatShortfallCopy(
    "The hard SAT bank could not fill the full pre-work set and the full in-session set.",
  ), true);
  const platform = readFileSync(new URL("../routes/platform.ts", import.meta.url), "utf8");
  const hardStart = platform.indexOf("} else if (hardSession)");
  const hardEnd = platform.indexOf("} else if (isStaff", hardStart);
  assert.ok(hardStart > 0 && hardEnd > hardStart);
  const hardBranch = platform.slice(hardStart, hardEnd);
  assert.match(hardBranch, /needsQuestions: described\.needsQuestions/);
  assert.doesNotMatch(hardBranch, /storedConfig\.needsQuestions === true \|\| described\.needsQuestions/);
});

test("a one-form pre-work of 30-39 counts as complete for the needs-questions check", () => {
  assert.equal(HARD_SAT_PREWORK_MIN_COMPLETE, 30);
  assert.ok(HARD_SAT_PREWORK_MIN_COMPLETE <= HARD_SAT_PREWORK_QUESTIONS);
  const set = (questionCount: number, everyKeyIsHard: boolean) => ({ questionCount, everyKeyIsHard });
  const check = (prework: number) =>
    hardSatShortfallBlockedByAssignedSet({
      preworkSets: [set(prework, true)],
      inSessionSets: [set(20, true)],
      fullPrework: HARD_SAT_PREWORK_MIN_COMPLETE,
      fullInSession: 20,
    });
  assert.equal(check(38), true);
  assert.equal(check(30), true);
  assert.equal(check(29), false);
  const hardSets = readFileSync(new URL("./sat-hard-sets.ts", import.meta.url), "utf8");
  assert.doesNotMatch(hardSets, /fullPrework: HARD_SAT_PREWORK_QUESTIONS/);
  assert.doesNotMatch(hardSets, /fullCount: HARD_SAT_PREWORK_QUESTIONS/);
});
