/**
 * Wise SAT checkout. Creating an order stores a pending payment and never
 * grants tutoring credits. Credits are granted after a verified Wise credit
 * or an administrator marks the order paid, using the same fulfillment key
 * as Stripe purchases.
 */

import { randomBytes } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  invoicesTable,
  paymentsTable,
  satProductsTable,
  usersTable,
  wiseOrdersTable,
  type AppUser,
} from "@workspace/db";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { grantPaidPurchaseCredits } from "./payment-fulfillment.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { purchaseCreditFulfillmentKey } from "./payment-fulfillment-rules.ts";
import {
  ADMIN_INBOX_EMAIL,
  sendTransactionalEmail,
  verifiedFromAddress,
} from "./transactional-email.ts";
import {
  canBookSatTutor,
  displayedSatPriceCents,
  isLegacySharedSatSlug,
  isStandardSatTutorProduct,
  satTutorKeyForSlug,
} from "./sat-tutor-pricing.ts";
import {
  canBuySatHybridPackage,
  compactPackageAllocations,
  fulfillmentAllocationsFromMetadata,
  isSatCustomPackageSlug,
  isSatHybridPackageSlug,
  isSatPackageCheckoutSlug,
  quoteCustomSatPackage,
  quoteSatPackageAllocations,
  satHybridPackageForSlug,
  SAT_CUSTOM_PACKAGE_SLUG,
  type SatPackageAllocationInput,
} from "./sat-packages.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { selfServeSatBookingForAccount } from "./session-schedule.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { checkoutAudienceForSlug } from "./college-consulting.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { victoriaBookingRefused } from "./victoria-booking.ts";

export const WISE_ORDER_STATUSES = ["pending", "paid", "canceled"] as const;
export type WiseOrderStatus = (typeof WISE_ORDER_STATUSES)[number];

export const WISE_VERIFICATION_SOURCES = ["wise_webhook", "wise_poll", "admin_manual"] as const;
export type WiseVerificationSource = (typeof WISE_VERIFICATION_SOURCES)[number];

export const WISE_PAYEE_EMAIL = ADMIN_INBOX_EMAIL;

const REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export class WiseOrderError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function generateWiseReferenceCode(): string {
  const bytes = randomBytes(8);
  let code = "";
  for (const byte of bytes) {
    code += REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length];
  }
  return `WISE-${code}`;
}

export function wisePaymentInstructions(referenceCode: string, amountCents: number): string {
  const amount = (amountCents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
  return [
    `Pay Accepted Admissions ${amount} via Wise.`,
    `Send the payment to ${WISE_PAYEE_EMAIL} and include your order reference ${referenceCode}.`,
    "Tutoring credits will be added to your portal as soon as payment clears.",
  ].join(" ");
}

export type WiseOrderRecord = {
  id: string;
  clientUserId: string;
  clientName: string | null;
  clientEmail: string | null;
  tutorKey: string;
  productId: string;
  productName: string | null;
  productSlug: string | null;
  paymentId: string | null;
  invoiceId: string | null;
  durationHours: number;
  amountCents: number;
  currency: string;
  status: string;
  referenceCode: string;
  wiseTransactionId: string | null;
  verificationSource: string | null;
  paidAt: Date | null;
  canceledAt: Date | null;
  createdAt: Date;
};

function asHours(value: unknown): number {
  return Number(value);
}

function asCents(value: unknown): number {
  return Number(value);
}

async function uniqueReferenceCode(): Promise<string> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const referenceCode = generateWiseReferenceCode();
    const [existing] = await db
      .select({ id: wiseOrdersTable.id })
      .from(wiseOrdersTable)
      .where(eq(wiseOrdersTable.referenceCode, referenceCode))
      .limit(1);
    if (!existing) return referenceCode;
  }
  throw new WiseOrderError(500, "Could not allocate a Wise payment reference.");
}

export async function notifyAdminOfWiseOrder(order: {
  referenceCode: string;
  clientName: string;
  clientEmail: string;
  productName: string;
  durationHours: number;
  amountCents: number;
}): Promise<void> {
  try {
    await sendTransactionalEmail({
      to: ADMIN_INBOX_EMAIL,
      from: verifiedFromAddress(),
      subject: `Pending Wise order ${order.referenceCode}`,
      text: [
        `A pending Wise SAT order was created.`,
        `Reference: ${order.referenceCode}`,
        `Client: ${order.clientName} <${order.clientEmail}>`,
        `Product: ${order.productName}`,
        `Hours: ${order.durationHours}`,
        `Amount: $${(order.amountCents / 100).toFixed(2)} USD`,
        `Payee: ${WISE_PAYEE_EMAIL}`,
        "Credits have not been granted. Mark the order paid in Admin → Financials after the Wise payment lands.",
      ].join("\n"),
    });
  } catch {
    // Saving the order must succeed even if Resend is down or unconfigured.
  }
}

export async function createPendingWiseOrder(args: {
  user: AppUser;
  productId?: string;
  customAllocations?: SatPackageAllocationInput[] | null;
}): Promise<{
  order: typeof wiseOrdersTable.$inferSelect;
  instructions: string;
  productName: string;
}> {
  if (args.user.role !== "student") {
    throw new WiseOrderError(403, "SAT checkout is not available for this account.");
  }
  const [product] = args.customAllocations
    ? await db
        .select()
        .from(satProductsTable)
        .where(and(eq(satProductsTable.slug, SAT_CUSTOM_PACKAGE_SLUG), eq(satProductsTable.active, true)))
        .limit(1)
    : await db
        .select()
        .from(satProductsTable)
        .where(and(eq(satProductsTable.id, args.productId ?? ""), eq(satProductsTable.active, true)))
        .limit(1);
  if (!product) throw new WiseOrderError(404, "Product not found");
  if (victoriaBookingRefused({ slug: product.slug })) {
    throw new WiseOrderError(404, "This tutor cannot be checked out from the booking calendar.");
  }
  const audience = checkoutAudienceForSlug(args.user.id, product.slug, args.user);
  if (audience !== "sat") {
    throw new WiseOrderError(403, "Wise checkout is available for SAT hours only.");
  }
  const tutorKey = satTutorKeyForSlug(product.slug);
  if (tutorKey && !canBookSatTutor(tutorKey, args.user)) {
    throw new WiseOrderError(404, "SAT product not found");
  }
  if (isLegacySharedSatSlug(product.slug)) {
    throw new WiseOrderError(403, "Choose a tutor to buy SAT hours.");
  }
  if (!isStandardSatTutorProduct(product) && !isSatPackageCheckoutSlug(product.slug)) {
    throw new WiseOrderError(404, "SAT product not found");
  }
  if (isSatHybridPackageSlug(product.slug) && !canBuySatHybridPackage(product.slug, args.user)) {
    throw new WiseOrderError(404, "SAT product not found");
  }
  if (isSatCustomPackageSlug(product.slug) && !args.customAllocations) {
    throw new WiseOrderError(400, "Choose two tutors and session counts for a custom package.");
  }
  if (
    !selfServeSatBookingForAccount({
      role: args.user.role,
      email: args.user.email,
    })
  ) {
    throw new WiseOrderError(403, "SAT checkout is not available for this account.");
  }

  let packageQuote: ReturnType<typeof quoteSatPackageAllocations> | null = null;
  try {
    if (args.customAllocations) {
      packageQuote = quoteCustomSatPackage(args.customAllocations, args.user);
    } else if (isSatHybridPackageSlug(product.slug)) {
      const hybrid = satHybridPackageForSlug(product.slug);
      if (!hybrid) throw new Error("SAT product not found");
      packageQuote = quoteSatPackageAllocations(hybrid.allocations, args.user);
    }
  } catch (error) {
    throw new WiseOrderError(400, error instanceof Error ? error.message : "Invalid package.");
  }

  const chargeCents = packageQuote
    ? packageQuote.packagePriceCents
    : displayedSatPriceCents(product, args.user);
  const durationHours = Number(product.durationHours);
  const storedAllocations = packageQuote ? compactPackageAllocations(packageQuote.allocations) : [];
  const orderTutorKey = packageQuote
    ? packageQuote.allocations.map((item) => item.tutorKey).join("+")
    : tutorKey ?? "sat";
  const referenceCode = await uniqueReferenceCode();

  const created = await db.transaction(async (tx) => {
    const [invoice] = await tx
      .insert(invoicesTable)
      .values({
        clientUserId: args.user.id,
        status: "pending",
        provider: "wise",
        description: product.name,
        clientName: args.user.displayName,
        clientEmail: args.user.email,
        paymentInstructions: wisePaymentInstructions(referenceCode, chargeCents),
        lineItems: [
          {
            description: product.name,
            quantity: 1,
            unitPriceCents: chargeCents,
            productId: product.id,
          },
        ],
        subtotalCents: chargeCents,
        totalCents: chargeCents,
        createdBy: args.user.id,
      })
      .returning();
    const [payment] = await tx
      .insert(paymentsTable)
      .values({
        clientUserId: args.user.id,
        invoiceId: invoice!.id,
        productId: product.id,
        amountCents: chargeCents,
        tutorShareCents: 0,
        platformShareCents: chargeCents,
        status: "pending",
        method: "wise",
        auditMetadata: {
          offer: product.slug,
          owner: "accepted_admissions",
          customerEmail: args.user.email,
          creditsGrantedOnPaidWebhook: durationHours,
          catalogPriceCents: product.totalPriceCents,
          clientPriceOverride: chargeCents !== product.totalPriceCents,
          wiseReferenceCode: referenceCode,
          creditsGranted: false,
          ...(packageQuote
            ? {
                packageAllocations: storedAllocations,
                regularPriceCents: packageQuote.regularPriceCents,
                packagePriceCents: packageQuote.packagePriceCents,
              }
            : {}),
        },
      })
      .returning();
    const [order] = await tx
      .insert(wiseOrdersTable)
      .values({
        clientUserId: args.user.id,
        tutorKey: orderTutorKey,
        productId: product.id,
        paymentId: payment!.id,
        invoiceId: invoice!.id,
        durationHours,
        amountCents: chargeCents,
        currency: "USD",
        status: "pending",
        referenceCode,
        allocations: storedAllocations,
      })
      .returning();
    return order!;
  });

  await notifyAdminOfWiseOrder({
    referenceCode: created.referenceCode,
    clientName: args.user.displayName,
    clientEmail: args.user.email,
    productName: product.name,
    durationHours,
    amountCents: chargeCents,
  });

  return {
    order: created,
    instructions: wisePaymentInstructions(created.referenceCode, chargeCents),
    productName: product.name,
  };
}

export async function listWiseOrders(limit = 100): Promise<WiseOrderRecord[]> {
  const rows = await db
    .select({
      id: wiseOrdersTable.id,
      clientUserId: wiseOrdersTable.clientUserId,
      clientName: usersTable.displayName,
      clientEmail: usersTable.email,
      tutorKey: wiseOrdersTable.tutorKey,
      productId: wiseOrdersTable.productId,
      productName: satProductsTable.name,
      productSlug: satProductsTable.slug,
      paymentId: wiseOrdersTable.paymentId,
      invoiceId: wiseOrdersTable.invoiceId,
      durationHours: wiseOrdersTable.durationHours,
      amountCents: wiseOrdersTable.amountCents,
      currency: wiseOrdersTable.currency,
      status: wiseOrdersTable.status,
      referenceCode: wiseOrdersTable.referenceCode,
      wiseTransactionId: wiseOrdersTable.wiseTransactionId,
      verificationSource: wiseOrdersTable.verificationSource,
      paidAt: wiseOrdersTable.paidAt,
      canceledAt: wiseOrdersTable.canceledAt,
      createdAt: wiseOrdersTable.createdAt,
    })
    .from(wiseOrdersTable)
    .leftJoin(usersTable, eq(usersTable.id, wiseOrdersTable.clientUserId))
    .leftJoin(satProductsTable, eq(satProductsTable.id, wiseOrdersTable.productId))
    .orderBy(desc(wiseOrdersTable.createdAt))
    .limit(Math.max(1, Math.min(limit, 200)));
  return rows.map((row) => ({
    ...row,
    durationHours: asHours(row.durationHours),
    amountCents: asCents(row.amountCents),
  }));
}

async function getWiseOrderById(orderId: string): Promise<WiseOrderRecord> {
  const [row] = await db
    .select({
      id: wiseOrdersTable.id,
      clientUserId: wiseOrdersTable.clientUserId,
      clientName: usersTable.displayName,
      clientEmail: usersTable.email,
      tutorKey: wiseOrdersTable.tutorKey,
      productId: wiseOrdersTable.productId,
      productName: satProductsTable.name,
      productSlug: satProductsTable.slug,
      paymentId: wiseOrdersTable.paymentId,
      invoiceId: wiseOrdersTable.invoiceId,
      durationHours: wiseOrdersTable.durationHours,
      amountCents: wiseOrdersTable.amountCents,
      currency: wiseOrdersTable.currency,
      status: wiseOrdersTable.status,
      referenceCode: wiseOrdersTable.referenceCode,
      wiseTransactionId: wiseOrdersTable.wiseTransactionId,
      verificationSource: wiseOrdersTable.verificationSource,
      paidAt: wiseOrdersTable.paidAt,
      canceledAt: wiseOrdersTable.canceledAt,
      createdAt: wiseOrdersTable.createdAt,
    })
    .from(wiseOrdersTable)
    .leftJoin(usersTable, eq(usersTable.id, wiseOrdersTable.clientUserId))
    .leftJoin(satProductsTable, eq(satProductsTable.id, wiseOrdersTable.productId))
    .where(eq(wiseOrdersTable.id, orderId))
    .limit(1);
  if (!row) throw new WiseOrderError(404, "Wise order not found");
  return {
    ...row,
    durationHours: asHours(row.durationHours),
    amountCents: asCents(row.amountCents),
  };
}

export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const current = error as { code?: unknown; cause?: { code?: unknown } };
  return current.code === "23505" || current.cause?.code === "23505";
}

export function wiseOrderErrorFromFailure(error: unknown): WiseOrderError | null {
  if (error instanceof WiseOrderError) return error;
  if (isUniqueViolation(error)) {
    return new WiseOrderError(409, "This Wise transfer already fulfilled another order.");
  }
  return null;
}

export async function markWiseOrderPaidAndGrantCredits(args: {
  orderId: string;
  actorUserId?: string | null;
  verificationSource?: WiseVerificationSource;
  wiseTransactionId?: string | null;
}): Promise<{ order: WiseOrderRecord; grantedHours: number; alreadyPaid: boolean }> {
  const verificationSource = args.verificationSource ?? "admin_manual";
  const wiseTransactionId = args.wiseTransactionId?.trim() || null;
  if (verificationSource !== "admin_manual" && !wiseTransactionId) {
    throw new WiseOrderError(409, "Automatic Wise verification requires a Wise transaction id.");
  }

  let result: { grantedHours: number; alreadyPaid: boolean };
  try {
    result = await db.transaction(async (tx) => {
      await tx.execute(sql`select id from wise_orders where id = ${args.orderId} for update`);
      const [order] = await tx
        .select()
        .from(wiseOrdersTable)
        .where(eq(wiseOrdersTable.id, args.orderId))
        .limit(1);
      if (!order) throw new WiseOrderError(404, "Wise order not found");
      if (order.status === "canceled") {
        throw new WiseOrderError(409, "This Wise order was canceled.");
      }
      if (wiseTransactionId) {
        const [claimed] = await tx
          .select({ id: wiseOrdersTable.id })
          .from(wiseOrdersTable)
          .where(eq(wiseOrdersTable.wiseTransactionId, wiseTransactionId))
          .limit(1);
        if (claimed && claimed.id !== order.id) {
          throw new WiseOrderError(409, "This Wise transfer already fulfilled another order.");
        }
      }
      const [product] = await tx
        .select()
        .from(satProductsTable)
        .where(eq(satProductsTable.id, order.productId))
        .limit(1);
      if (!product) {
        throw new WiseOrderError(409, "SAT product is missing; credits were not granted.");
      }
      if (!order.paymentId) {
        throw new WiseOrderError(409, "Wise order is missing its payment record.");
      }
      const [payment] = await tx
        .select()
        .from(paymentsTable)
        .where(eq(paymentsTable.id, order.paymentId))
        .limit(1);
      if (!payment) {
        throw new WiseOrderError(409, "Wise payment record is missing; credits were not granted.");
      }

      const catalog = await tx
        .select({ id: satProductsTable.id, slug: satProductsTable.slug })
        .from(satProductsTable);
      const grant = await grantPaidPurchaseCredits(tx, {
        payment: {
          id: payment.id,
          clientUserId: payment.clientUserId,
          productId: payment.productId,
          auditMetadata: payment.auditMetadata,
        },
        product,
        note: `${product.name} Wise payment ${order.referenceCode}`,
        createdBy: args.actorUserId ?? undefined,
        allocations: fulfillmentAllocationsFromMetadata(
          payment.auditMetadata ?? { packageAllocations: order.allocations },
          catalog,
        ),
      });

      const now = new Date();
      if (order.status !== "paid") {
        await tx
          .update(paymentsTable)
          .set({
            status: "paid",
            paidAt: now,
            verifiedAt: now,
            updatedAt: now,
            auditMetadata: {
              ...(payment.auditMetadata ?? {}),
              creditsGranted: true,
              wiseMarkedPaidBy: args.actorUserId ?? null,
              wiseVerificationSource: verificationSource,
              wiseTransactionId,
            },
          })
          .where(eq(paymentsTable.id, payment.id));
        if (order.invoiceId) {
          await tx
            .update(invoicesTable)
            .set({ status: "paid", paidAt: now, updatedAt: now })
            .where(eq(invoicesTable.id, order.invoiceId));
        }
        const updated = await tx
          .update(wiseOrdersTable)
          .set({
            status: "paid",
            paidAt: now,
            paidBy: args.actorUserId ?? null,
            wiseTransactionId: wiseTransactionId ?? order.wiseTransactionId,
            verificationSource,
            updatedAt: now,
          })
          .where(and(eq(wiseOrdersTable.id, order.id), eq(wiseOrdersTable.status, "pending")))
          .returning({ id: wiseOrdersTable.id });
        if (updated.length === 0) {
          throw new WiseOrderError(409, "This Wise order is no longer pending.");
        }
      }

      return {
        grantedHours: grant.hours,
        alreadyPaid: order.status === "paid" && !grant.inserted,
      };
    });
  } catch (error) {
    const mapped = wiseOrderErrorFromFailure(error);
    if (mapped) throw mapped;
    throw error;
  }

  const listed = await getWiseOrderById(args.orderId);
  return { order: listed, grantedHours: result.grantedHours, alreadyPaid: result.alreadyPaid };
}

export async function getWiseOrderForClient(args: {
  orderId: string;
  clientUserId: string;
}): Promise<WiseOrderRecord> {
  const order = await getWiseOrderById(args.orderId);
  if (order.clientUserId !== args.clientUserId) {
    throw new WiseOrderError(404, "Wise order not found");
  }
  return order;
}

export async function listPendingWiseOrders(): Promise<
  Array<{
    id: string;
    amountCents: number;
    currency: string;
    referenceCode: string;
    status: string;
  }>
> {
  const rows = await db
    .select({
      id: wiseOrdersTable.id,
      amountCents: wiseOrdersTable.amountCents,
      currency: wiseOrdersTable.currency,
      referenceCode: wiseOrdersTable.referenceCode,
      status: wiseOrdersTable.status,
    })
    .from(wiseOrdersTable)
    .where(eq(wiseOrdersTable.status, "pending"));
  return rows.map((row) => ({
    ...row,
    amountCents: asCents(row.amountCents),
  }));
}

export async function findWiseOrderIdByTransactionId(
  wiseTransactionId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: wiseOrdersTable.id })
    .from(wiseOrdersTable)
    .where(eq(wiseOrdersTable.wiseTransactionId, wiseTransactionId))
    .limit(1);
  return row?.id ?? null;
}

export async function cancelWiseOrder(args: {
  orderId: string;
  actorUserId: string;
}): Promise<WiseOrderRecord> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select id from wise_orders where id = ${args.orderId} for update`);
    const [order] = await tx
      .select()
      .from(wiseOrdersTable)
      .where(eq(wiseOrdersTable.id, args.orderId))
      .limit(1);
    if (!order) throw new WiseOrderError(404, "Wise order not found");
    if (order.status === "paid") {
      throw new WiseOrderError(409, "A paid Wise order cannot be canceled.");
    }
    if (order.status === "canceled") return;
    const now = new Date();
    await tx
      .update(wiseOrdersTable)
      .set({
        status: "canceled",
        canceledAt: now,
        canceledBy: args.actorUserId,
        updatedAt: now,
      })
      .where(eq(wiseOrdersTable.id, order.id));
    if (order.paymentId) {
      await tx
        .update(paymentsTable)
        .set({ status: "canceled", updatedAt: now })
        .where(and(eq(paymentsTable.id, order.paymentId), eq(paymentsTable.status, "pending")));
    }
    if (order.invoiceId) {
      await tx
        .update(invoicesTable)
        .set({ status: "canceled", updatedAt: now })
        .where(and(eq(invoicesTable.id, order.invoiceId), eq(invoicesTable.status, "pending")));
    }
  });
  return getWiseOrderById(args.orderId);
}

export function wiseFulfillmentKey(paymentId: string): string {
  return purchaseCreditFulfillmentKey(paymentId);
}
