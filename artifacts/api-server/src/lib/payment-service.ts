import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import {
  auditLogsTable,
  creditLedgerTable,
  db,
  invoicesTable,
  paymentsTable,
  satProductsTable,
  stripeTransfersTable,
  stripeWebhookEventsTable,
  tutorProfilesTable,
  usersTable,
  type AppUser,
} from "@workspace/db";
// @ts-expect-error Native Node test execution requires the source extension.
import { formData, stripeRequest, type StripeRequestError } from "./stripe-client.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { checkoutPaymentIntentReceiptFields } from "./checkout-receipt-fields.ts";
// @ts-expect-error Native Node test execution requires the source extension.
import { tutorShareForRefund } from "./payment-allocation.ts";
// @ts-expect-error Native Node test execution requires the source extension.
import { grantPaidPurchaseCredits } from "./payment-fulfillment.ts";
// @ts-expect-error Native Node test execution requires the source extension.
import { fulfillEssayPaymentInTx } from "./essay-request-store.ts";
// @ts-expect-error Native Node test execution requires the source extension.
import { essayRefundHours, isNikaEssaySlug } from "./essay-editing.ts";
// @ts-expect-error Native Node test execution requires the source extension.
import { paymentRequiresCatalogProduct, isStripePaidSuccessEvent, stripeCheckoutObjectIsPaid } from "./payment-fulfillment-rules.ts";
// @ts-expect-error Native Node test execution requires the source extension.
import { stripeCatalogProductIdempotencyKey } from "./college-consulting.ts";
// @ts-expect-error Native Node test execution requires the source extension.
import { bookHeldCheckoutIfActive, releaseSlotHoldForPayment } from "./booking-slot-hold.ts";

type StripeRecord = Record<string, unknown>;

function recordString(record: StripeRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" && value ? value : undefined;
}

function nestedRecord(record: StripeRecord, key: string): StripeRecord {
  const value = record[key];
  return value && typeof value === "object" ? (value as StripeRecord) : {};
}

function recordNumber(record: StripeRecord, key: string): number | undefined {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function metadata(record: StripeRecord): StripeRecord {
  return nestedRecord(record, "metadata");
}

function metadataString(record: StripeRecord, key: string): string | undefined {
  return recordString(metadata(record), key);
}

function positiveMoney(value: number): number {
  return Math.max(0, Math.round(value));
}

async function findTutorTransfer(paymentId: string): Promise<string | undefined> {
  let startingAfter: string | undefined;
  do {
    const query = new URLSearchParams({
      transfer_group: paymentId,
      limit: "100",
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    const existingTransfers = await stripeRequest<StripeRecord>(`/v1/transfers?${query}`);
    const transfers = Array.isArray(existingTransfers.data) ? existingTransfers.data : [];
    const existingTransfer = transfers.find(
        (candidate) =>
          candidate &&
          typeof candidate === "object" &&
          metadataString(candidate as StripeRecord, "payment_id") === paymentId,
      );
    if (existingTransfer && typeof existingTransfer === "object") {
      return recordString(existingTransfer as StripeRecord, "id");
    }
    const last = transfers.at(-1);
    startingAfter =
      existingTransfers.has_more === true && last && typeof last === "object"
        ? recordString(last as StripeRecord, "id")
        : undefined;
  } while (startingAfter);
  return undefined;
}

async function providerTransferSettlement(transferId: string): Promise<{
  transferredAmountCents: number;
  reversedAmountCents: number;
}> {
  const transfer = await stripeRequest<StripeRecord>(`/v1/transfers/${transferId}`);
  const transferredAmountCents = positiveMoney(recordNumber(transfer, "amount") ?? 0);
  let reversedAmountCents = 0;
  let startingAfter: string | undefined;
  do {
    const query = startingAfter
      ? `?limit=100&starting_after=${encodeURIComponent(startingAfter)}`
      : "?limit=100";
    const page = await stripeRequest<StripeRecord>(
      `/v1/transfers/${transferId}/reversals${query}`,
    );
    const reversals = Array.isArray(page.data) ? page.data : [];
    for (const reversal of reversals) {
      if (reversal && typeof reversal === "object") {
        reversedAmountCents += positiveMoney(
          recordNumber(reversal as StripeRecord, "amount") ?? 0,
        );
      }
    }
    const last = reversals.at(-1);
    startingAfter =
      page.has_more === true && last && typeof last === "object"
        ? recordString(last as StripeRecord, "id")
        : undefined;
  } while (startingAfter);
  return { transferredAmountCents, reversedAmountCents };
}

async function createTutorTransfer(args: {
  paymentId: string;
  destinationAccountId: string;
  sourceChargeId: string;
  amountCents: number;
}): Promise<string> {
  const existingTransferId = await findTutorTransfer(args.paymentId);
  if (existingTransferId) return existingTransferId;

  const transfer = await stripeRequest<StripeRecord>("/v1/transfers", {
    method: "POST",
    idempotencyKey: `accepted-admissions-tutor-transfer-${args.paymentId}-${args.amountCents}`,
    body: formData({
      amount: args.amountCents,
      currency: "usd",
      destination: args.destinationAccountId,
      source_transaction: args.sourceChargeId,
      transfer_group: args.paymentId,
      "metadata[payment_id]": args.paymentId,
    }),
  });
  const transferId = recordString(transfer, "id");
  if (!transferId) throw new Error("Stripe did not return a tutor transfer id");
  return transferId;
}

async function reverseTutorTransfer(args: {
  paymentId: string;
  transferId: string;
  amountCents: number;
  cumulativeReversedAmountCents: number;
}): Promise<string> {
  const existingReversals = await stripeRequest<StripeRecord>(
    `/v1/transfers/${args.transferId}/reversals?limit=100`,
  );
  const target = String(args.cumulativeReversedAmountCents);
  const existingReversal = Array.isArray(existingReversals.data)
    ? existingReversals.data.find(
        (candidate) =>
          candidate &&
          typeof candidate === "object" &&
          metadataString(candidate as StripeRecord, "payment_id") === args.paymentId &&
          metadataString(candidate as StripeRecord, "cumulative_reversed_amount_cents") === target,
      )
    : undefined;
  const existingReversalId =
    existingReversal && typeof existingReversal === "object"
      ? recordString(existingReversal as StripeRecord, "id")
      : undefined;
  if (existingReversalId) return existingReversalId;

  const reversal = await stripeRequest<StripeRecord>(
    `/v1/transfers/${args.transferId}/reversals`,
    {
      method: "POST",
      idempotencyKey: `accepted-admissions-tutor-transfer-reversal-${args.paymentId}-${args.cumulativeReversedAmountCents}`,
      body: formData({
        amount: args.amountCents,
        "metadata[payment_id]": args.paymentId,
        "metadata[cumulative_reversed_amount_cents]": target,
      }),
    },
  );
  const reversalId = recordString(reversal, "id");
  if (!reversalId) throw new Error("Stripe did not return a tutor transfer reversal id");
  return reversalId;
}

async function settleTutorTransfer(
  tx: any,
  payment: typeof paymentsTable.$inferSelect,
  options: { persistReversalFailure?: boolean } = {},
): Promise<void> {
  if (!payment.tutorProfileId || payment.tutorShareCents <= 0) return;
  const [existing] = await tx
    .select()
    .from(stripeTransfersTable)
    .where(eq(stripeTransfersTable.paymentId, payment.id))
    .limit(1);
  const desiredReversal = tutorShareForRefund(
    payment.tutorShareCents,
    payment.amountCents,
    payment.refundedAmountCents,
  );
  let transferId = existing?.providerTransferId;
  if (!transferId) {
    transferId = await findTutorTransfer(payment.id);
    if (transferId) {
      if (existing) {
        await tx
          .update(stripeTransfersTable)
          .set({ providerTransferId: transferId, status: "paid", failureReason: null, updatedAt: new Date() })
          .where(eq(stripeTransfersTable.paymentId, payment.id));
      } else {
        await tx.insert(stripeTransfersTable).values({
          paymentId: payment.id,
          tutorProfileId: payment.tutorProfileId,
          amountCents: payment.tutorShareCents,
          status: "paid",
          providerTransferId: transferId,
        });
      }
    }
  }
  if (!transferId && desiredReversal >= payment.tutorShareCents) {
    const values = {
      reversedAmountCents: payment.tutorShareCents,
      status: "reversed",
      failureReason: null,
      updatedAt: new Date(),
    };
    if (existing) {
      await tx
        .update(stripeTransfersTable)
        .set(values)
        .where(eq(stripeTransfersTable.paymentId, payment.id));
    } else {
      await tx.insert(stripeTransfersTable).values({
        paymentId: payment.id,
        tutorProfileId: payment.tutorProfileId,
        amountCents: payment.tutorShareCents,
        ...values,
      });
    }
    return;
  }
  if (!transferId) {
    if (!payment.providerChargeId) {
      throw new Error("Stripe payment is missing the source charge required for tutor transfer");
    }
    const [profile] = await tx
      .select()
      .from(tutorProfilesTable)
      .where(eq(tutorProfilesTable.id, payment.tutorProfileId))
      .limit(1);
    if (
      !profile?.stripeConnectAccountId ||
      profile.stripeConnectStatus !== "ready" ||
      !profile.stripeConnectPayoutsEnabled
    ) {
      throw new Error("Xavier Morales' Stripe Connect account is not ready to receive transfers");
    }
    transferId = await createTutorTransfer({
      paymentId: payment.id,
      destinationAccountId: profile.stripeConnectAccountId,
      sourceChargeId: payment.providerChargeId,
      amountCents: payment.tutorShareCents - desiredReversal,
    });
    const initialStatus = desiredReversal > 0 ? "partially_reversed" : "paid";
    if (existing) {
      await tx
        .update(stripeTransfersTable)
        .set({
          status: initialStatus,
          providerTransferId: transferId,
          reversedAmountCents: desiredReversal,
          failureReason: null,
          updatedAt: new Date(),
        })
        .where(eq(stripeTransfersTable.paymentId, payment.id));
    } else {
      await tx.insert(stripeTransfersTable).values({
        paymentId: payment.id,
        tutorProfileId: profile.id,
        amountCents: payment.tutorShareCents,
        status: initialStatus,
        providerTransferId: transferId,
        reversedAmountCents: desiredReversal,
      });
    }
  }
  const providerSettlement = await providerTransferSettlement(transferId);
  const providerConfirmedReversal =
    Math.max(0, payment.tutorShareCents - providerSettlement.transferredAmountCents) +
    providerSettlement.reversedAmountCents;
  const alreadyReversed = Math.min(
    payment.tutorShareCents,
    Math.max(existing?.reversedAmountCents ?? 0, providerConfirmedReversal),
  );
  await tx
    .update(stripeTransfersTable)
    .set({
      reversedAmountCents: alreadyReversed,
      status:
        alreadyReversed >= payment.tutorShareCents
          ? "reversed"
          : alreadyReversed > 0
            ? "partially_reversed"
            : "paid",
      failureReason: null,
      updatedAt: new Date(),
    })
    .where(eq(stripeTransfersTable.paymentId, payment.id));
  const reversalDelta = desiredReversal - alreadyReversed;
  if (reversalDelta > 0) {
    try {
      await reverseTutorTransfer({
        paymentId: payment.id,
        transferId,
        amountCents: reversalDelta,
        cumulativeReversedAmountCents: desiredReversal,
      });
    } catch (error) {
      if (!options.persistReversalFailure) throw error;
      await tx
        .update(stripeTransfersTable)
        .set({
          status: "reversal_failed",
          failureReason: stripeErrorMessage(error),
          updatedAt: new Date(),
        })
        .where(eq(stripeTransfersTable.paymentId, payment.id));
      return;
    }
    await tx
      .update(stripeTransfersTable)
      .set({
        reversedAmountCents: desiredReversal,
        status: desiredReversal >= payment.tutorShareCents ? "reversed" : "partially_reversed",
        failureReason: null,
        updatedAt: new Date(),
      })
      .where(eq(stripeTransfersTable.paymentId, payment.id));
  }
}

export async function reconcileTutorTransfer(paymentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select id from payments where id = ${paymentId} for update`);
    const [payment] = await tx
      .select()
      .from(paymentsTable)
      .where(eq(paymentsTable.id, paymentId))
      .limit(1);
    if (!payment) throw new Error("Payment not found");
    await settleTutorTransfer(tx, payment);
  });
}

async function persistTutorTransferFailure(
  tx: any,
  payment: typeof paymentsTable.$inferSelect,
  error: unknown,
): Promise<void> {
  if (!payment.tutorProfileId || payment.tutorShareCents <= 0) return;
  const [existing] = await tx
    .select()
    .from(stripeTransfersTable)
    .where(eq(stripeTransfersTable.paymentId, payment.id))
    .limit(1);
  const status = existing?.providerTransferId ? "reversal_failed" : "transfer_failed";
  if (existing) {
    await tx
      .update(stripeTransfersTable)
      .set({
        status,
        failureReason: stripeErrorMessage(error),
        updatedAt: new Date(),
      })
      .where(eq(stripeTransfersTable.paymentId, payment.id));
    return;
  }
  await tx.insert(stripeTransfersTable).values({
    paymentId: payment.id,
    tutorProfileId: payment.tutorProfileId,
    amountCents: payment.tutorShareCents,
    status,
    failureReason: stripeErrorMessage(error),
  });
}

export async function ensureStripeCustomer(user: AppUser): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripeRequest<StripeRecord>("/v1/customers", {
    method: "POST",
    idempotencyKey: `accepted-admissions-customer-${user.id}`,
    body: formData({
      email: user.email,
      name: user.displayName,
      "metadata[app_user_id]": user.id,
    }),
  });
  const customerId = recordString(customer, "id");
  if (!customerId) throw new Error("Stripe did not return a customer id");
  await db
    .update(usersTable)
    .set({ stripeCustomerId: customerId, updatedAt: new Date() })
    .where(eq(usersTable.id, user.id));
  return customerId;
}

/** Creates the Stripe Product when needed and stores only stripe_product_id. */
export async function ensureStripeCatalogProduct(
  product: typeof satProductsTable.$inferSelect,
): Promise<string> {
  if (product.stripeProductId) return product.stripeProductId;
  const stripeProduct = await stripeRequest<StripeRecord>("/v1/products", {
    method: "POST",
    idempotencyKey: stripeCatalogProductIdempotencyKey(product),
    body: formData({
      name: product.name,
      description: product.description,
      "metadata[app_product_id]": product.id,
      "metadata[slug]": product.slug,
    }),
  });
  const stripeProductId = recordString(stripeProduct, "id");
  if (!stripeProductId) throw new Error("Stripe did not return a product id");
  await db
    .update(satProductsTable)
    .set({ stripeProductId, updatedAt: new Date() })
    .where(eq(satProductsTable.id, product.id));
  product.stripeProductId = stripeProductId;
  return stripeProductId;
}

export async function ensureStripePrice(product: typeof satProductsTable.$inferSelect): Promise<string> {
  if (product.stripePriceId) return product.stripePriceId;
  const stripeProductId = await ensureStripeCatalogProduct(product);
  const stripePrice = await stripeRequest<StripeRecord>("/v1/prices", {
    method: "POST",
    idempotencyKey: `accepted-admissions-price-${product.id}-${product.totalPriceCents}`,
    body: formData({
      product: stripeProductId,
      unit_amount: product.totalPriceCents,
      currency: "usd",
      "metadata[app_product_id]": product.id,
    }),
  });
  const stripePriceId = recordString(stripePrice, "id");
  if (!stripePriceId) throw new Error("Stripe did not return a price id");
  await db
    .update(satProductsTable)
    .set({ stripeProductId, stripePriceId, updatedAt: new Date() })
    .where(eq(satProductsTable.id, product.id));
  product.stripePriceId = stripePriceId;
  return stripePriceId;
}

/**
 * Catalog checkouts reuse the stored Stripe Price. A per-client override sends
 * price_data and does not replace that Price.
 */
export function checkoutLineItemFields(args: {
  catalogPriceCents: number;
  unitAmountCents?: number;
  priceId?: string;
  stripeProductId?: string;
}): Record<string, string | number> {
  const chargeCents = args.unitAmountCents ?? args.catalogPriceCents;
  if (chargeCents !== args.catalogPriceCents) {
    return {
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": chargeCents,
      "line_items[0][price_data][product]": args.stripeProductId ?? "",
      "line_items[0][quantity]": 1,
    };
  }
  return {
    "line_items[0][price]": args.priceId ?? "",
    "line_items[0][quantity]": 1,
  };
}

/** Invoice items take top-level price_data. Nested pricing[price_data] is rejected. */
export function hostedInvoiceItemFields(args: {
  catalogPriceCents: number;
  unitAmountCents?: number;
  priceId?: string;
  stripeProductId?: string;
}): Record<string, string | number> {
  const chargeCents = args.unitAmountCents ?? args.catalogPriceCents;
  if (chargeCents !== args.catalogPriceCents) {
    return {
      "price_data[currency]": "usd",
      "price_data[product]": args.stripeProductId ?? "",
      "price_data[unit_amount]": chargeCents,
    };
  }
  return { "pricing[price]": args.priceId ?? "" };
}

export function checkoutLineItemsWithCardFee(args: {
  productName: string;
  tuitionCents: number;
  feeCents: number;
  stripeProductId: string;
}): Record<string, string | number> {
  return {
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": args.tuitionCents,
    "line_items[0][price_data][product]": args.stripeProductId,
    "line_items[0][quantity]": 1,
    "line_items[1][price_data][currency]": "usd",
    "line_items[1][price_data][unit_amount]": args.feeCents,
    "line_items[1][price_data][product_data][name]": "Card processing fee",
    "line_items[1][price_data][product_data][description]":
      "Stripe card processing fee (2.9% + $0.30) — $0 with Wise",
    "line_items[1][quantity]": 1,
  };
}

export async function createCheckoutSession(args: {
  user: AppUser;
  product: typeof satProductsTable.$inferSelect;
  invoiceId: string;
  paymentId: string;
  successUrl: string;
  cancelUrl: string;
  /** Tuition amount before any Stripe card fee. */
  unitAmountCents?: number;
  /** Separate Stripe card-processing fee line. Credits stay on the tuition hours. */
  stripeFeeCents?: number;
  /** Unix seconds. Direct-checkout holds use the same instant. */
  expiresAtUnix?: number;
  extraMetadata?: Record<string, string>;
}): Promise<{ id: string; url: string; paymentIntentId?: string; expiresAt?: number }> {
  if (process.env.STRIPE_CHECKOUT_TEST_DOUBLE === "1") {
    return {
      id: `cs_test_${args.paymentId}`,
      url: `https://checkout.stripe.test/${args.paymentId}`,
      paymentIntentId: `pi_test_${args.paymentId}`,
      expiresAt: args.expiresAtUnix,
    };
  }
  const catalogCents = args.product.totalPriceCents;
  const tuitionCents = args.unitAmountCents ?? catalogCents;
  const feeCents = Math.max(0, Math.round(args.stripeFeeCents ?? 0));
  const customerId = await ensureStripeCustomer(args.user);
  const lineItems =
    feeCents > 0
      ? checkoutLineItemsWithCardFee({
          productName: args.product.name,
          tuitionCents,
          feeCents,
          stripeProductId: await ensureStripeCatalogProduct(args.product),
        })
      : tuitionCents === catalogCents
        ? checkoutLineItemFields({
            catalogPriceCents: catalogCents,
            priceId: await ensureStripePrice(args.product),
          })
        : checkoutLineItemFields({
            catalogPriceCents: catalogCents,
            unitAmountCents: tuitionCents,
            stripeProductId: await ensureStripeCatalogProduct(args.product),
          });
  const session = await stripeRequest<StripeRecord>("/v1/checkout/sessions", {
    method: "POST",
    idempotencyKey: `accepted-admissions-checkout-${args.paymentId}`,
    body: formData({
      mode: "payment",
      customer: customerId,
      success_url: args.successUrl,
      cancel_url: args.cancelUrl,
      ...(args.expiresAtUnix ? { expires_at: args.expiresAtUnix } : {}),
      ...lineItems,
      "metadata[payment_id]": args.paymentId,
      "metadata[invoice_id]": args.invoiceId,
      "metadata[product_id]": args.product.id,
      "metadata[client_user_id]": args.user.id,
      ...Object.fromEntries(
        Object.entries(args.extraMetadata ?? {}).map(([key, value]) => [`metadata[${key}]`, value]),
      ),
      client_reference_id: args.paymentId,
      ...checkoutPaymentIntentReceiptFields({
        paymentId: args.paymentId,
        invoiceId: args.invoiceId,
        productId: args.product.id,
        clientUserId: args.user.id,
        receiptEmail: args.user.email,
      }),
    }),
  });
  const id = recordString(session, "id");
  const url = recordString(session, "url");
  if (!id || !url) throw new Error("Stripe did not return a hosted Checkout URL");
  return {
    id,
    url,
    paymentIntentId: recordString(session, "payment_intent"),
    expiresAt: recordNumber(session, "expires_at"),
  };
}

export async function createHostedInvoice(args: {
  user: AppUser;
  product: typeof satProductsTable.$inferSelect;
  invoiceId: string;
  paymentId: string;
  daysUntilDue: number;
  unitAmountCents?: number;
}): Promise<{ id: string; hostedInvoiceUrl?: string; dueAt?: Date }> {
  const catalogCents = args.product.totalPriceCents;
  const chargeCents = args.unitAmountCents ?? catalogCents;
  const customerId = await ensureStripeCustomer(args.user);
  const priceOverride = chargeCents !== catalogCents;
  const priceId = priceOverride ? undefined : await ensureStripePrice(args.product);
  const stripeProductId = priceOverride ? await ensureStripeCatalogProduct(args.product) : undefined;
  const invoice = await stripeRequest<StripeRecord>("/v1/invoices", {
    method: "POST",
    idempotencyKey: `accepted-admissions-invoice-${args.invoiceId}`,
    body: formData({
      customer: customerId,
      collection_method: "send_invoice",
      days_until_due: args.daysUntilDue,
      auto_advance: false,
      pending_invoice_items_behavior: "exclude",
      "metadata[payment_id]": args.paymentId,
      "metadata[invoice_id]": args.invoiceId,
      "metadata[product_id]": args.product.id,
      "metadata[client_user_id]": args.user.id,
    }),
  });
  const id = recordString(invoice, "id");
  if (!id) throw new Error("Stripe did not return an invoice id");
  let invoiceItemId: string | undefined;
  try {
    const invoiceItem = await stripeRequest<StripeRecord>("/v1/invoiceitems", {
      method: "POST",
      idempotencyKey: `accepted-admissions-invoice-item-${args.paymentId}`,
      body: formData({
        customer: customerId,
        invoice: id,
        ...hostedInvoiceItemFields({
          catalogPriceCents: catalogCents,
          unitAmountCents: chargeCents,
          priceId,
          stripeProductId,
        }),
        "metadata[payment_id]": args.paymentId,
        "metadata[invoice_id]": args.invoiceId,
      }),
    });
    invoiceItemId = recordString(invoiceItem, "id");
    if (!invoiceItemId) throw new Error("Stripe did not return an invoice item id");
    const finalized = await stripeRequest<StripeRecord>(`/v1/invoices/${id}/finalize`, {
      method: "POST",
      idempotencyKey: `accepted-admissions-invoice-finalize-${args.invoiceId}`,
    });
    const dueAtUnix = recordNumber(finalized, "due_date");
    return {
      id,
      hostedInvoiceUrl: recordString(finalized, "hosted_invoice_url"),
      dueAt: dueAtUnix ? new Date(dueAtUnix * 1000) : undefined,
    };
  } catch (error) {
    if (invoiceItemId) {
      await stripeRequest<StripeRecord>(`/v1/invoiceitems/${invoiceItemId}`, {
        method: "DELETE",
      }).catch(() => undefined);
    }
    await stripeRequest<StripeRecord>(`/v1/invoices/${id}`, {
      method: "DELETE",
    }).catch(async () => {
      await stripeRequest<StripeRecord>(`/v1/invoices/${id}/void`, {
        method: "POST",
      }).catch(() => undefined);
    });
    throw error;
  }
}

export async function voidHostedInvoice(providerInvoiceId: string, invoiceId: string): Promise<void> {
  await stripeRequest<StripeRecord>(`/v1/invoices/${providerInvoiceId}/void`, {
    method: "POST",
    idempotencyKey: `accepted-admissions-invoice-void-${invoiceId}`,
  });
}

function findObjectId(object: StripeRecord, key: string): string | undefined {
  const direct = recordString(object, key);
  if (direct) return direct;
  const nested = object[key];
  return nested && typeof nested === "object"
    ? recordString(nested as StripeRecord, "id")
    : undefined;
}

async function paymentForStripeObject(
  object: StripeRecord,
  eventType: string,
) {
  const objectId = recordString(object, "id");
  const paymentId =
    metadataString(object, "payment_id") ?? recordString(object, "client_reference_id");
  const paymentIntentId =
    eventType.startsWith("payment_intent.")
      ? objectId
      : recordString(object, "payment_intent") ??
        findObjectId(object, "payment_intent");
  const providerInvoiceId = recordString(object, "invoice");
  if (paymentId) {
    const [row] = await db
      .select({ payment: paymentsTable, product: satProductsTable })
      .from(paymentsTable)
      .leftJoin(satProductsTable, eq(satProductsTable.id, paymentsTable.productId))
      .where(eq(paymentsTable.id, paymentId))
      .limit(1);
    return row;
  }
  const [row] = await db
    .select({ payment: paymentsTable, product: satProductsTable })
    .from(paymentsTable)
    .leftJoin(satProductsTable, eq(satProductsTable.id, paymentsTable.productId))
    .leftJoin(invoicesTable, eq(invoicesTable.id, paymentsTable.invoiceId))
    .where(
      or(
        paymentIntentId
          ? eq(paymentsTable.providerPaymentIntentId, paymentIntentId)
          : sql`false`,
        objectId && eventType.startsWith("checkout.")
          ? eq(paymentsTable.providerCheckoutSessionId, objectId)
          : sql`false`,
        providerInvoiceId
          ? eq(invoicesTable.providerInvoiceId, providerInvoiceId)
          : sql`false`,
      ),
    )
    .limit(1);
  return row;
}

async function fulfillPaidPaymentInTx(
  tx: any,
  args: {
    payment: typeof paymentsTable.$inferSelect;
    product: typeof satProductsTable.$inferSelect | null | undefined;
    object: StripeRecord;
    eventType: string;
    eventId?: string | null;
  },
): Promise<{ inserted: boolean; hours: number }> {
  const { payment, object, eventType } = args;
  const now = new Date();
  const objectId = recordString(object, "id");
  const paymentIntentId =
    eventType.startsWith("payment_intent.")
      ? objectId
      : recordString(object, "payment_intent") ?? findObjectId(object, "payment_intent");
  const receiptUrl = recordString(object, "receipt_url");
  let chargeId =
    eventType.startsWith("charge.") ? objectId : findObjectId(object, "latest_charge");
  if (!chargeId && paymentIntentId) {
    const intent = await stripeRequest<StripeRecord>(`/v1/payment_intents/${paymentIntentId}`);
    chargeId = findObjectId(intent, "latest_charge");
  }
  const amount =
    recordNumber(object, "amount_total") ??
    recordNumber(object, "amount_paid") ??
    recordNumber(object, "amount_received");
  if (amount !== undefined && positiveMoney(amount) !== payment.amountCents) {
    throw new Error(`Stripe amount mismatch for payment ${payment.id}`);
  }
  let hours = 0;
  let inserted = false;
  if (isNikaEssaySlug(args.product?.slug)) {
    const credit = await fulfillEssayPaymentInTx(tx, {
      payment,
      product: args.product!,
    });
    hours = credit.hours;
    inserted = credit.inserted;
  } else if (paymentRequiresCatalogProduct(payment)) {
    const catalog = await tx
      .select({ id: satProductsTable.id, slug: satProductsTable.slug })
      .from(satProductsTable);
    const { fulfillmentAllocationsFromMetadata } = await import("./sat-packages.ts");
    const credit = await grantPaidPurchaseCredits(tx, {
      payment,
      product: args.product,
      allocations: fulfillmentAllocationsFromMetadata(payment.auditMetadata, catalog),
    });
    hours = credit.hours;
    inserted = credit.inserted;
  }
  const retainedRefundStatus = ["refunded", "partially_refunded"].includes(payment.status)
    ? payment.status
    : "paid";
  await tx
    .update(paymentsTable)
    .set({
      status: retainedRefundStatus,
      providerEventId: args.eventId ?? payment.providerEventId,
      providerPaymentIntentId: paymentIntentId ?? payment.providerPaymentIntentId,
      providerChargeId: chargeId ?? payment.providerChargeId,
      providerCheckoutSessionId:
        eventType.startsWith("checkout.")
          ? objectId ?? payment.providerCheckoutSessionId
          : payment.providerCheckoutSessionId,
      paidAt: payment.paidAt ?? now,
      verifiedAt: payment.verifiedAt ?? now,
      receiptUrl: receiptUrl ?? payment.receiptUrl,
      updatedAt: now,
      failureReason: null,
    })
    .where(eq(paymentsTable.id, payment.id));
  if (payment.invoiceId) {
    await tx
      .update(invoicesTable)
      .set({
        status: retainedRefundStatus,
        paidAt: payment.paidAt ?? now,
        receiptUrl: receiptUrl ?? undefined,
        updatedAt: now,
      })
      .where(eq(invoicesTable.id, payment.invoiceId));
  }
  const settledPayment = {
    ...payment,
    status: retainedRefundStatus,
    refundedAmountCents: payment.refundedAmountCents,
    providerChargeId: chargeId ?? payment.providerChargeId,
    tutorProfileId: payment.tutorProfileId,
    tutorShareCents: payment.tutorShareCents,
  };
  try {
    await settleTutorTransfer(tx, settledPayment);
  } catch (error) {
    await persistTutorTransferFailure(tx, settledPayment, error);
  }
  return { inserted, hours };
}

export async function processStripeWebhook(event: {
  id: string;
  type: string;
  data: { object: StripeRecord };
}): Promise<void> {
  let paidPaymentId: string | null = null;
  await db.transaction(async (tx) => {
    const [claimed] = await tx
      .insert(stripeWebhookEventsTable)
      .values({
        providerEventId: event.id,
        eventType: event.type,
        payload: event.data.object,
      })
      .onConflictDoNothing({ target: stripeWebhookEventsTable.providerEventId })
      .returning({ id: stripeWebhookEventsTable.id });
    if (!claimed) {
      if (isStripePaidSuccessEvent(event.type)) {
        paidPaymentId =
          metadataString(event.data.object, "payment_id") ??
          recordString(event.data.object, "client_reference_id") ??
          null;
      }
      return;
    }

    const object = event.data.object;
    const row = await paymentForStripeObject(object, event.type);
    if (!row) {
      if (
        isStripePaidSuccessEvent(event.type) ||
        event.type === "charge.refunded"
      ) {
        throw new Error(`Stripe event ${event.id} cannot be matched to a payment yet`);
      }
      return;
    }
    await tx.execute(sql`select id from payments where id = ${row.payment.id} for update`);
    const [payment] = await tx
      .select()
      .from(paymentsTable)
      .where(eq(paymentsTable.id, row.payment.id))
      .limit(1);
    if (!payment) return;
    let product = row.product;
    if (payment.productId) {
      const [freshProduct] = await tx
        .select()
        .from(satProductsTable)
        .where(eq(satProductsTable.id, payment.productId))
        .limit(1);
      product = freshProduct ?? null;
    }
    const invoiceId = payment.invoiceId;
    const now = new Date();
    const objectId = recordString(object, "id");
    const paymentIntentId =
      event.type.startsWith("payment_intent.")
        ? objectId
        : recordString(object, "payment_intent") ??
          findObjectId(object, "payment_intent");
    const needsChargeLookup =
      isStripePaidSuccessEvent(event.type) || event.type === "charge.refunded";
    let chargeId =
      event.type.startsWith("charge.") ? objectId : findObjectId(object, "latest_charge");
    if (needsChargeLookup && !chargeId && paymentIntentId) {
      const intent = await stripeRequest<StripeRecord>(`/v1/payment_intents/${paymentIntentId}`);
      chargeId = findObjectId(intent, "latest_charge");
    }

    if (isStripePaidSuccessEvent(event.type)) {
      if (!stripeCheckoutObjectIsPaid(event.type, recordString(object, "payment_status"))) {
        return;
      }
      await fulfillPaidPaymentInTx(tx, {
        payment,
        product,
        object,
        eventType: event.type,
        eventId: event.id,
      });
      paidPaymentId = payment.id;
      return;
    }

    if (
      event.type === "checkout.session.async_payment_failed" ||
      event.type === "payment_intent.payment_failed" ||
      event.type === "invoice.payment_failed" ||
      event.type === "invoice.finalization_failed" ||
      event.type === "invoice.marked_uncollectible"
    ) {
      if (["paid", "refunded", "partially_refunded"].includes(payment.status)) return;
      const failure = nestedRecord(object, "last_payment_error");
      await tx
        .update(paymentsTable)
        .set({
          status: "failed",
          providerEventId: event.id,
          providerPaymentIntentId: paymentIntentId ?? payment.providerPaymentIntentId,
          providerChargeId: chargeId ?? payment.providerChargeId,
          providerCheckoutSessionId:
            event.type.startsWith("checkout.") ? objectId : payment.providerCheckoutSessionId,
          failureReason: recordString(failure, "message") ?? "Payment failed",
          updatedAt: now,
        })
        .where(eq(paymentsTable.id, payment.id));
      if (invoiceId) {
        await tx
          .update(invoicesTable)
          .set({ status: "failed" })
          .where(eq(invoicesTable.id, invoiceId));
      }
      return;
    }

    if (event.type === "checkout.session.expired" || event.type === "invoice.voided") {
      if (["paid", "refunded", "partially_refunded"].includes(payment.status)) return;
      await releaseSlotHoldForPayment(tx, payment.id);
      await tx
        .update(paymentsTable)
        .set({
          status: "canceled",
          providerEventId: event.id,
          providerCheckoutSessionId: objectId ?? payment.providerCheckoutSessionId,
          updatedAt: now,
        })
        .where(eq(paymentsTable.id, payment.id));
      if (invoiceId) {
        await tx
          .update(invoicesTable)
          .set({ status: "canceled" })
          .where(eq(invoicesTable.id, invoiceId));
      }
      return;
    }

    if (event.type === "charge.refunded" && product && payment.clientUserId) {
      const refundedTotal = Math.min(
        payment.amountCents,
        positiveMoney(recordNumber(object, "amount_refunded") ?? 0),
      );
      const previousRefunded = Math.min(
        payment.amountCents,
        positiveMoney(payment.refundedAmountCents),
      );
      const delta = refundedTotal - previousRefunded;
      if (delta <= 0) return;
      await tx
        .update(paymentsTable)
        .set({
          status: refundedTotal >= payment.amountCents ? "refunded" : "partially_refunded",
          providerEventId: event.id,
          providerPaymentIntentId: paymentIntentId ?? payment.providerPaymentIntentId,
          providerChargeId: chargeId ?? payment.providerChargeId,
          refundedAmountCents: refundedTotal,
          updatedAt: now,
        })
        .where(eq(paymentsTable.id, payment.id));
      if (invoiceId) {
        await tx
          .update(invoicesTable)
          .set({
            status: refundedTotal >= payment.amountCents ? "refunded" : "partially_refunded",
          })
          .where(eq(invoicesTable.id, invoiceId));
      }
      if (delta > 0) {
        const essayRefund = essayRefundHours({
          slug: product.slug,
          deltaCents: delta,
          amountCents: payment.amountCents,
        });
        if (!essayRefund || essayRefund.hours > 0) {
          const referenceId = `${payment.id}:${refundedTotal}`;
          const { fulfillmentAllocationsFromMetadata, isSatPackageCheckoutSlug } = await import(
            "./sat-packages.ts"
          );
          if (isSatPackageCheckoutSlug(product.slug)) {
            const catalog = await tx
              .select({ id: satProductsTable.id, slug: satProductsTable.slug })
              .from(satProductsTable);
            const allocations = fulfillmentAllocationsFromMetadata(payment.auditMetadata, catalog);
            if (allocations.length === 0) {
              throw new Error(
                `Package refund for payment ${payment.id} is missing tutor allocations. Credits were not removed.`,
              );
            }
            for (const allocation of allocations) {
              await tx
                .insert(creditLedgerTable)
                .values({
                  clientUserId: payment.clientUserId,
                  productId: allocation.productId,
                  entryType: "refund",
                  hours: (allocation.hours * delta) / payment.amountCents,
                  referenceType: "refund",
                  referenceId,
                  fulfillmentKey: `refund:${referenceId}:${allocation.tutorKey}`,
                  note: "Credit removed after Stripe refund",
                })
                .onConflictDoNothing({ target: creditLedgerTable.fulfillmentKey });
            }
          } else {
            let refundProductId = product.id;
            const metadataHours = Number(
              (payment.auditMetadata as { creditsGrantedOnPaidWebhook?: unknown } | null)
                ?.creditsGrantedOnPaidWebhook,
            );
            const purchasedHours =
              Number.isFinite(metadataHours) && metadataHours > 0
                ? metadataHours
                : Number(product.durationHours);
            let refundHours = (purchasedHours * delta) / payment.amountCents;
            if (essayRefund && essayRefund.creditSlug) {
              const [creditProduct] = await tx
                .select({ id: satProductsTable.id })
                .from(satProductsTable)
                .where(eq(satProductsTable.slug, essayRefund.creditSlug))
                .limit(1);
              if (!creditProduct) {
                throw new Error(`Essay refund cannot find ${essayRefund.creditSlug}.`);
              }
              refundProductId = creditProduct.id;
              refundHours = essayRefund.hours;
            }
            await tx
              .insert(creditLedgerTable)
              .values({
                clientUserId: payment.clientUserId,
                productId: refundProductId,
                entryType: "refund",
                hours: refundHours,
                referenceType: "refund",
                referenceId,
                fulfillmentKey: `refund:${referenceId}`,
                note: "Credit removed after Stripe refund",
              })
              .onConflictDoNothing({ target: creditLedgerTable.fulfillmentKey });
          }
        }
      }
      if (["paid", "refunded", "partially_refunded"].includes(payment.status)) {
        const refundedPayment = {
          ...payment,
          refundedAmountCents: refundedTotal,
          providerChargeId: chargeId ?? payment.providerChargeId,
          status: refundedTotal >= payment.amountCents ? "refunded" : "partially_refunded",
        };
        try {
          await settleTutorTransfer(tx, refundedPayment, { persistReversalFailure: true });
        } catch (error) {
          await persistTutorTransferFailure(tx, refundedPayment, error);
        }
      }
    }
  });
  if (paidPaymentId) {
    await bookHeldCheckoutIfActive(paidPaymentId);
  }
}

export type ReconcileCheckoutResult = {
  scanned: number;
  fulfilled: Array<{ paymentId: string; hours: number; inserted: boolean }>;
  skipped: Array<{ paymentId: string; reason: string }>;
  /** Unpaid checkouts Stripe already expired, now canceled like the checkout.session.expired webhook. */
  canceled: Array<{ paymentId: string }>;
};

export async function reconcilePendingStripeCheckouts(options: {
  clientUserId?: string;
  paymentId?: string;
  actorUserId?: string | null;
  retrieveCheckoutSession?: (checkoutSessionId: string) => Promise<StripeRecord>;
  limit?: number;
} = {}): Promise<ReconcileCheckoutResult> {
  const retrieve =
    options.retrieveCheckoutSession ??
    ((checkoutSessionId: string) =>
      stripeRequest<StripeRecord>(`/v1/checkout/sessions/${checkoutSessionId}`));
  const filters = [
    eq(paymentsTable.method, "stripe_checkout"),
    inArray(paymentsTable.status, ["pending"]),
    isNotNull(paymentsTable.providerCheckoutSessionId),
  ];
  if (options.clientUserId) {
    filters.push(eq(paymentsTable.clientUserId, options.clientUserId));
  }
  if (options.paymentId) {
    filters.push(eq(paymentsTable.id, options.paymentId));
  }
  const pending = await db
    .select({
      payment: paymentsTable,
      product: satProductsTable,
    })
    .from(paymentsTable)
    .leftJoin(satProductsTable, eq(satProductsTable.id, paymentsTable.productId))
    .where(and(...filters))
    .limit(Math.max(1, Math.min(options.limit ?? 50, 100)));

  const fulfilled: ReconcileCheckoutResult["fulfilled"] = [];
  const skipped: ReconcileCheckoutResult["skipped"] = [];
  const canceled: ReconcileCheckoutResult["canceled"] = [];

  if (options.paymentId && pending.length === 0) {
    skipped.push({ paymentId: options.paymentId, reason: "not_a_pending_checkout_payment" });
  }

  for (const row of pending) {
    const checkoutSessionId = row.payment.providerCheckoutSessionId;
    if (!checkoutSessionId) {
      skipped.push({ paymentId: row.payment.id, reason: "missing_checkout_session" });
      continue;
    }
    let session: StripeRecord;
    try {
      session = await retrieve(checkoutSessionId);
    } catch (error) {
      skipped.push({
        paymentId: row.payment.id,
        reason: error instanceof Error ? error.message : "stripe_retrieve_failed",
      });
      continue;
    }
    const sessionPaid = stripeCheckoutObjectIsPaid(
      "checkout.session.completed",
      recordString(session, "payment_status"),
    );
    if (!sessionPaid && recordString(session, "status") === "expired") {
      // Same outcome as the checkout.session.expired webhook: no credits, hold released.
      const wasCanceled = await db.transaction(async (tx) => {
        await tx.execute(sql`select id from payments where id = ${row.payment.id} for update`);
        const [payment] = await tx
          .select()
          .from(paymentsTable)
          .where(eq(paymentsTable.id, row.payment.id))
          .limit(1);
        if (!payment || payment.status !== "pending") return false;
        await releaseSlotHoldForPayment(tx, payment.id);
        await tx
          .update(paymentsTable)
          .set({
            status: "canceled",
            providerCheckoutSessionId: recordString(session, "id") ?? payment.providerCheckoutSessionId,
            updatedAt: new Date(),
          })
          .where(eq(paymentsTable.id, payment.id));
        if (payment.invoiceId) {
          await tx
            .update(invoicesTable)
            .set({ status: "canceled" })
            .where(eq(invoicesTable.id, payment.invoiceId));
        }
        return true;
      });
      if (wasCanceled) {
        canceled.push({ paymentId: row.payment.id });
      } else {
        skipped.push({ paymentId: row.payment.id, reason: "checkout_expired_not_pending" });
      }
      continue;
    }
    if (!sessionPaid) {
      skipped.push({
        paymentId: row.payment.id,
        reason: `checkout_unpaid:${recordString(session, "payment_status") ?? "unknown"}`,
      });
      continue;
    }
    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`select id from payments where id = ${row.payment.id} for update`);
      const [payment] = await tx
        .select()
        .from(paymentsTable)
        .where(eq(paymentsTable.id, row.payment.id))
        .limit(1);
      if (!payment) return { skipped: "payment_missing" as const };
      if (payment.status === "paid" || payment.status === "partially_paid" || payment.status === "partially_refunded") {
        return { skipped: "already_paid" as const };
      }
      let product = row.product;
      if (payment.productId) {
        const [freshProduct] = await tx
          .select()
          .from(satProductsTable)
          .where(eq(satProductsTable.id, payment.productId))
          .limit(1);
        product = freshProduct ?? null;
      }
      const credit = await fulfillPaidPaymentInTx(tx, {
        payment,
        product,
        object: session,
        eventType: "checkout.session.completed",
        eventId: payment.providerEventId ?? `reconcile:${checkoutSessionId}`,
      });
      if (credit.inserted && options.actorUserId) {
        await tx.insert(auditLogsTable).values({
          actorUserId: options.actorUserId,
          action: "payment.checkout_reconciled",
          entityType: "payment",
          entityId: payment.id,
          metadata: {
            hours: credit.hours,
            checkoutSessionId,
            source: "stripe_checkout_reconcile",
          },
        });
      }
      return { fulfilled: { paymentId: payment.id, hours: credit.hours, inserted: credit.inserted } };
    });
    if ("skipped" in result && result.skipped) {
      skipped.push({ paymentId: row.payment.id, reason: result.skipped });
    } else if ("fulfilled" in result && result.fulfilled) {
      fulfilled.push(result.fulfilled);
    }
  }

  return {
    scanned: pending.length,
    fulfilled,
    skipped,
    canceled,
  };
}

export function stripeErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    return String((error as StripeRequestError).message);
  }
  return "Stripe is temporarily unavailable. Please try again.";
}