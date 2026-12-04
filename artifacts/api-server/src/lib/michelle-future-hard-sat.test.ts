import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
// @ts-expect-error Native Node test execution requires the source extension.
import { MICHELLE_MAKAREM_USER_ID, MICHELLE_NOV16_SOPHIA_LAMAS_SESSION_ID } from "./no-auto-prework-clients.ts";
// @ts-expect-error Native Node test execution requires the source extension.
import { isMichelleFutureHardSatSession } from "./sat-hard-sets.ts";
// @ts-expect-error Native Node test execution requires the source extension.
import { XAVIER_MORALES_USER_ID } from "./skips-auto-prework-tutors.ts";

const michelle = {
  clientUserId: MICHELLE_MAKAREM_USER_ID,
  subject: "SAT",
  timezone: "America/New_York",
};

test("Michelle's Nov 16 session is never selected for a hard-set refresh", () => {
  assert.equal(
    isMichelleFutureHardSatSession({
      ...michelle,
      id: MICHELLE_NOV16_SOPHIA_LAMAS_SESSION_ID,
      dateTime: new Date("2026-11-16T14:00:00.000Z"),
    }),
    false,
  );
  assert.equal(
    isMichelleFutureHardSatSession({
      ...michelle,
      id: "011e67c6-651d-4ab7-9a46-399635e4a4b4",
      dateTime: new Date("2026-11-15T17:00:00.000Z"),
    }),
    false,
  );
  assert.equal(
    isMichelleFutureHardSatSession({
      ...michelle,
      id: "3499bc71-7efd-479d-b386-a48f321d369d",
      dateTime: new Date("2026-11-17T14:00:00.000Z"),
      timezone: "Asia/Dubai",
    }),
    true,
  );
  assert.equal(
    isMichelleFutureHardSatSession({
      ...michelle,
      id: "91ef8c28-9455-4c9c-aa37-d19881d50666",
      dateTime: new Date("2026-11-22T17:00:00.000Z"),
    }),
    true,
  );
  const michelleWithXavier = {
    ...michelle,
    id: "91ef8c28-9455-4c9c-aa37-d19881d50666",
    dateTime: new Date("2026-11-22T17:00:00.000Z"),
    tutorUserId: XAVIER_MORALES_USER_ID,
  };
  assert.equal(isMichelleFutureHardSatSession(michelleWithXavier), true);
  assert.equal(
    isMichelleFutureHardSatSession({
      ...michelle,
      id: "91ef8c28-9455-4c9c-aa37-d19881d50666",
      dateTime: new Date("2026-11-22T17:00:00.000Z"),
      bookingStatus: "cancelled",
    }),
    false,
  );
  assert.equal(
    isMichelleFutureHardSatSession({
      ...michelle,
      clientUserId: "someone-else",
      id: "91ef8c28-9455-4c9c-aa37-d19881d50666",
      dateTime: new Date("2026-11-22T17:00:00.000Z"),
    }),
    false,
  );
});

test("an unattempted hard in-session set is replaced when it is not the required section", () => {
  const source = readFileSync(new URL("./sat-hard-sets.ts", import.meta.url), "utf8");
  const start = source.indexOf("export async function ensureHardSatInSession(");
  const body = source.slice(start, source.indexOf("\nexport async function fillUnattemptedOfficialHardInSession", start));
  assert.match(body, /assignmentMatchesRequiredSections/);
  assert.match(body, /!item\.everyKeyIsHard \|\| !sectionOk/);
  assert.match(body, /officialHardInSessionItems\(\s*session,\s*shortHard \? \[\.\.\.replaceableIds, shortHard\.row\.id\] : replaceableIds,/);
});

test("assignment source keys fall back to question tags when the bank link is missing", () => {
  const source = readFileSync(new URL("./sat-hard-sets.ts", import.meta.url), "utf8");
  assert.match(source, /sourceKeyFromQuestionTags/);
  assert.match(source, /michelleHardPoolSourceKeys/);
  assert.match(source, /isOfficialHardTailItem/);
  assert.match(source, /formatMichelleHardAssignmentTitle/);
});

test("Michelle hard refresh classifies with the hard-tail pool, not all of module 2", () => {
  const source = readFileSync(new URL("./sat-hard-sets.ts", import.meta.url), "utf8");
  const start = source.indexOf("export async function ensureHardSatPrework(");
  const body = source.slice(start, source.indexOf("export async function officialHardInSessionItems", start));
  assert.match(body, /const hardKeys = await hardKeysForSession\(session\)/);
  assert.doesNotMatch(body, /const hardKeys = await hardPoolSourceKeys\(\)/);
  const checksStart = source.indexOf("async function assignedHardSetChecks(");
  const checks = source.slice(
    checksStart,
    source.indexOf("export async function resolveHardSatShortfallAlert", checksStart),
  );
  assert.match(checks, /hardKeysForSession\(session\)/);
  assert.match(checks, /!isMichelleFutureHardSatSession\(session\)/);
  assert.match(source, /sectionFromAssignedSourceKey/);
});

test("Michelle official pre-work does not reshuffle a full hard-tail set", () => {
  const source = readFileSync(new URL("./sat-hard-sets.ts", import.meta.url), "utf8");
  const start = source.indexOf("async function assignOfficialFormPrework(");
  const body = source.slice(start, source.indexOf("export async function ensureHardSatPrework(", start));
  assert.match(body, /if \(michelleHard && fullHard\)/);
  assert.match(body, /return \{ action: "unchanged", assignmentId: fullHard\.row\.id \}/);
});
