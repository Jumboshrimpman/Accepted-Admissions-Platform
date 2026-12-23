/**
 * Automatic Wise payment verification.
 * Webhook deliveries and statement polling share the same strict matcher
 * and the same transactional fulfillment path as the admin fallback.
 */

import { createVerify } from "node:crypto";
import { logger } from "./logger.ts";
import {
  WiseOrderError,
  findWiseOrderIdByTransactionId,
  listPendingWiseOrders,
  markWiseOrderPaidAndGrantCredits,
  type WiseVerificationSource,
} from "./wise-orders.ts";

export const WISE_WEBHOOK_PATH = "/api/webhooks/wise";
export const WISE_RECONCILE_INTERVAL_MS = 60_000;
export const WISE_CLIENT_CHECK_COOLDOWN_MS = 15_000;
export const WISE_API_TIMEOUT_MS = 15_000;

const COMPLETED_STATUSES = new Set([
  "completed",
  "complete",
  "settled",
  "outgoing_payment_sent",
  "funds_converted",
]);

export type WiseCreditTransaction = {
  id: string;
  type: string;
  status: string;
  amountCents: number;
  currency: string;
  referenceText: string;
};

export type WisePendingOrderMatch = {
  id: string;
  amountCents: number;
  currency: string;
  referenceCode: string;
  status: string;
};

export type WiseReconcileResult = {
  skipped: boolean;
  reason?: string;
  considered: number;
  matched: number;
  grantedOrderIds: string[];
};

type WiseFetch = typeof fetch;

let wiseFetchImpl: WiseFetch = fetch;

export function setWiseFetchForTests(next?: WiseFetch): void {
  wiseFetchImpl = next ?? fetch;
}

export function wiseApiConfigured(): boolean {
  return Boolean(process.env.WISE_API_TOKEN?.trim() && process.env.WISE_PROFILE_ID?.trim());
}

export function wiseWebhookPublicKey(): string {
  return (process.env.WISE_WEBHOOK_PUBLIC_KEY ?? "").replace(/\\n/g, "\n").trim();
}

export function verifyWiseWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  publicKey = wiseWebhookPublicKey(),
): boolean {
  if (!publicKey || !signatureHeader?.trim()) return false;
  try {
    const verifier = createVerify("RSA-SHA256");
    verifier.update(typeof rawBody === "string" ? Buffer.from(rawBody) : rawBody);
    verifier.end();
    return verifier.verify(publicKey, signatureHeader.trim(), "base64");
  } catch {
    return false;
  }
}

export function amountToCents(value: unknown): number | null {
  const amount = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return Math.round(amount * 100);
}

export function referenceCodeMatches(haystack: string, referenceCode: string): boolean {
  const code = referenceCode.trim();
  if (!code || !haystack) return false;
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9-])${escaped}([^A-Za-z0-9-]|$)`, "i").test(haystack);
}

export function isCompletedWiseCredit(tx: Pick<WiseCreditTransaction, "type" | "status">): boolean {
  const type = tx.type.trim().toUpperCase();
  if (type !== "CREDIT") return false;
  const status = tx.status.trim().toLowerCase();
  if (!status) return true;
  if (status === "pending" || status === "canceled" || status === "cancelled" || status === "failed") {
    return false;
  }
  return COMPLETED_STATUSES.has(status) || status === "credit";
}

export function wiseCreditMatchesOrder(
  tx: WiseCreditTransaction,
  order: WisePendingOrderMatch,
): boolean {
  if (order.status !== "pending") return false;
  if (!isCompletedWiseCredit(tx)) return false;
  if (tx.currency.trim().toUpperCase() !== order.currency.trim().toUpperCase()) return false;
  if (tx.amountCents !== order.amountCents) return false;
  return referenceCodeMatches(tx.referenceText, order.referenceCode);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textField(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function collectReferenceText(parts: unknown[]): string {
  return parts
    .map((part) => textField(part).trim())
    .filter(Boolean)
    .join(" ");
}

export function wiseCreditFromWebhookPayload(payload: unknown): WiseCreditTransaction | null {
  const root = asRecord(payload);
  const data = asRecord(root?.data) ?? root;
  if (!data) return null;
  const eventType = textField(root?.event_type).toLowerCase();
  const transactionType = textField(data.transaction_type).toLowerCase();
  const isCreditEvent =
    eventType === "balances#credit" ||
    (eventType === "balances#update" && transactionType === "credit");
  if (!isCreditEvent) return null;
  if (transactionType && transactionType !== "credit") return null;

  const amountCents = amountToCents(data.amount);
  const currency = textField(data.currency).toUpperCase();
  if (amountCents == null || !currency) return null;

  const details = asRecord(data.details);
  const resource = asRecord(data.resource);
  const id =
    textField(data.step_id) ||
    textField(data.transfer_id) ||
    textField(data.referenceNumber) ||
    textField(data.transfer_reference) ||
    [
      textField(resource?.profile_id),
      textField(data.occurred_at),
      String(amountCents),
      currency,
      textField(data.transfer_reference),
    ]
      .filter(Boolean)
      .join(":");
  if (!id) return null;

  return {
    id,
    type: "CREDIT",
    status: textField(data.status) || "completed",
    amountCents,
    currency,
    referenceText: collectReferenceText([
      data.transfer_reference,
      data.paymentReference,
      data.reference,
      data.description,
      details?.paymentReference,
      details?.description,
      details?.reference,
    ]),
  };
}

export function wiseCreditFromStatementTransaction(raw: unknown): WiseCreditTransaction | null {
  const row = asRecord(raw);
  if (!row) return null;
  const amount = asRecord(row.amount);
  const details = asRecord(row.details);
  const amountCents = amountToCents(amount?.value ?? row.amount);
  const currency = textField(amount?.currency || row.currency).toUpperCase();
  const id = textField(row.referenceNumber || row.id);
  const type = textField(row.type).toUpperCase();
  if (amountCents == null || !currency || !id || !type) return null;
  return {
    id,
    type,
    status: textField(row.status) || "completed",
    amountCents,
    currency,
    referenceText: collectReferenceText([
      details?.paymentReference,
      details?.description,
      details?.reference,
      row.paymentReference,
      row.reference,
      row.description,
      row.referenceNumber,
    ]),
  };
}

function configuredProfileId(): string {
  return process.env.WISE_PROFILE_ID?.trim() ?? "";
}

export function webhookProfileMatches(payload: unknown): boolean {
  const expected = configuredProfileId();
  if (!expected) return true;
  const root = asRecord(payload);
  const data = asRecord(root?.data);
  const resource = asRecord(data?.resource);
  const profileId = textField(resource?.profile_id || data?.profile_id);
  return !profileId || profileId === expected;
}

export async function fulfillMatchingWiseCredits(
  credits: readonly WiseCreditTransaction[],
  source: Extract<WiseVerificationSource, "wise_webhook" | "wise_poll">,
): Promise<WiseReconcileResult> {
  const pending = await listPendingWiseOrders();
  const grantedOrderIds: string[] = [];
  for (const credit of credits) {
    if (!isCompletedWiseCredit(credit)) continue;
    const already = await findWiseOrderIdByTransactionId(credit.id);
    if (already) continue;
    const matches = pending.filter(
      (order) =>
        !grantedOrderIds.includes(order.id) && wiseCreditMatchesOrder(credit, order),
    );
    if (matches.length !== 1) continue;
    const order = matches[0]!;
    try {
      const result = await markWiseOrderPaidAndGrantCredits({
        orderId: order.id,
        verificationSource: source,
        wiseTransactionId: credit.id,
      });
      if (!result.alreadyPaid) grantedOrderIds.push(order.id);
      order.status = "paid";
    } catch (error) {
      if (error instanceof WiseOrderError && error.status === 409) continue;
      throw error;
    }
  }
  return {
    skipped: false,
    considered: credits.length,
    matched: grantedOrderIds.length,
    grantedOrderIds,
  };
}

async function wiseGet(path: string): Promise<unknown> {
  const token = process.env.WISE_API_TOKEN?.trim();
  if (!token) throw new Error("WISE_API_TOKEN is not configured");
  const base = (process.env.WISE_API_BASE_URL ?? "https://api.wise.com").replace(/\/$/, "");
  const response = await wiseFetchImpl(`${base}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(WISE_API_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Wise API ${path} failed with ${response.status}`);
  }
  return response.json();
}

async function resolveUsdBalanceId(profileId: string): Promise<string | null> {
  const configured = process.env.WISE_BALANCE_ID?.trim();
  if (configured) return configured;
  const balances = await wiseGet(`/v4/profiles/${profileId}/balances?types=STANDARD`);
  const rows = Array.isArray(balances) ? balances : [];
  const usd = rows.find((row) => {
    const record = asRecord(row);
    return textField(record?.currency).toUpperCase() === "USD";
  });
  const id = asRecord(usd)?.id;
  return id == null ? null : String(id);
}

export async function fetchRecentWiseCredits(): Promise<WiseCreditTransaction[]> {
  if (!wiseApiConfigured()) return [];
  const profileId = configuredProfileId();
  const balanceId = await resolveUsdBalanceId(profileId);
  if (!balanceId) return [];
  const end = new Date();
  const start = new Date(end.getTime() - 14 * 24 * 60 * 60 * 1000);
  const query = new URLSearchParams({
    currency: "USD",
    intervalStart: start.toISOString(),
    intervalEnd: end.toISOString(),
    type: "COMPACT",
  });
  const statement = await wiseGet(
    `/v1/profiles/${profileId}/balance-statements/${balanceId}/statement.json?${query.toString()}`,
  );
  const transactions = asRecord(statement)?.transactions;
  if (!Array.isArray(transactions)) return [];
  return transactions
    .map((row) => wiseCreditFromStatementTransaction(row))
    .filter((row): row is WiseCreditTransaction => Boolean(row));
}

let reconcileInFlight: Promise<WiseReconcileResult> | null = null;
let lastReconcileFinishedAt = 0;

async function runPendingWiseOrderReconcile(): Promise<WiseReconcileResult> {
  if (!wiseApiConfigured()) {
    return { skipped: true, reason: "wise_api_unconfigured", considered: 0, matched: 0, grantedOrderIds: [] };
  }
  const pending = await listPendingWiseOrders();
  if (pending.length === 0) {
    return { skipped: true, reason: "no_pending_orders", considered: 0, matched: 0, grantedOrderIds: [] };
  }
  const credits = await fetchRecentWiseCredits();
  return fulfillMatchingWiseCredits(credits, "wise_poll");
}

export async function reconcilePendingWiseOrders(options?: {
  cooldownMs?: number;
}): Promise<WiseReconcileResult> {
  if (reconcileInFlight) return reconcileInFlight;
  const cooldownMs = options?.cooldownMs ?? 0;
  if (cooldownMs > 0 && Date.now() - lastReconcileFinishedAt < cooldownMs) {
    return { skipped: true, reason: "cooldown", considered: 0, matched: 0, grantedOrderIds: [] };
  }
  reconcileInFlight = runPendingWiseOrderReconcile().finally(() => {
    lastReconcileFinishedAt = Date.now();
    reconcileInFlight = null;
  });
  return reconcileInFlight;
}

export async function handleWiseWebhook(args: {
  rawBody: Buffer;
  signatureHeader?: string;
  testNotification?: boolean;
}): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!verifyWiseWebhookSignature(args.rawBody, args.signatureHeader)) {
    return { status: 401, body: { error: "Invalid Wise webhook signature" } };
  }
  if (args.testNotification) {
    return { status: 200, body: { status: "ok", test: true } };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(args.rawBody.toString("utf8"));
  } catch {
    return { status: 400, body: { error: "Wise webhook body must be JSON" } };
  }

  if (!webhookProfileMatches(payload)) {
    return { status: 200, body: { status: "ok", ignored: "profile" } };
  }

  const credit = wiseCreditFromWebhookPayload(payload);
  if (credit?.referenceText) {
    await fulfillMatchingWiseCredits([credit], "wise_webhook");
  }
  if (wiseApiConfigured()) {
    await reconcilePendingWiseOrders();
  }
  return { status: 200, body: { status: "ok" } };
}

export function startWisePaymentReconciliation(options?: {
  intervalMs?: number;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  runOnStart?: boolean;
}): { stop: () => void } {
  const intervalMs = options?.intervalMs ?? WISE_RECONCILE_INTERVAL_MS;
  const schedule = options?.setIntervalFn ?? setInterval;
  const clear = options?.clearIntervalFn ?? clearInterval;
  const run = () => {
    void reconcilePendingWiseOrders()
      .then((result) => {
        if (result.matched > 0) {
          logger.info(result, "Wise payments reconciled");
        }
      })
      .catch((err) => logger.warn({ err }, "Wise payment reconciliation skipped"));
  };
  if (options?.runOnStart) run();
  const handle = schedule(run, intervalMs);
  return {
    stop: () => clear(handle as ReturnType<typeof setInterval>),
  };
}
