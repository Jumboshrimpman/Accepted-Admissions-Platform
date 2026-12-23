import assert from "node:assert/strict";
import test from "node:test";
import {
  generateWiseReferenceCode,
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
