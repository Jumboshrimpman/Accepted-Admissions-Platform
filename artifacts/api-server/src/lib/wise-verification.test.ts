import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import test from "node:test";
import {
  amountToCents,
  handleWiseWebhook,
  isCompletedWiseCredit,
  reconcilePendingWiseOrders,
  referenceCodeMatches,
  verifyWiseWebhookSignature,
  wiseCreditFromStatementTransaction,
  wiseCreditFromWebhookPayload,
  wiseCreditMatchesOrder,
  type WiseCreditTransaction,
  type WisePendingOrderMatch,
} from "./wise-verification.ts";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();

function signBody(body: string): string {
  const signer = createSign("RSA-SHA256");
  signer.update(body);
  signer.end();
  return signer.sign(privateKey, "base64");
}

const pendingOrder: WisePendingOrderMatch = {
  id: "order-1",
  amountCents: 154_800,
  currency: "USD",
  referenceCode: "WISE-ABCD1234",
  status: "pending",
};

function credit(overrides: Partial<WiseCreditTransaction> = {}): WiseCreditTransaction {
  return {
    id: "TRANSFER-1",
    type: "CREDIT",
    status: "completed",
    amountCents: 154_800,
    currency: "USD",
    referenceText: "Payment WISE-ABCD1234 thanks",
    ...overrides,
  };
}

test("Wise webhook RSA-SHA256 signatures verify against the raw body", () => {
  const body = Buffer.from('{"event_type":"balances#credit"}');
  const signature = signBody(body.toString("utf8"));
  assert.equal(verifyWiseWebhookSignature(body, signature, publicPem), true);
  assert.equal(verifyWiseWebhookSignature(body, "not-a-signature", publicPem), false);
  assert.equal(verifyWiseWebhookSignature(body, undefined, publicPem), false);
  assert.equal(verifyWiseWebhookSignature(body, signature, ""), false);
});

test("Wise webhook rejects missing or invalid signatures with 401", async () => {
  const previous = process.env.WISE_WEBHOOK_PUBLIC_KEY;
  process.env.WISE_WEBHOOK_PUBLIC_KEY = publicPem;
  try {
    const rawBody = Buffer.from('{"event_type":"balances#credit"}');
    const missing = await handleWiseWebhook({ rawBody });
    assert.equal(missing.status, 401);
    const invalid = await handleWiseWebhook({
      rawBody,
      signatureHeader: signBody('{"tampered":true}'),
    });
    assert.equal(invalid.status, 401);
    const validTest = await handleWiseWebhook({
      rawBody,
      signatureHeader: signBody(rawBody.toString("utf8")),
      testNotification: true,
    });
    assert.equal(validTest.status, 200);
    assert.equal(validTest.body.test, true);
  } finally {
    if (previous === undefined) delete process.env.WISE_WEBHOOK_PUBLIC_KEY;
    else process.env.WISE_WEBHOOK_PUBLIC_KEY = previous;
  }
});

test("Wise matching requires a completed credit, exact currency, amount, and reference token", () => {
  assert.equal(wiseCreditMatchesOrder(credit(), pendingOrder), true);
  assert.equal(wiseCreditMatchesOrder(credit({ currency: "GBP" }), pendingOrder), false);
  assert.equal(wiseCreditMatchesOrder(credit({ amountCents: 154_799 }), pendingOrder), false);
  assert.equal(wiseCreditMatchesOrder(credit({ referenceText: "Payment WISE-OTHER99" }), pendingOrder), false);
  assert.equal(wiseCreditMatchesOrder(credit({ referenceText: "" }), pendingOrder), false);
  assert.equal(wiseCreditMatchesOrder(credit({ type: "DEBIT" }), pendingOrder), false);
  assert.equal(wiseCreditMatchesOrder(credit({ status: "pending" }), pendingOrder), false);
  assert.equal(isCompletedWiseCredit({ type: "DEBIT", status: "completed" }), false);
  assert.equal(referenceCodeMatches("ref WISE-ABCD1234 extra", "WISE-ABCD1234"), true);
  assert.equal(referenceCodeMatches("WISE-ABCD1234XYZ", "WISE-ABCD1234"), false);
  assert.equal(referenceCodeMatches("wise-abcd1234", "WISE-ABCD1234"), true);
});

test("Wise webhook and statement payloads normalize completed credits", () => {
  const webhook = wiseCreditFromWebhookPayload({
    event_type: "balances#update",
    data: {
      resource: { profile_id: 62897005 },
      amount: 1548,
      currency: "usd",
      transaction_type: "credit",
      step_id: 99,
      transfer_reference: "WISE-ABCD1234",
    },
  });
  assert.equal(webhook?.amountCents, 154_800);
  assert.equal(webhook?.currency, "USD");
  assert.equal(webhook?.id, "99");
  assert.equal(wiseCreditMatchesOrder(webhook!, pendingOrder), true);

  const creditEvent = wiseCreditFromWebhookPayload({
    event_type: "balances#credit",
    data: {
      amount: 1548,
      currency: "USD",
      transaction_type: "credit",
      step_id: 101,
      transfer_reference: "WISE-ABCD1234",
    },
  });
  assert.equal(creditEvent?.amountCents, 154_800);
  assert.equal(wiseCreditMatchesOrder(creditEvent!, pendingOrder), true);

  const debit = wiseCreditFromWebhookPayload({
    event_type: "balances#update",
    data: {
      amount: 1548,
      currency: "USD",
      transaction_type: "debit",
      transfer_reference: "WISE-ABCD1234",
    },
  });
  assert.equal(debit, null);

  const statement = wiseCreditFromStatementTransaction({
    type: "CREDIT",
    amount: { value: 1548, currency: "USD" },
    referenceNumber: "TRANSFER-55",
    details: { paymentReference: "WISE-ABCD1234", description: "Received money" },
  });
  assert.equal(statement?.id, "TRANSFER-55");
  assert.equal(wiseCreditMatchesOrder(statement!, pendingOrder), true);
});

test("Wise credit parsing rejects negative amounts, missing types, and non-credit updates", () => {
  assert.equal(amountToCents(-1548), null);
  assert.equal(amountToCents(0), null);
  assert.equal(amountToCents(1548), 154_800);

  assert.equal(
    wiseCreditFromStatementTransaction({
      amount: { value: -1548, currency: "USD" },
      referenceNumber: "TRANSFER-NEG",
      type: "CREDIT",
      details: { paymentReference: "WISE-ABCD1234" },
    }),
    null,
  );
  assert.equal(
    wiseCreditFromStatementTransaction({
      amount: { value: 1548, currency: "USD" },
      referenceNumber: "TRANSFER-NOTYPE",
      details: { paymentReference: "WISE-ABCD1234" },
    }),
    null,
  );
  assert.equal(
    wiseCreditFromWebhookPayload({
      event_type: "balances#update",
      data: {
        amount: 1548,
        currency: "USD",
        step_id: 100,
        transfer_reference: "WISE-ABCD1234",
      },
    }),
    null,
  );
  assert.equal(
    wiseCreditFromWebhookPayload({
      data: {
        amount: 1548,
        currency: "USD",
        transaction_type: "credit",
        transfer_reference: "WISE-ABCD1234",
      },
    }),
    null,
  );
  assert.equal(
    wiseCreditFromWebhookPayload({
      event_type: "balances#credit",
      data: {
        amount: -1548,
        currency: "USD",
        transaction_type: "credit",
        transfer_reference: "WISE-ABCD1234",
      },
    }),
    null,
  );
});

test("Wise reconciliation no-ops when the API token is unset", async () => {
  const previousToken = process.env.WISE_API_TOKEN;
  const previousProfile = process.env.WISE_PROFILE_ID;
  delete process.env.WISE_API_TOKEN;
  process.env.WISE_PROFILE_ID = "62897005";
  try {
    const result = await reconcilePendingWiseOrders();
    assert.equal(result.skipped, true);
    assert.equal(result.reason, "wise_api_unconfigured");
    const cooled = await reconcilePendingWiseOrders({ cooldownMs: 15_000 });
    assert.equal(cooled.skipped, true);
    assert.equal(cooled.reason, "cooldown");
  } finally {
    if (previousToken === undefined) delete process.env.WISE_API_TOKEN;
    else process.env.WISE_API_TOKEN = previousToken;
    if (previousProfile === undefined) delete process.env.WISE_PROFILE_ID;
    else process.env.WISE_PROFILE_ID = previousProfile;
  }
});
