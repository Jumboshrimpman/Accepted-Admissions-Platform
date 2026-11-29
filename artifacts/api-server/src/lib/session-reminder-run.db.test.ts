import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import EmbeddedPostgres from "embedded-postgres";

type SqlClient = {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
  end(): Promise<void>;
};

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const NOW = new Date("2026-11-27T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const NO_PREWORK = "No pre-work assigned for this session.";
const CHOICES = JSON.stringify([
  { id: "a", label: "A", text: "x/4 = 32" },
  { id: "b", label: "B", text: "x/4 = 5 extra" },
  { id: "c", label: "C", text: "x/4 = 1 extra" },
  { id: "d", label: "D", text: "x/4 = -32" },
]);

type CapturedEmail = { to: string; subject: string; text: string; html: string };

function hoursFromNow(hours: number): string {
  return new Date(NOW.getTime() + hours * HOUR).toISOString();
}

function runMigrations(databaseUrl: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["lib/db/migrate.mjs"], {
      cwd: repoRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      output += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`migrate exited ${code}\n${output}`));
    });
  });
}

async function userId(
  client: SqlClient,
  input: { id?: string; clerk: string; email: string; name: string; role: "student" | "tutor"; timezone: string },
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `insert into users (id, clerk_user_id, email, display_name, role, timezone)
     values (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6)
     returning id`,
    [input.id ?? null, input.clerk, input.email, input.name, input.role, input.timezone],
  );
  return result.rows[0].id;
}

async function sessionId(
  client: SqlClient,
  input: { courseId: string; studentId: string; tutorId: string; hours: number; title: string },
): Promise<string> {
  const result = await client.query<{ id: string }>(
    `insert into sessions (
       course_id, client_user_id, tutor_user_id, date_time, timezone, subject, title,
       status, booking_status, created_at, meet_url
     ) values (
       $1, $2, $3, $4, 'America/New_York', 'SAT', $5,
       'published', 'confirmed', $6, 'https://meet.google.com/rih-iayt-okb'
     ) returning id`,
    [input.courseId, input.studentId, input.tutorId, hoursFromNow(input.hours), input.title, hoursFromNow(-24 * 30)],
  );
  return result.rows[0].id;
}

async function publishedQuiz(
  client: SqlClient,
  input: { courseId: string; sessionId: string; studentId: string; title: string; submitted?: boolean },
): Promise<void> {
  const question = await client.query<{ id: string }>(
    `insert into questions (
       subject, domain, skill, question_type, difficulty, prompt, choices, correct_answer, explanation, review_status
     ) values (
       'Math', 'Algebra', 'Linear equations', 'mcq', 'medium',
       'x/4 + 1 = 33 Which equation has the same solution as the given equation?',
       $1::jsonb, 'A', 'Subtract 1 from both sides.', 'reviewed'
     ) returning id`,
    [CHOICES],
  );
  const assignment = await client.query<{ id: string }>(
    `insert into assignments (
       course_id, session_id, delivery_phase, title, subject, instructions, status, time_limit_minutes
     ) values ($1, $2, 'before_session', $3, 'Math', 'Finish before the session.', 'published', 20)
     returning id`,
    [input.courseId, input.sessionId, input.title],
  );
  await client.query(
    `insert into assignment_questions (assignment_id, question_id, position) values ($1, $2, 1)`,
    [assignment.rows[0].id, question.rows[0].id],
  );
  if (input.submitted) {
    await client.query(
      `insert into attempts (assignment_id, user_id, status, started_at, submitted_at)
       values ($1, $2, 'submitted', $3, $3)`,
      [assignment.rows[0].id, input.studentId, NOW.toISOString()],
    );
  }
}

test("the database loader keeps pre-work on its own session", { timeout: 180000 }, async () => {
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY_NEW;
  delete process.env.SESSION_REMINDERS_ENABLED;
  delete process.env.SESSION_REMINDER_STUDENT_EMAILS;

  const databaseDir = await mkdtemp(path.join(tmpdir(), "session-reminder-pg-"));
  const port = 55432;
  const cluster = new EmbeddedPostgres({
    databaseDir,
    user: "postgres",
    password: "postgres",
    port,
    persistent: false,
    autoRehydrateSymlinks: true,
    onLog: () => undefined,
    onError: () => undefined,
  });
  let poolEnd: (() => Promise<void>) | undefined;
  try {
    await cluster.initialise();
    await cluster.start();
    await cluster.createDatabase("reminders");
    const databaseUrl = `postgres://postgres:postgres@127.0.0.1:${port}/reminders`;
    process.env.DATABASE_URL = databaseUrl;
    await runMigrations(databaseUrl);

    const client = cluster.getPgClient("reminders") as SqlClient;
    await client.connect();
    const taito = await userId(client, {
      clerk: "taito-clerk",
      email: "taito0525@gmail.com",
      name: "Taito Goto",
      role: "student",
      timezone: "America/New_York",
    });
    const michelle = await userId(client, {
      clerk: "user_3JCRGfBj8dgWSjO1r2zeKovFVE7",
      email: "makaremmichelle7@gmail.com",
      name: "Michelle Makarem",
      role: "student",
      timezone: "Asia/Dubai",
    });
    const sophia = await userId(client, {
      id: "bf530aa6-faaa-43df-b3cf-140026f3313e",
      clerk: "sophia-clerk",
      email: "sophiasleiman13@gmail.com",
      name: "Sophia Sleiman",
      role: "student",
      timezone: "Asia/Dubai",
    });
    const tutor = await userId(client, {
      clerk: "eunice-clerk",
      email: "eunice_chon@berkeley.edu",
      name: "Eunice Chon",
      role: "tutor",
      timezone: "America/Los_Angeles",
    });
    const course = await client.query<{ id: string }>(
      `insert into courses (title, subject, term) values ('SAT', 'SAT', 'Fall 2026') returning id`,
    );
    const courseId = course.rows[0].id;
    const taitoQuiz = await sessionId(client, {
      courseId,
      studentId: taito,
      tutorId: tutor,
      hours: 23.5,
      title: "Taito day-before session",
    });
    const taitoOther = await sessionId(client, {
      courseId,
      studentId: taito,
      tutorId: tutor,
      hours: 23.6,
      title: "Taito other session",
    });
    const taitoEmpty = await sessionId(client, {
      courseId,
      studentId: taito,
      tutorId: tutor,
      hours: 23.7,
      title: "Taito empty session",
    });
    const michelleSubmitted = await sessionId(client, {
      courseId,
      studentId: michelle,
      tutorId: tutor,
      hours: 23.4,
      title: "Michelle submitted session",
    });
    const sophiaHour = await sessionId(client, {
      courseId,
      studentId: sophia,
      tutorId: tutor,
      hours: 0.5,
      title: "Sophia hour session",
    });
    const sophiaDay = await sessionId(client, {
      courseId,
      studentId: sophia,
      tutorId: tutor,
      hours: 10,
      title: "Sophia day session",
    });
    await publishedQuiz(client, { courseId, sessionId: taitoQuiz, studentId: taito, title: "Taito session quiz" });
    await publishedQuiz(client, { courseId, sessionId: taitoOther, studentId: taito, title: "Other session quiz" });
    await publishedQuiz(client, {
      courseId,
      sessionId: michelleSubmitted,
      studentId: michelle,
      title: "Michelle submitted quiz",
      submitted: true,
    });
    await publishedQuiz(client, { courseId, sessionId: sophiaDay, studentId: sophia, title: "Sophia day quiz" });
    await client.end();

    const captured: CapturedEmail[] = [];
    const emailMod = await import("./transactional-email.ts");
    emailMod.setTransactionalEmailTestTransport(async (message) => {
      captured.push({
        to: String(message.to),
        subject: message.subject,
        text: message.text,
        html: message.html ?? "",
      });
      return { status: "sent", id: "test" };
    });
    const runMod = await import("./session-reminder-run.ts");
    const result = await runMod.runSessionReminders({ now: NOW });
    const dbMod = await import("@workspace/db");
    dbMod.pool.on("error", () => undefined);
    poolEnd = () => dbMod.pool.end();

    const studentMail = (email: string, title: string) =>
      captured.filter((message) => message.to === email && message.text.includes(title));
    const taitoThis = studentMail("taito0525@gmail.com", "Taito day-before session");
    const taitoElsewhere = studentMail("taito0525@gmail.com", "Taito other session");
    const taitoNone = studentMail("taito0525@gmail.com", "Taito empty session");
    const michelleMail = studentMail("makaremmichelle7@gmail.com", "Michelle submitted session");
    const sophiaSoon = studentMail("sophiasleiman13@gmail.com", "Sophia hour session");
    const sophiaLater = studentMail("sophiasleiman13@gmail.com", "Sophia day session");

    assert.equal(result.failed, 0);
    assert.equal(result.skipped, 0);
    assert.equal(result.sent, 11);
    assert.equal(taitoThis.length, 1);
    assert.match(taitoThis[0].text, /Taito session quiz/);
    assert.match(taitoThis[0].html, /Taito session quiz/);
    assert.doesNotMatch(taitoThis[0].text, /Other session quiz/);
    assert.doesNotMatch(taitoThis[0].html, /Other session quiz/);
    assert.equal(taitoElsewhere.length, 1);
    assert.match(taitoElsewhere[0].text, /Other session quiz/);
    assert.doesNotMatch(taitoElsewhere[0].text, /Taito session quiz/);
    assert.equal(taitoNone.length, 1);
    assert.match(taitoNone[0].text, /No pre-work assigned for this session\./);
    assert.match(taitoNone[0].html, /No pre-work assigned for this session\./);
    assert.equal(taitoNone[0].text.includes(NO_PREWORK), true);
    assert.doesNotMatch(taitoNone[0].text, /Taito session quiz|Other session quiz/);
    assert.equal(michelleMail.length, 1);
    assert.doesNotMatch(michelleMail[0].text, /No pre-work assigned|Michelle submitted quiz|Pre-work/);
    assert.doesNotMatch(michelleMail[0].html, /No pre-work assigned|Michelle submitted quiz|Pre-work/);
    assert.equal(sophiaSoon.length, 1);
    assert.match(sophiaSoon[0].text, /starts in 1 hour/);
    assert.match(sophiaSoon[0].text, /No pre-work assigned for this session\./);
    assert.match(sophiaSoon[0].html, /No pre-work assigned for this session\./);
    assert.doesNotMatch(sophiaSoon[0].text, /Sophia day quiz/);
    assert.equal(sophiaLater.length, 1);
    assert.match(sophiaLater[0].text, /Sophia day quiz/);
    assert.doesNotMatch(sophiaLater[0].text, /No pre-work assigned/);
    for (const message of captured.filter((item) => item.to === "eunice_chon@berkeley.edu")) {
      assert.doesNotMatch(message.text, /Pre-work|No pre-work assigned|quiz/i);
      assert.doesNotMatch(message.html, /Pre-work|No pre-work assigned|quiz/i);
    }
  } finally {
    try {
      const emailMod = await import("./transactional-email.ts");
      emailMod.setTransactionalEmailTestTransport(undefined);
    } catch {
      // The database never came up, so the mail module was not loaded.
    }
    if (poolEnd) await poolEnd().catch(() => undefined);
    await cluster.stop().catch(() => undefined);
    await rm(databaseDir, { recursive: true, force: true }).catch(() => undefined);
  }
});
