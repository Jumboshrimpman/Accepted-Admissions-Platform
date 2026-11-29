import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import {
  adminNotificationsTable,
  assignmentQuestionsTable,
  assignmentsTable,
  auditLogsTable,
  bankQuestionsTable,
  coursesTable,
  curriculumBlocksTable,
  db,
  examSourceCollectionsTable,
  questionsTable,
  sessionPreworkPlansTable,
  sessionsTable,
  usersTable,
} from "@workspace/db";
import { canAssignCleanStudentQuizSet } from "./sat-bank-diagnostic-quality.ts";
import { ensureHardChallengeReserve } from "./sat-hard-reserve.ts";
import { ensureHardSatPrework } from "./sat-hard-sets.ts";
import { SOPHIA_SLEIMAN_SAT_USER_ID } from "./sat-tutor-pricing.ts";

const choices = ["A", "B", "C", "D"].map((label) => ({
  id: label.toLowerCase(),
  label,
  text: label === "A" ? "selecting" : label === "B" ? "inspecting" : label === "C" ? "creating" : "deciding",
}));

function readingItem(index: number) {
  return {
    id: `rw-${index}`,
    section: "rw",
    prompt: "Which choice completes the text with the most logical and precise word or phrase?",
    choices,
    questionType: "mcq",
    correctAnswer: "A",
  };
}

test("rw-only pre-work clears the assign bar and does not repeat the reserve", async () => {
  const reading = Array.from({ length: 40 }, (_, index) => readingItem(index + 1));
  assert.equal(canAssignCleanStudentQuizSet(reading), false);
  assert.equal(canAssignCleanStudentQuizSet(reading, { allowSingleSection: true }), true);
  assert.equal(
    canAssignCleanStudentQuizSet(
      [{ ...reading[0]!, id: "junk", prompt: "2 –4x –7x = –36" }],
      { allowSingleSection: true },
    ),
    false,
  );

  const [{ officialCount }] = await db
    .select({ officialCount: sql<number>`count(*)` })
    .from(bankQuestionsTable)
    .where(eq(bankQuestionsTable.sourceKind, "official_extract"));
  assert.equal(Number(officialCount ?? 0), 0);

  const suffix = randomUUID();
  const [existing] = await db
    .select({ id: usersTable.id })
    .from(usersTable)
    .where(eq(usersTable.id, SOPHIA_SLEIMAN_SAT_USER_ID))
    .limit(1);
  const createdStudent = !existing;
  const student = existing ?? (await db
    .insert(usersTable)
    .values({
      id: SOPHIA_SLEIMAN_SAT_USER_ID,
      clerkUserId: `sophia-rw-${suffix}`,
      email: `sophia-rw-${suffix}@example.invalid`,
      displayName: "Sophia Sleiman",
      role: "student",
    })
    .returning())[0]!;
  const [course] = await db
    .insert(coursesTable)
    .values({ title: `RW prework ${suffix}`, subject: "SAT", term: "Fall 2026", status: "active" })
    .returning();
  const [collection] = await db
    .insert(examSourceCollectionsTable)
    .values({
      examFamily: "sat",
      examVariant: "digital",
      practiceTestNumber: 4,
      title: `RW prework bank ${suffix}`,
      slug: `rw-prework-${suffix}`,
      extractStatus: "complete",
    })
    .returning();
  const row = (form: number, module: number, questionNumber: number) => ({
    sourceKey: `rw-prework-${suffix}-pt${form}-m${module}-q${questionNumber}`,
    collectionId: collection!.id,
    examFamily: "sat",
    examVariant: "digital",
    practiceTestNumber: form,
    section: "rw" as const,
    module,
    questionNumber,
    position: form * 1000 + module * 100 + questionNumber,
    prompt: "Which choice completes the text with the most logical and precise word or phrase?",
    choices,
    correctAnswer: "A",
    officialExplanation: "The cited choice fits the sentence.",
    figures: [],
    questionType: "mcq",
    estimatedSeconds: 90,
    sourceKind: "official_extract",
    extractGaps: {},
  });
  await db.insert(bankQuestionsTable).values([
    ...Array.from({ length: 37 }, (_, index) => row(4, 1, index + 1)),
    ...Array.from({ length: 3 }, (_, index) => row(4, 2, 20 + index)),
    ...Array.from({ length: 48 }, (_, index) => row(5, 1, index + 1)),
    ...Array.from({ length: 2 }, (_, index) => row(5, 2, 20 + index)),
  ]);
  const [session] = await db
    .insert(sessionsTable)
    .values({
      courseId: course!.id,
      clientUserId: student.id,
      dateTime: new Date("2026-11-04T15:00:00.000Z"),
      timezone: "America/New_York",
      subject: "SAT",
      title: "Sophia’s SAT Session with Eunice",
      status: "published",
      bookingStatus: "confirmed",
    })
    .returning();

  try {
    const reserve = await ensureHardChallengeReserve(session!);
    assert.equal(reserve.action, "created");
    assert.equal(reserve.questionCount, 5);
    const again = await ensureHardChallengeReserve(session!);
    assert.equal(again.action, "kept");
    assert.equal(again.assignmentId, reserve.assignmentId);
    assert.equal(again.questionCount, 5);
    const prework = await ensureHardSatPrework(session!, student.id);
    assert.equal(prework.action, "assigned");
    if (prework.action !== "assigned") return;
    assert.equal(prework.result.questionCount, 40);
    const links = await db
      .select({
        assignmentId: assignmentsTable.id,
        title: assignmentsTable.title,
        deliveryPhase: assignmentsTable.deliveryPhase,
        sourceKey: bankQuestionsTable.sourceKey,
        practiceTestNumber: bankQuestionsTable.practiceTestNumber,
        reserve: assignmentsTable.hardChallengeReserve,
      })
      .from(assignmentQuestionsTable)
      .innerJoin(assignmentsTable, eq(assignmentsTable.id, assignmentQuestionsTable.assignmentId))
      .innerJoin(
        bankQuestionsTable,
        eq(bankQuestionsTable.linkedQuestionId, assignmentQuestionsTable.questionId),
      )
      .where(
        and(eq(assignmentsTable.sessionId, session!.id), ne(assignmentsTable.status, "archived")),
      );
    const duringLinks = links.filter((row) => row.deliveryPhase === "during_session");
    const preworkLinks = links.filter((row) => row.deliveryPhase === "before_session");
    const duringIds = new Set(duringLinks.map((row) => row.assignmentId));
    const duringKeys = duringLinks.map((row) => row.sourceKey);
    const preworkKeys = new Set(preworkLinks.map((row) => row.sourceKey));
    assert.equal(duringIds.size, 1);
    assert.equal(duringLinks.every((row) => row.reserve === false), true);
    assert.equal(duringLinks.every((row) => !/^Hard challenge set \(/i.test(row.title)), true);
    assert.equal(duringKeys.length, 5);
    assert.equal(preworkKeys.size, 40);
    assert.equal(duringKeys.some((key) => preworkKeys.has(key)), false);
    assert.equal(new Set(preworkLinks.map((row) => Number(row.practiceTestNumber))).size, 1);
    const third = await ensureHardChallengeReserve(session!);
    assert.equal(third.action, "kept");
    assert.equal(third.assignmentId, reserve.assignmentId);
  } finally {
    const assignmentRows = await db
      .select({ id: assignmentsTable.id })
      .from(assignmentsTable)
      .where(eq(assignmentsTable.sessionId, session!.id));
    const assignmentIds = assignmentRows.map((row) => row.id);
    if (assignmentIds.length > 0) {
      await db.delete(assignmentQuestionsTable).where(inArray(assignmentQuestionsTable.assignmentId, assignmentIds));
    }
    await db.delete(sessionPreworkPlansTable).where(eq(sessionPreworkPlansTable.sessionId, session!.id));
    await db.delete(adminNotificationsTable).where(eq(adminNotificationsTable.sessionId, session!.id));
    await db.delete(curriculumBlocksTable).where(eq(curriculumBlocksTable.sessionId, session!.id));
    await db.delete(auditLogsTable).where(eq(auditLogsTable.entityId, session!.id));
    if (assignmentIds.length > 0) {
      await db.delete(assignmentsTable).where(inArray(assignmentsTable.id, assignmentIds));
    }
    const linked = await db
      .select({ questionId: bankQuestionsTable.linkedQuestionId })
      .from(bankQuestionsTable)
      .where(eq(bankQuestionsTable.collectionId, collection!.id));
    const questionIds = linked.flatMap((row) => (row.questionId ? [row.questionId] : []));
    await db.update(bankQuestionsTable).set({ linkedQuestionId: null }).where(eq(bankQuestionsTable.collectionId, collection!.id));
    if (questionIds.length > 0) {
      await db.delete(questionsTable).where(inArray(questionsTable.id, questionIds));
    }
    await db.delete(bankQuestionsTable).where(eq(bankQuestionsTable.collectionId, collection!.id));
    await db.delete(examSourceCollectionsTable).where(eq(examSourceCollectionsTable.id, collection!.id));
    await db.delete(sessionsTable).where(eq(sessionsTable.id, session!.id));
    await db.delete(coursesTable).where(eq(coursesTable.id, course!.id));
    if (createdStudent) await db.delete(usersTable).where(eq(usersTable.id, student.id));
  }
});

test("an existing hard challenge set is left in place and is not folded", async () => {
  const suffix = randomUUID();
  const [student] = await db
    .insert(usersTable)
    .values({
      clerkUserId: `reserve-keep-${suffix}`,
      email: `reserve-keep-${suffix}@example.invalid`,
      displayName: "Reserve Keep",
      role: "student",
    })
    .returning();
  const [course] = await db
    .insert(coursesTable)
    .values({ title: `Reserve keep ${suffix}`, subject: "SAT", term: "Fall 2026", status: "active" })
    .returning();
  const [session] = await db
    .insert(sessionsTable)
    .values({
      courseId: course!.id,
      clientUserId: student!.id,
      dateTime: new Date("2026-12-01T15:00:00.000Z"),
      timezone: "America/New_York",
      subject: "SAT",
      title: "Reserve Keep SAT Session",
      status: "published",
      bookingStatus: "confirmed",
    })
    .returning();
  const [reserve] = await db
    .insert(assignmentsTable)
    .values({
      courseId: course!.id,
      sessionId: session!.id,
      deliveryPhase: "during_session",
      title: "Hard challenge set (5) — Reserve Keep SAT Session",
      subject: "SAT",
      instructions: "Held for the tutor.",
      status: "draft",
      timeLimitMinutes: 30,
      maxAttempts: 1,
      hardChallengeReserve: true,
    })
    .returning();
  const [practice] = await db
    .insert(assignmentsTable)
    .values({
      courseId: course!.id,
      sessionId: session!.id,
      deliveryPhase: "during_session",
      title: "Hard SAT in-session (20) — Reserve Keep SAT Session",
      subject: "SAT",
      instructions: "Work with your tutor.",
      status: "published",
      timeLimitMinutes: 30,
      maxAttempts: 1,
      hardChallengeReserve: false,
    })
    .returning();

  try {
    const result = await ensureHardChallengeReserve(session!);
    assert.equal(result.action, "kept");
    assert.equal(result.assignmentId, reserve!.id);
    const rows = await db
      .select({
        id: assignmentsTable.id,
        title: assignmentsTable.title,
        status: assignmentsTable.status,
        reserve: assignmentsTable.hardChallengeReserve,
      })
      .from(assignmentsTable)
      .where(and(eq(assignmentsTable.sessionId, session!.id), ne(assignmentsTable.status, "archived")));
    assert.deepEqual(
      rows.map((row) => row.id).sort(),
      [practice!.id, reserve!.id].sort(),
    );
    assert.equal(rows.find((row) => row.id === reserve!.id)?.title, reserve!.title);
    assert.equal(rows.find((row) => row.id === reserve!.id)?.status, "draft");
    assert.equal(rows.find((row) => row.id === practice!.id)?.reserve, false);
  } finally {
    await db.delete(auditLogsTable).where(eq(auditLogsTable.entityId, session!.id));
    await db.delete(assignmentsTable).where(eq(assignmentsTable.sessionId, session!.id));
    await db.delete(sessionsTable).where(eq(sessionsTable.id, session!.id));
    await db.delete(coursesTable).where(eq(coursesTable.id, course!.id));
    await db.delete(usersTable).where(eq(usersTable.id, student!.id));
  }
});
