import assert from "node:assert/strict";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  courseMembershipsTable,
  creditLedgerTable,
  db,
  invoicesTable,
  loginActivityTable,
  paymentsTable,
  usersTable,
  wiseOrdersTable,
  type AppUser,
} from "@workspace/db";
import { eq, inArray } from "drizzle-orm";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import platformRouter from "../routes/platform";
import { remainingCreditHours } from "./credit-hours";
import { setTransactionalEmailTestTransport } from "./transactional-email";
import {
  fulfillMatchingWiseCredits,
  handleWiseWebhook,
  reconcilePendingWiseOrders,
  setWiseFetchForTests,
  WISE_WEBHOOK_PATH,
} from "./wise-verification";
import { markWiseOrderPaidAndGrantCredits } from "./wise-orders";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();

function signBody(body: string): string {
  const signer = createSign("RSA-SHA256");
  signer.update(body);
  signer.end();
  return signer.sign(privateKey, "base64");
}

function testAuthMiddleware(user?: AppUser) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const auth = Object.assign(
      () =>
        user
          ? {
              tokenType: "session_token",
              userId: user.clerkUserId,
              sessionClaims: {
                userId: user.clerkUserId,
                email: user.email,
                name: user.displayName,
              },
              sessionId: `wise-verification-http-test:${user.id}`,
            }
          : {
              tokenType: "session_token",
              userId: null,
              sessionClaims: null,
              sessionId: null,
            },
      { [Symbol.for("@clerk/express.auth")]: true },
    );
    (req as Request & { auth?: unknown }).auth = auth;
    next();
  };
}

async function startApiServer(user?: AppUser) {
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

async function startWebhookServer() {
  const app = express();
  app.post(WISE_WEBHOOK_PATH, express.raw({ type: "application/json" }), async (req, res) => {
    const result = await handleWiseWebhook({
      rawBody: Buffer.isBuffer(req.body) ? req.body : Buffer.from(""),
      signatureHeader: req.header("x-signature-sha256") ?? undefined,
      testNotification: String(req.header("x-test-notification") ?? "").toLowerCase() === "true",
    });
    res.status(result.status).json(result.body);
  });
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

async function creditHours(userId: string): Promise<number> {
  const entries = await db
    .select({
      entryType: creditLedgerTable.entryType,
      hours: creditLedgerTable.hours,
    })
    .from(creditLedgerTable)
    .where(eq(creditLedgerTable.clientUserId, userId));
  return remainingCreditHours(entries);
}

async function createPendingOrder(
  baseUrl: string,
  productId: string,
): Promise<{ orderId: string; referenceCode: string; amountCents: number }> {
  const created = await fetch(`${baseUrl}/api/payments/wise-checkout`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ productId }),
  });
  assert.equal(created.status, 201);
  return (await created.json()) as { orderId: string; referenceCode: string; amountCents: number };
}

function creditPayload(args: {
  amount: number;
  currency: string;
  reference: string;
  stepId: string;
  transactionType?: string;
}) {
  return JSON.stringify({
    event_type: "balances#update",
    data: {
      resource: { type: "balance-account", id: 1, profile_id: 62897005 },
      amount: args.amount,
      currency: args.currency,
      transaction_type: args.transactionType ?? "credit",
      step_id: args.stepId,
      transfer_reference: args.reference,
    },
  });
}

test("Wise auto-verification matches strictly and grants credits once", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for Wise verification coverage");
    return;
  }

  const suffix = randomUUID().slice(0, 8);
  const [student] = await db
    .insert(usersTable)
    .values({
      clerkUserId: `wise-verify-student:${suffix}`,
      email: `wise-verify-student-${suffix}@example.invalid`,
      displayName: "Wise Verify Student",
      role: "student",
    })
    .returning();
  const [admin] = await db
    .insert(usersTable)
    .values({
      clerkUserId: `wise-verify-admin:${suffix}`,
      email: `wise-verify-admin-${suffix}@example.invalid`,
      displayName: "Wise Verify Admin",
      role: "administrator",
    })
    .returning();

  const previousStudentIds = process.env.ACCEPTED_STUDENT_CLERK_USER_IDS;
  const previousAdminIds = process.env.ACCEPTED_ADMIN_CLERK_USER_IDS;
  const previousPublicKey = process.env.WISE_WEBHOOK_PUBLIC_KEY;
  const previousToken = process.env.WISE_API_TOKEN;
  const previousProfile = process.env.WISE_PROFILE_ID;
  process.env.ACCEPTED_STUDENT_CLERK_USER_IDS = student!.clerkUserId;
  process.env.ACCEPTED_ADMIN_CLERK_USER_IDS = admin!.clerkUserId;
  process.env.WISE_WEBHOOK_PUBLIC_KEY = publicPem;
  process.env.WISE_PROFILE_ID = "62897005";
  delete process.env.WISE_API_TOKEN;
  setTransactionalEmailTestTransport(async () => {
    throw new Error("Resend is unavailable");
  });

  const studentServer = await startApiServer(student);
  const adminServer = await startApiServer(admin);
  const webhookServer = await startWebhookServer();
  const createdOrderIds: string[] = [];

  try {
    const listed = await fetch(`${studentServer.baseUrl}/api/public/products`);
    assert.equal(listed.status, 200);
    const products = (await listed.json()) as Array<{ id: string; slug: string }>;
    const pack = products.find((product) => product.slug === "sat-complete-xavier-eunice-10");
    const single = products.find((product) => product.slug === "sat-xavier-60");
    assert.ok(pack);
    assert.ok(single);

    const missingSig = await fetch(`${webhookServer.baseUrl}${WISE_WEBHOOK_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: creditPayload({
        amount: 1620,
        currency: "USD",
        reference: "WISE-NONE",
        stepId: "missing-sig",
      }),
    });
    assert.equal(missingSig.status, 401);

    const order = await createPendingOrder(studentServer.baseUrl, pack.id);
    createdOrderIds.push(order.orderId);
    assert.equal(await creditHours(student!.id), 0);

    const mismatches = [
      creditPayload({
        amount: 1620,
        currency: "GBP",
        reference: order.referenceCode,
        stepId: `gbp-${suffix}`,
      }),
      creditPayload({
        amount: 1619,
        currency: "USD",
        reference: order.referenceCode,
        stepId: `amount-${suffix}`,
      }),
      creditPayload({
        amount: 1620,
        currency: "USD",
        reference: "WISE-WRONGREF",
        stepId: `ref-${suffix}`,
      }),
      creditPayload({
        amount: 1620,
        currency: "USD",
        reference: order.referenceCode,
        stepId: `debit-${suffix}`,
        transactionType: "debit",
      }),
    ];
    for (const body of mismatches) {
      const response = await fetch(`${webhookServer.baseUrl}${WISE_WEBHOOK_PATH}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-signature-sha256": signBody(body),
        },
        body,
      });
      assert.equal(response.status, 200);
    }
    assert.equal(await creditHours(student!.id), 0);
    const [stillPending] = await db
      .select()
      .from(wiseOrdersTable)
      .where(eq(wiseOrdersTable.id, order.orderId))
      .limit(1);
    assert.equal(stillPending?.status, "pending");

    const matchBody = creditPayload({
      amount: 1620,
      currency: "USD",
      reference: `Paid ${order.referenceCode}`,
      stepId: `match-${suffix}`,
    });
    const matched = await fetch(`${webhookServer.baseUrl}${WISE_WEBHOOK_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature-sha256": signBody(matchBody),
      },
      body: matchBody,
    });
    assert.equal(matched.status, 200);
    assert.equal(await creditHours(student!.id), 10);
    const [paid] = await db
      .select()
      .from(wiseOrdersTable)
      .where(eq(wiseOrdersTable.id, order.orderId))
      .limit(1);
    assert.equal(paid?.status, "paid");
    assert.equal(paid?.verificationSource, "wise_webhook");
    assert.equal(paid?.wiseTransactionId, `match-${suffix}`);
    const originals = await db
      .select()
      .from(creditLedgerTable)
      .where(eq(creditLedgerTable.clientUserId, student!.id));
    assert.deepEqual(
      originals
        .filter((entry) => entry.entryType === "original")
        .map((entry) => Number(entry.hours))
        .sort((left, right) => left - right),
      [4, 6],
    );

    const replay = await fetch(`${webhookServer.baseUrl}${WISE_WEBHOOK_PATH}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature-sha256": signBody(matchBody),
      },
      body: matchBody,
    });
    assert.equal(replay.status, 200);
    assert.equal(await creditHours(student!.id), 10);

    const second = await createPendingOrder(studentServer.baseUrl, pack.id);
    createdOrderIds.push(second.orderId);
    await assert.rejects(
      () =>
        markWiseOrderPaidAndGrantCredits({
          orderId: second.orderId,
          verificationSource: "wise_poll",
          wiseTransactionId: `match-${suffix}`,
        }),
      /already fulfilled another order/,
    );
    assert.equal(await creditHours(student!.id), 10);
    const [secondStored] = await db
      .select()
      .from(wiseOrdersTable)
      .where(eq(wiseOrdersTable.id, second.orderId))
      .limit(1);
    assert.equal(secondStored?.status, "pending");

    const concurrent = await createPendingOrder(studentServer.baseUrl, single.id);
    createdOrderIds.push(concurrent.orderId);
    const hoursBeforeRace = await creditHours(student!.id);
    await Promise.all([
      fulfillMatchingWiseCredits(
        [
          {
            id: `race-${suffix}`,
            type: "CREDIT",
            status: "completed",
            amountCents: concurrent.amountCents,
            currency: "USD",
            referenceText: concurrent.referenceCode,
          },
        ],
        "wise_poll",
      ),
      markWiseOrderPaidAndGrantCredits({
        orderId: concurrent.orderId,
        actorUserId: admin!.id,
        verificationSource: "admin_manual",
      }),
    ]);
    assert.equal(await creditHours(student!.id), hoursBeforeRace + 1);
    const raceRows = await db
      .select()
      .from(creditLedgerTable)
      .where(eq(creditLedgerTable.clientUserId, student!.id));
    assert.equal(
      raceRows.filter((entry) => entry.entryType === "original").length,
      3,
    );

    process.env.WISE_API_TOKEN = "wise-test-token";
    const pollOrder = await createPendingOrder(studentServer.baseUrl, single.id);
    createdOrderIds.push(pollOrder.orderId);
    setWiseFetchForTests(async (input) => {
      const url = String(input);
      if (url.includes("/balances?")) {
        return new Response(JSON.stringify([{ id: 77, currency: "USD", type: "STANDARD" }]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(
        JSON.stringify({
          transactions: [
            {
              type: "DEBIT",
              amount: { value: -pollOrder.amountCents / 100, currency: "USD" },
              referenceNumber: `debit-${suffix}`,
              details: { paymentReference: pollOrder.referenceCode },
            },
            {
              type: "CREDIT",
              amount: { value: pollOrder.amountCents / 100, currency: "USD" },
              referenceNumber: `poll-${suffix}`,
              details: { paymentReference: pollOrder.referenceCode },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });
    const synced = await fetch(`${adminServer.baseUrl}/api/admin/wise-orders/sync`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(synced.status, 200);
    const [polled] = await db
      .select()
      .from(wiseOrdersTable)
      .where(eq(wiseOrdersTable.id, pollOrder.orderId))
      .limit(1);
    assert.equal(polled?.status, "paid");
    assert.equal(polled?.verificationSource, "wise_poll");
    assert.equal(polled?.wiseTransactionId, `poll-${suffix}`);

    const checked = await fetch(
      `${studentServer.baseUrl}/api/payments/wise-orders/${pollOrder.orderId}/check`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    assert.equal(checked.status, 200);
    const checkedBody = (await checked.json()) as { status: string };
    assert.equal(checkedBody.status, "paid");

    delete process.env.WISE_API_TOKEN;
    const skipped = await reconcilePendingWiseOrders();
    assert.equal(skipped.skipped, true);
    assert.equal(skipped.reason, "wise_api_unconfigured");
  } finally {
    setWiseFetchForTests();
    setTransactionalEmailTestTransport(undefined);
    await studentServer.close();
    await adminServer.close();
    await webhookServer.close();
    if (previousStudentIds === undefined) delete process.env.ACCEPTED_STUDENT_CLERK_USER_IDS;
    else process.env.ACCEPTED_STUDENT_CLERK_USER_IDS = previousStudentIds;
    if (previousAdminIds === undefined) delete process.env.ACCEPTED_ADMIN_CLERK_USER_IDS;
    else process.env.ACCEPTED_ADMIN_CLERK_USER_IDS = previousAdminIds;
    if (previousPublicKey === undefined) delete process.env.WISE_WEBHOOK_PUBLIC_KEY;
    else process.env.WISE_WEBHOOK_PUBLIC_KEY = previousPublicKey;
    if (previousToken === undefined) delete process.env.WISE_API_TOKEN;
    else process.env.WISE_API_TOKEN = previousToken;
    if (previousProfile === undefined) delete process.env.WISE_PROFILE_ID;
    else process.env.WISE_PROFILE_ID = previousProfile;
    if (createdOrderIds.length > 0) {
      await db.delete(wiseOrdersTable).where(inArray(wiseOrdersTable.id, createdOrderIds));
    }
    const payments = await db
      .select({ id: paymentsTable.id, invoiceId: paymentsTable.invoiceId })
      .from(paymentsTable)
      .where(eq(paymentsTable.clientUserId, student!.id));
    await db.delete(creditLedgerTable).where(eq(creditLedgerTable.clientUserId, student!.id));
    if (payments.length > 0) {
      await db.delete(paymentsTable).where(eq(paymentsTable.clientUserId, student!.id));
    }
    const invoiceIds = payments.map((payment) => payment.invoiceId).filter((id): id is string => Boolean(id));
    if (invoiceIds.length > 0) {
      await db.delete(invoicesTable).where(inArray(invoicesTable.id, invoiceIds));
    }
    const userIds = [student!.id, admin!.id];
    await db.delete(loginActivityTable).where(inArray(loginActivityTable.userId, userIds));
    await db.delete(courseMembershipsTable).where(inArray(courseMembershipsTable.userId, userIds));
    await db.delete(usersTable).where(inArray(usersTable.id, userIds));
  }
});
