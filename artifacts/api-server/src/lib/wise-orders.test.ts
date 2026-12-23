import assert from "node:assert/strict";
import test from "node:test";
import {
  generateWiseReferenceCode,
  isUniqueViolation,
  wiseOrderErrorFromFailure,
  wisePaymentInstructions,
  WISE_PAYEE_EMAIL,
} from "./wise-orders.ts";

test("Wise reference codes are short and prefixed", () => {
  const code = generateWiseReferenceCode();
  assert.match(code, /^WISE-[A-Z2-9]{8}$/);
  assert.notEqual(generateWiseReferenceCode(), code);
});

test("Wise instructions name the admin inbox and say credits wait for payment", () => {
  const text = wisePaymentInstructions("WISE-TESTCODE", 180_000);
  assert.equal(WISE_PAYEE_EMAIL, "admin@acceptedadmissions.org");
  assert.match(text, /admin@acceptedadmissions.org/);
  assert.match(text, /WISE-TESTCODE/);
  assert.match(text, /\$1,800\.00/);
  assert.match(text, /as soon as payment clears/);
});

test("Drizzle-wrapped unique violations become a 409 Wise order conflict", () => {
  const wrapped = Object.assign(new Error("Failed query: update wise_orders"), {
    cause: { code: "23505" },
  });
  assert.equal(isUniqueViolation(wrapped), true);
  assert.equal(isUniqueViolation({ code: "23505" }), true);
  assert.equal(isUniqueViolation({ cause: { code: "23503" } }), false);
  const mapped = wiseOrderErrorFromFailure(wrapped);
  assert.equal(mapped?.status, 409);
  assert.match(mapped?.message ?? "", /already fulfilled another order/);
});
