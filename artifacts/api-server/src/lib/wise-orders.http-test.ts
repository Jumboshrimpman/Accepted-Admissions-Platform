import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
  satProductsTable,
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
              sessionId: `wise-orders-http-test:${user.id}`,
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

async function startServer(user?: AppUser) {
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

test("Wise checkout stays pending until an administrator grants credits once", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL is required for Wise checkout coverage");
    return;
  }

  const suffix = randomUUID().slice(0, 8);
  const [student] = await db
    .insert(usersTable)
    .values({
      clerkUserId: `wise-student:${suffix}`,
      email: `wise-student-${suffix}@example.invalid`,
      displayName: "Wise Student",
      role: "student",
    })
    .returning();
  const [admin] = await db
    .insert(usersTable)
    .values({
      clerkUserId: `wise-admin:${suffix}`,
      email: `wise-admin-${suffix}@example.invalid`,
      displayName: "Wise Admin",
      role: "administrator",
    })
    .returning();
  const previousStudentIds = process.env.ACCEPTED_STUDENT_CLERK_USER_IDS;
  const previousAdminIds = process.env.ACCEPTED_ADMIN_CLERK_USER_IDS;
  process.env.ACCEPTED_STUDENT_CLERK_USER_IDS = student!.clerkUserId;
  process.env.ACCEPTED_ADMIN_CLERK_USER_IDS = admin!.clerkUserId;
  setTransactionalEmailTestTransport(async () => {
    throw new Error("Resend is unavailable");
  });

  const studentServer = await startServer(student);
  const adminServer = await startServer(admin);
  const createdOrderIds: string[] = [];
  try {
    const listed = await fetch(`${studentServer.baseUrl}/api/public/products`);
    assert.equal(listed.status, 200);
    const products = (await listed.json()) as Array<{ id: string; slug: string; durationHours: number }>;
    const pack = products.find((product) => product.slug === "sat-complete-xavier-eunice-10");
    assert.ok(pack);
    assert.equal(Number(pack.durationHours), 10);
    const [customProduct] = await db
      .select({ id: satProductsTable.id })
      .from(satProductsTable)
      .where(eq(satProductsTable.slug, "sat-custom-10"))
      .limit(1);
    assert.ok(customProduct);
    const customBypass = await fetch(`${studentServer.baseUrl}/api/payments/wise-checkout`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId: customProduct.id }),
    });
    assert.equal(customBypass.status, 400);
    const customBypassBody = (await customBypass.json()) as { error?: string };
    assert.match(customBypassBody.error ?? "", /two tutors/i);
    assert.equal(await creditHours(student!.id), 0);
    const leakedOrders = await db
      .select({ id: wiseOrdersTable.id })
      .from(wiseOrdersTable)
      .where(eq(wiseOrdersTable.clientUserId, student!.id));
    assert.equal(leakedOrders.length, 0);

    const created = await fetch(`${studentServer.baseUrl}/api/payments/wise-checkout`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId: pack.id }),
    });
    assert.equal(created.status, 201);
    const order = (await created.json()) as {
      orderId: string;
      status: string;
      referenceCode: string;
      amountCents: number;
      durationHours: number;
      instructions: string;
      payeeEmail: string;
    };
    createdOrderIds.push(order.orderId);
    assert.equal(order.status, "pending");
    assert.equal(order.durationHours, 10);
    assert.equal(order.amountCents, 154_800);
    assert.equal(order.payeeEmail, "admin@acceptedadmissions.org");
    assert.match(order.referenceCode, /^WISE-/);
    assert.match(order.instructions, /admin@acceptedadmissions.org/);
    assert.equal(await creditHours(student!.id), 0);

    const [stored] = await db
      .select()
      .from(wiseOrdersTable)
      .where(eq(wiseOrdersTable.id, order.orderId))
      .limit(1);
    assert.equal(stored?.status, "pending");
    assert.equal(stored?.currency, "USD");
    const [payment] = await db
      .select()
      .from(paymentsTable)
      .where(eq(paymentsTable.id, stored!.paymentId!))
      .limit(1);
    assert.equal(payment?.status, "pending");
    assert.equal(payment?.method, "wise");

    const finance = await fetch(`${adminServer.baseUrl}/api/admin/financials`);
    assert.equal(finance.status, 200);
    const financeBody = (await finance.json()) as {
      wiseOrders?: Array<{ id: string; status: string; referenceCode: string }>;
    };
    assert.equal(
      financeBody.wiseOrders?.some((row) => row.id === order.orderId && row.status === "pending"),
      true,
    );

    const paid = await fetch(`${adminServer.baseUrl}/api/admin/wise-orders/${order.orderId}/mark-paid`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(paid.status, 200);
    const paidBody = (await paid.json()) as { grantedHours: number; alreadyPaid: boolean };
    assert.equal(paidBody.grantedHours, 10);
    assert.equal(await creditHours(student!.id), 10);

    const paidAgain = await fetch(
      `${adminServer.baseUrl}/api/admin/wise-orders/${order.orderId}/mark-paid`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    assert.equal(paidAgain.status, 200);
    assert.equal(await creditHours(student!.id), 10);
    const originals = await db
      .select()
      .from(creditLedgerTable)
      .where(eq(creditLedgerTable.clientUserId, student!.id));
    assert.equal(originals.filter((entry) => entry.entryType === "original").length, 2);
    assert.deepEqual(
      originals
        .filter((entry) => entry.entryType === "original")
        .map((entry) => Number(entry.hours))
        .sort((left, right) => left - right),
      [4, 6],
    );

    const cancelPaid = await fetch(
      `${adminServer.baseUrl}/api/admin/wise-orders/${order.orderId}/cancel`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    assert.equal(cancelPaid.status, 409);

    const single = products.find((product) => product.slug === "sat-xavier-60");
    assert.ok(single);
    const pendingCancel = await fetch(`${studentServer.baseUrl}/api/payments/wise-checkout`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId: single.id }),
    });
    assert.equal(pendingCancel.status, 201);
    const cancelOrder = (await pendingCancel.json()) as { orderId: string };
    createdOrderIds.push(cancelOrder.orderId);
    assert.equal(await creditHours(student!.id), 10);
    const canceled = await fetch(
      `${adminServer.baseUrl}/api/admin/wise-orders/${cancelOrder.orderId}/cancel`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    assert.equal(canceled.status, 200);
    assert.equal(await creditHours(student!.id), 10);
    const canceledAgain = await fetch(
      `${adminServer.baseUrl}/api/admin/wise-orders/${cancelOrder.orderId}/cancel`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    assert.equal(canceledAgain.status, 200);
  } finally {
    setTransactionalEmailTestTransport(undefined);
    await studentServer.close();
    await adminServer.close();
    if (previousStudentIds === undefined) delete process.env.ACCEPTED_STUDENT_CLERK_USER_IDS;
    else process.env.ACCEPTED_STUDENT_CLERK_USER_IDS = previousStudentIds;
    if (previousAdminIds === undefined) delete process.env.ACCEPTED_ADMIN_CLERK_USER_IDS;
    else process.env.ACCEPTED_ADMIN_CLERK_USER_IDS = previousAdminIds;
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
