import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { IN_SESSION_PRACTICE_TITLE } from "./in-session-practice.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { sessionPreworkDedupeSlot } from "./session-prework-dedupe.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import {
  HARD_RESERVE_DEFAULT,
  HARD_RESERVE_MAX,
  decideHardReserveWrite,
  duringSessionAcceptsSessionWork,
  hardChallengeKeysToAttach,
  hardChallengeSelectionIsComplete,
  hardChallengeSetTitle,
  hardChallengeSourceKeysFromMetadata,
  hardChallengeTitleIsPrework,
  inSessionQuizIsFullHardSet,
  planHardChallengeWrite,
  resolveDuringSessionAssignment,
  selectHardReserve,
  type HardReserveCandidate,
} from "./sat-hard-reserve-plan.ts";

function item(
  index: number,
  options: { family?: string; sourceKind?: string; inHardPool?: boolean } = {},
): HardReserveCandidate {
  const family = options.family ?? "sat";
  return {
    id: `${family}-hard-${index}`,
    sourceKey: `${family}-hard-${index}`,
    examFamily: family,
    sourceKind: options.sourceKind ?? "official_extract",
    inHardPool: options.inHardPool ?? true,
  };
}

function pool(count: number): HardReserveCandidate[] {
  return Array.from({ length: count }, (_, index) => item(index + 1));
}

test("hard reserve is 5 by default and never more than 10", () => {
  const many = pool(30);
  const standard = selectHardReserve(many, { seed: "session-a" });
  assert.equal(HARD_RESERVE_DEFAULT, 5);
  assert.equal(HARD_RESERVE_MAX, 10);
  assert.equal(standard.selected.length, 5);
  assert.equal(standard.shortfall, 0);
  assert.equal(standard.target, 5);
  const capped = selectHardReserve(many, { seed: "session-a", target: 40 });
  assert.equal(capped.selected.length, 10);
  assert.equal(capped.target, 10);
  assert.equal(capped.shortfall, 0);
});

test("hard reserve stays on official SAT hard-pool items and skips PSAT", () => {
  const mixed = [
    ...pool(8),
    item(90, { family: "psat" }),
    item(91, { family: "psat", sourceKind: "official_extract" }),
    item(92, { family: "sat", sourceKind: "seed", inHardPool: true }),
    item(93, { family: "sat", sourceKind: "official_extract", inHardPool: false }),
    item(94, { family: "sat", sourceKind: "original_hard" }),
  ];
  const picked = selectHardReserve(mixed, { seed: "session-sat" });
  assert.equal(picked.selected.length, 5);
  assert.equal(picked.selected.every((row) => row.examFamily === "sat"), true);
  assert.equal(picked.selected.every((row) => row.sourceKind === "official_extract"), true);
  assert.equal(picked.selected.every((row) => row.inHardPool !== false), true);
  assert.equal(picked.selected.some((row) => row.examFamily === "psat"), false);
});

test("a reading-only reserve drops math and a both-sections reserve does not", () => {
  const items = [
    ...pool(6).map((row) => ({ ...row, section: "rw" as const })),
    ...pool(6).map((row, index) => ({
      ...row,
      id: `sat-math-${index + 1}`,
      sourceKey: `sat-math-${index + 1}`,
      section: "math" as const,
    })),
  ];
  const rwOnly = selectHardReserve(items, { seed: "sophia-session", sections: ["rw"] });
  assert.equal(rwOnly.selected.length, 5);
  assert.equal(rwOnly.selected.every((row) => row.section === "rw"), true);
  assert.equal(rwOnly.selected.some((row) => row.section === "math"), false);
  const both = selectHardReserve(
    [
      { ...item(1), section: "rw" },
      { ...item(2), section: "math" },
      { ...item(3), section: "math" },
      { ...item(4), section: "math" },
      { ...item(5), section: "math" },
    ],
    { seed: "taito-session" },
  );
  assert.equal(both.selected.length, 5);
  assert.equal(both.selected.some((row) => row.section === "math"), true);
  assert.equal(both.selected.some((row) => row.section === "rw"), true);
});

test("hard reserve does not overlap pre-work or in-session ids", () => {
  const items = pool(12);
  const prework = new Set([items[0]!.id, items[1]!.id]);
  const inSession = new Set([items[2]!.sourceKey, items[3]!.sourceKey]);
  const picked = selectHardReserve(items, {
    seed: "session-exclude",
    excludeIds: prework,
    excludeSourceKeys: inSession,
  });
  assert.equal(picked.selected.length, 5);
  for (const row of picked.selected) {
    assert.equal(prework.has(row.id), false);
    assert.equal(inSession.has(row.sourceKey), false);
  }
});

test("the same session id reproduces the reserve and a different session id does not", () => {
  const items = pool(16);
  const first = selectHardReserve(items, { seed: "session-same" });
  const again = selectHardReserve([...items].reverse(), { seed: "session-same" });
  const other = selectHardReserve(items, { seed: "session-other" });
  assert.deepEqual(
    first.selected.map((row) => row.id),
    again.selected.map((row) => row.id),
  );
  assert.notDeepEqual(
    first.selected.map((row) => row.id),
    other.selected.map((row) => row.id),
  );
});

test("a second run keeps an existing reserve and new sessions attach to the one quiz", () => {
  const title = hardChallengeSetTitle(5, "Taito’s SAT Session with Eunice");
  assert.equal(
    decideHardReserveWrite([
      { title: "During session practice — Taito’s SAT Session with Eunice", status: "draft" },
      { title, status: "draft" },
    ]),
    "keep",
  );
  assert.equal(
    decideHardReserveWrite([
      { title, status: "archived" },
      { title: "During session practice — Taito’s SAT Session with Eunice", status: "published" },
    ]),
    "create",
  );
  assert.deepEqual(
    planHardChallengeWrite([
      {
        id: "reserve",
        title,
        status: "draft",
        hardChallengeReserve: true,
        attemptCount: 0,
      },
      {
        id: "practice",
        title: "During session practice — Taito’s SAT Session with Eunice",
        status: "published",
        hardChallengeReserve: false,
        attemptCount: 0,
      },
    ]),
    { action: "keep-reserve", assignmentId: "reserve" },
  );
  assert.deepEqual(
    planHardChallengeWrite([
      {
        id: "practice",
        title: "Hard SAT in-session (20) — Taito’s SAT Session with Eunice",
        status: "published",
        hardChallengeReserve: false,
        attemptCount: 0,
      },
    ]),
    { action: "hold", assignmentId: "practice" },
  );
  assert.deepEqual(
    planHardChallengeWrite([
      {
        id: "draft",
        title: "During session practice — Taito’s SAT Session with Eunice",
        status: "draft",
        hardChallengeReserve: false,
        attemptCount: 0,
      },
    ]),
    { action: "hold", assignmentId: "draft" },
  );
  assert.equal(
    hardChallengeSelectionIsComplete({ selected: 5, target: 5, shortfall: 0 }),
    true,
  );
  assert.equal(
    hardChallengeSelectionIsComplete({ selected: 3, target: 5, shortfall: 2 }),
    false,
  );
  assert.equal(
    inSessionQuizIsFullHardSet({ questionCount: 20, hardSourceKeyCount: 20, inSessionTarget: 20 }),
    true,
  );
  assert.equal(
    inSessionQuizIsFullHardSet({
      questionCount: 15,
      hardSourceKeyCount: 15,
      inSessionTarget: 20,
      curatedHardCount: 15,
      curatedFullCount: 15,
    }),
    true,
  );
  assert.equal(
    inSessionQuizIsFullHardSet({ questionCount: 5, hardSourceKeyCount: 5, inSessionTarget: 20 }),
    false,
  );
  assert.deepEqual(
    planHardChallengeWrite([
      {
        id: "practice",
        title: "Hard SAT in-session (20) — Taito’s SAT Session with Eunice",
        status: "published",
        hardChallengeReserve: false,
        attemptCount: 1,
      },
    ]),
    { action: "leave-closed", assignmentId: "practice" },
  );
  assert.deepEqual(
    planHardChallengeWrite([
      {
        id: "done",
        title: "Hard SAT in-session (20) — Taito’s SAT Session with Eunice",
        status: "completed",
        hardChallengeReserve: false,
        attemptCount: 0,
      },
    ]),
    { action: "leave-closed", assignmentId: "done" },
  );
  assert.deepEqual(planHardChallengeWrite([]), { action: "create-draft", assignmentId: null });
  assert.deepEqual(
    hardChallengeKeysToAttach(["sat-hard-1", "sat-hard-2", "sat-hard-1"], new Set(["sat-hard-2"])),
    ["sat-hard-1"],
  );
  assert.deepEqual(
    hardChallengeSourceKeysFromMetadata({ sourceKeys: ["sat-hard-9", "  ", "sat-hard-9"] }),
    ["sat-hard-9"],
  );
  assert.equal(hardChallengeSourceKeysFromMetadata({ sourceKeys: [] }), null);
  const source = readFileSync(new URL("./sat-hard-reserve.ts", import.meta.url), "utf8");
  const plan = readFileSync(new URL("./sat-hard-reserve-plan.ts", import.meta.url), "utf8");
  assert.match(source, /planHardChallengeWrite\(during\)/);
  assert.match(source, /planHardChallengeWrite\(live\)/);
  assert.match(source, /sessionMeetingHasStarted\(session\.dateTime\)/);
  assert.match(source, /lockedSessionHasStarted/);
  assert.match(source, /hardChallengeSelectionIsComplete/);
  assert.match(source, /quizIsFullHardSet/);
  const materializeAt = source.lastIndexOf("materializeHardSatQuestion");
  assert.ok(source.indexOf("if (!hardChallengeSelectionIsComplete") < materializeAt);
  assert.ok(source.lastIndexOf("quizIsFullHardSet") < materializeAt);
  const ensureBody = source.slice(
    source.indexOf("export async function ensureHardChallengeReserve"),
    source.indexOf("export async function attachHardChallengeOnRelease"),
  );
  const releaseBody = source.slice(source.indexOf("export async function attachHardChallengeOnRelease"));
  assert.match(ensureBody, /status: "draft"/);
  assert.match(ensureBody, /sessionMeetingHasStarted\(session\.dateTime\)/);
  assert.match(ensureBody, /lockedSessionHasStarted/);
  assert.doesNotMatch(ensureBody, /status: "published"/);
  assert.doesNotMatch(releaseBody, /sessionMeetingHasStarted/);
  assert.doesNotMatch(releaseBody, /lockedSessionHasStarted/);
  assert.match(releaseBody, /for update/);
  assert.match(releaseBody, /wasDraft/);
  assert.match(source, /export async function attachHardChallengeOnRelease/);
  const platform = readFileSync(new URL("../routes/platform.ts", import.meta.url), "utf8");
  assert.match(platform, /attachHardChallengeOnRelease/);
  assert.match(source, /hardChallengeReserve: false/);
  assert.doesNotMatch(source, /hardChallengeReserve: true/);
  assert.doesNotMatch(source, /archiveUnattempted/);
  assert.doesNotMatch(source, /Math\.random/);
  assert.doesNotMatch(plan, /Math\.random/);
  const prep = readFileSync(new URL("./session-curriculum-prep.ts", import.meta.url), "utf8");
  const wrapper = prep.slice(prep.indexOf("export async function prepareSessionCurriculum"));
  assert.match(wrapper, /finally/);
  assert.match(wrapper, /ensureHardChallengeReserve\(session\)/);
  assert.ok(
    wrapper.indexOf("buildSessionCurriculum") < wrapper.indexOf("ensureHardChallengeReserve"),
  );
});

test("a short hard pool records a shortfall and does not pad", () => {
  const empty = selectHardReserve([], { seed: "session-empty" });
  assert.deepEqual(empty.selected, []);
  assert.equal(empty.shortfall, 5);
  assert.equal(empty.target, 5);
  const short = selectHardReserve(pool(3), { seed: "session-short" });
  assert.equal(short.selected.length, 3);
  assert.equal(short.shortfall, 2);
  assert.equal(new Set(short.selected.map((row) => row.id)).size, 3);
});

test("a standard session keeps a separate during-session practice row beside the reserve", () => {
  const reserve = {
    id: "reserve",
    title: hardChallengeSetTitle(5, "Sama’s SAT Session"),
    hardChallengeReserve: true,
    createdAt: "2026-11-01T00:00:00.000Z",
    questions: ["hard-1", "hard-2", "hard-3", "hard-4", "hard-5"],
  };
  const practice = {
    id: "practice",
    title: "During session practice — Sama’s SAT Session",
    hardChallengeReserve: false,
    createdAt: "2026-11-01T00:01:00.000Z",
    questions: ["prework-unanswered"],
  };
  assert.equal(resolveDuringSessionAssignment([reserve]), null);
  assert.equal(resolveDuringSessionAssignment([reserve, practice])?.id, "practice");
  assert.equal(duringSessionAcceptsSessionWork(reserve), false);
  assert.equal(duringSessionAcceptsSessionWork(practice), true);
  assert.deepEqual(reserve.questions, ["hard-1", "hard-2", "hard-3", "hard-4", "hard-5"]);
  assert.equal(reserve.title, "Hard challenge set (5) — Sama’s SAT Session");
});

test("a hard session's in-session row is chosen and the reserve is not", () => {
  const reserve = {
    id: "reserve",
    title: hardChallengeSetTitle(5, "Taito’s SAT Session with Eunice"),
    hardChallengeReserve: true,
    createdAt: "2026-11-20T00:00:00.000Z",
  };
  const hardInSession = {
    id: "hard-in-session",
    title: "Hard SAT in-session (20) — Taito’s SAT Session with Eunice",
    hardChallengeReserve: false,
    createdAt: "2026-11-20T00:05:00.000Z",
  };
  assert.equal(resolveDuringSessionAssignment([reserve, hardInSession])?.id, "hard-in-session");
  assert.equal(resolveDuringSessionAssignment([hardInSession, reserve])?.id, "hard-in-session");
  assert.equal(duringSessionAcceptsSessionWork(hardInSession), true);
  const prep = readFileSync(new URL("./session-curriculum-prep.ts", import.meta.url), "utf8");
  const platform = readFileSync(new URL("../routes/platform.ts", import.meta.url), "utf8");
  const hardSets = readFileSync(new URL("./sat-hard-sets.ts", import.meta.url), "utf8");
  const prepEnsure = prep.slice(
    prep.indexOf("async function ensureDuringSessionAssignment"),
    prep.indexOf("async function assignmentQuestionCount"),
  );
  const platformEnsure = platform.slice(
    platform.indexOf("async function ensureDuringSessionAssignment"),
    platform.indexOf("async function adaptiveCurriculumForSession"),
  );
  const copy = prep.slice(
    prep.indexOf("async function copyHomeworkIntoDuringSession"),
    prep.indexOf("async function ensureOriginalPracticeQuestion"),
  );
  const live = hardSets.slice(
    hardSets.indexOf("async function liveDuringAssignments"),
    hardSets.indexOf("async function markSessionNeedsHardQuestions"),
  );
  assert.match(prepEnsure, /resolveDuringSessionAssignment/);
  assert.match(platformEnsure, /resolveDuringSessionAssignment/);
  assert.match(copy, /duringSessionAcceptsSessionWork/);
  assert.match(live, /isHardChallengeReserve/);
});

test("the reserve title is not SAT pre-work and not the in-session practice quiz", () => {
  const title = hardChallengeSetTitle(5, "Taito’s SAT Session with Eunice");
  assert.match(title, /Hard/);
  assert.match(title, /\(5\)/);
  assert.equal(title.includes("SAT pre-work"), false);
  assert.equal(sessionPreworkDedupeSlot(title), null);
  assert.equal(hardChallengeTitleIsPrework(title), false);
  assert.notEqual(title, IN_SESSION_PRACTICE_TITLE);
  assert.equal(title.includes("During session practice"), false);
  assert.equal(sessionPreworkDedupeSlot("SAT pre-work (30–50 questions) — Taito"), "sat-bank-prework");
});
