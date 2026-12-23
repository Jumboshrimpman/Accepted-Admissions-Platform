import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  creditLedgerTable,
  db,
  loginActivityTable,
  satProductsTable,
  usersTable,
  type AppUser,
} from "@workspace/db";
import { eq, inArray, or } from "drizzle-orm";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import platformRouter from "../routes/platform";
import {
  MICHELLE_MAKAREM_CLERK_USER_ID,
  MICHELLE_MAKAREM_EMAIL,
} from "./calendar-pair-attendees";
import { SOPHIA_SLEIMAN_SAT_USER_ID } from "./sat-tutor-pricing";

function testAuthMiddleware(user: AppUser) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const auth = Object.assign(
      () => ({
        tokenType: "session_token",
        userId: user.clerkUserId,
        sessionClaims: {
          userId: user.clerkUserId,
          email: user.email,
          name: user.displayName,
        },
        sessionId: `sat-retired-credits-http-test:${user.id}`,
      }),
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as Request & { auth?: unknown }).auth = auth;
    next();
  };
}

async function startServer(user: AppUser) {
  const app = express();
  app.use(express.json());
  app.use(testAuthMiddleware(user));
  app.use("/api", platformRouter);
  const server = app.listen(0);
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

async function productBySlug(slug: string) {
  const [product] = await db
    .select()
    .from(satProductsTable)
    .where(eq(satProductsTable.slug, slug))
    .limit(1);
  return product;
}

test("retired 90 and 120 SAT credits still appear in remaining balances and Sophia preview", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for retired SAT credit HTTP coverage");
    return;
  }

  const suffix = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const createdLedgerIds: string[] = [];
  const previousStudentIds = process.env.ACCEPTED_STUDENT_CLERK_USER_IDS;
  const previousAdminIds = process.env.ACCEPTED_ADMIN_CLERK_USER_IDS;
  let michelleServer: Awaited<ReturnType<typeof startServer>> | undefined;
  let adminServer: Awaited<ReturnType<typeof startServer>> | undefined;

  try {
    const [admin] = await db
      .insert(usersTable)
      .values({
        clerkUserId: `sat-retired-admin:${suffix}`,
        email: `sat-retired-admin-${suffix}@example.invalid`,
        displayName: "Retired Credits Admin",
        role: "administrator",
      })
      .returning();
    createdUserIds.push(admin!.id);

    const existingMichelle = await db
      .select()
      .from(usersTable)
      .where(
        or(
          eq(usersTable.email, MICHELLE_MAKAREM_EMAIL),
          eq(usersTable.clerkUserId, MICHELLE_MAKAREM_CLERK_USER_ID),
        ),
      );
    let michelle =
      existingMichelle.find(
        (user) =>
          user.clerkUserId === MICHELLE_MAKAREM_CLERK_USER_ID &&
          user.email === MICHELLE_MAKAREM_EMAIL,
      ) ?? existingMichelle[0];
    if (!michelle) {
      const [createdMichelle] = await db
        .insert(usersTable)
        .values({
          clerkUserId: MICHELLE_MAKAREM_CLERK_USER_ID,
          email: MICHELLE_MAKAREM_EMAIL,
          displayName: "Michelle Makarem",
          role: "student",
        })
        .returning();
      michelle = createdMichelle;
      createdUserIds.push(michelle!.id);
    }
    assert.ok(michelle);

    const [existingSophia] = await db
      .select()
      .from(usersTable)
      .where(eq(usersTable.id, SOPHIA_SLEIMAN_SAT_USER_ID))
      .limit(1);
    let sophia = existingSophia;
    if (!sophia) {
      const [createdSophia] = await db
        .insert(usersTable)
        .values({
          id: SOPHIA_SLEIMAN_SAT_USER_ID,
          clerkUserId: `sat-retired-sophia:${suffix}`,
          email: `sat-retired-sophia-${suffix}@example.invalid`,
          displayName: "Sophia Sleiman",
          role: "student",
        })
        .returning();
      sophia = createdSophia;
      createdUserIds.push(sophia!.id);
    }
    assert.ok(sophia);

    process.env.ACCEPTED_STUDENT_CLERK_USER_IDS = michelle.clerkUserId;
    process.env.ACCEPTED_ADMIN_CLERK_USER_IDS = admin!.clerkUserId;
    michelleServer = await startServer(michelle);
    adminServer = await startServer(admin!);

    const listed = await fetch(`${michelleServer.baseUrl}/api/public/products`);
    assert.equal(listed.status, 200);
    const products = (await listed.json()) as Array<{ slug: string }>;
    assert.equal(products.some((product) => product.slug === "sat-xavier-90"), false);
    assert.equal(products.some((product) => product.slug === "sat-eunice-120"), false);
    assert.equal(products.some((product) => product.slug === "sat-xavier-60"), true);
    assert.equal(products.some((product) => product.slug === "sat-xavier-5"), true);

    const xavierNinety = await productBySlug("sat-xavier-90");
    const euniceOneTwenty = await productBySlug("sat-eunice-120");
    assert.ok(xavierNinety, "sat-xavier-90 must remain as a credit-bearing row");
    assert.ok(euniceOneTwenty, "sat-eunice-120 must remain as a credit-bearing row");
    assert.equal(xavierNinety.active, false);
    assert.equal(euniceOneTwenty.active, false);

    const michelleBefore = (await (
      await fetch(`${michelleServer.baseUrl}/api/dashboard`)
    ).json()) as {
      credits: { remainingHours: number; creditsRemainingLabel?: string };
    };
    const previewBefore = (await (
      await fetch(`${adminServer.baseUrl}/api/admin/clients/${sophia.id}/dashboard`)
    ).json()) as {
      previewSatTutors?: Array<{ tutorKey: string; prepaidHours: number }>;
      previewOffers?: Array<{ slug?: string }>;
    };
    const euniceHoursBefore =
      previewBefore.previewSatTutors?.find((tutor) => tutor.tutorKey === "eunice")?.prepaidHours ?? 0;

    const [michelleLedger] = await db
      .insert(creditLedgerTable)
      .values({
        clientUserId: michelle.id,
        productId: xavierNinety.id,
        entryType: "original",
        hours: 1.5,
        note: `sat-retired-credits-michelle-${suffix}`,
      })
      .returning();
    createdLedgerIds.push(michelleLedger!.id);
    const [sophiaLedger] = await db
      .insert(creditLedgerTable)
      .values({
        clientUserId: sophia.id,
        productId: euniceOneTwenty.id,
        entryType: "original",
        hours: 2,
        note: `sat-retired-credits-sophia-${suffix}`,
      })
      .returning();
    createdLedgerIds.push(sophiaLedger!.id);

    const michelleAfter = (await (
      await fetch(`${michelleServer.baseUrl}/api/dashboard`)
    ).json()) as {
      credits: { remainingHours: number; creditsRemainingLabel?: string };
    };
    assert.equal(
      Number(michelleAfter.credits.remainingHours),
      Number(michelleBefore.credits.remainingHours) + 1.5,
    );
    assert.match(michelleAfter.credits.creditsRemainingLabel ?? "", /Xavier/);

    const previewAfterResponse = await fetch(
      `${adminServer.baseUrl}/api/admin/clients/${sophia.id}/dashboard`,
    );
    assert.equal(previewAfterResponse.status, 200);
    const previewAfter = (await previewAfterResponse.json()) as {
      previewSatTutors?: Array<{ tutorKey: string; prepaidHours: number }>;
      previewOffers?: Array<{ slug?: string }>;
      credits: { creditsRemainingLabel?: string };
    };
    const euniceHoursAfter =
      previewAfter.previewSatTutors?.find((tutor) => tutor.tutorKey === "eunice")?.prepaidHours ?? 0;
    assert.equal(euniceHoursAfter, euniceHoursBefore + 2);
    assert.match(previewAfter.credits.creditsRemainingLabel ?? "", /Eunice/);
    assert.equal(
      (previewAfter.previewOffers ?? []).some((offer) => offer.slug === "sat-eunice-120"),
      false,
    );
    assert.equal(
      (previewAfter.previewOffers ?? []).some((offer) => offer.slug === "sat-xavier-90"),
      false,
    );
  } finally {
    await michelleServer?.close();
    await adminServer?.close();
    if (previousStudentIds === undefined) delete process.env.ACCEPTED_STUDENT_CLERK_USER_IDS;
    else process.env.ACCEPTED_STUDENT_CLERK_USER_IDS = previousStudentIds;
    if (previousAdminIds === undefined) delete process.env.ACCEPTED_ADMIN_CLERK_USER_IDS;
    else process.env.ACCEPTED_ADMIN_CLERK_USER_IDS = previousAdminIds;
    if (createdLedgerIds.length > 0) {
      await db.delete(creditLedgerTable).where(inArray(creditLedgerTable.id, createdLedgerIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(loginActivityTable).where(inArray(loginActivityTable.userId, createdUserIds));
      await db.delete(usersTable).where(inArray(usersTable.id, createdUserIds));
    }
  }
});
