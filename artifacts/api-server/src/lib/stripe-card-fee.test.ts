import assert from "node:assert/strict";
import test from "node:test";
import {
  stripeCardCheckoutTotalCents,
  stripeCardFeeCents,
  stripeCheckoutCharge,
} from "./stripe-card-fee.ts";

test("Stripe card totals gross up 2.9% + $0.30 so tuition stays whole", () => {
  assert.equal(stripeCardCheckoutTotalCents(20_000), Math.ceil((20_000 + 30) / (1 - 0.029)));
  assert.equal(stripeCardFeeCents(20_000), stripeCardCheckoutTotalCents(20_000) - 20_000);
  assert.equal(stripeCheckoutCharge(15_000).stripeTotalCents, stripeCardCheckoutTotalCents(15_000));
  assert.equal(stripeCheckoutCharge(162_000).subtotalCents, 162_000);
  assert.ok(stripeCardFeeCents(162_000) > 0);
  assert.equal(stripeCardCheckoutTotalCents(0), 0);
});
