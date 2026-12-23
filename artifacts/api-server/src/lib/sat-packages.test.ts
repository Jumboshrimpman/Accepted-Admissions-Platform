import assert from "node:assert/strict";
import test from "node:test";
import { MICHELLE_MAKAREM_CLERK_USER_ID } from "./calendar-pair-attendees.ts";
import {
  SAT_HYBRID_PACKAGES,
  canBuySatHybridPackage,
  quoteCustomSatPackage,
  quoteSatPackageAllocations,
  satStoredCatalogAlignment,
} from "./sat-packages.ts";
import { SAT_TUTOR_PRODUCTS } from "./sat-tutor-pricing.ts";

const michelle = {
  clerkUserId: MICHELLE_MAKAREM_CLERK_USER_ID,
  email: "makaremmichelle7@gmail.com",
};
const other = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "other-sat-client@example.com",
};

test("featured hybrid packages use the published 10% totals", () => {
  const sophia = SAT_HYBRID_PACKAGES.find((item) => item.slug === "sat-complete-xavier-sophia-10");
  const eunice = SAT_HYBRID_PACKAGES.find((item) => item.slug === "sat-complete-xavier-eunice-10");
  assert.equal(sophia?.regularPriceCents, 192_000);
  assert.equal(sophia?.totalPriceCents, 172_800);
  assert.equal(eunice?.regularPriceCents, 180_000);
  assert.equal(eunice?.totalPriceCents, 162_000);
  assert.equal(canBuySatHybridPackage("sat-complete-xavier-eunice-10", other), true);
  assert.equal(canBuySatHybridPackage("sat-complete-xavier-sophia-10", other), false);
  assert.equal(canBuySatHybridPackage("sat-complete-xavier-sophia-10", michelle), true);
});

test("custom packages ignore client totals and apply each tutor's bundle rate", () => {
  const quote = quoteCustomSatPackage(
    [
      { tutorKey: "xavier", hours: 6 },
      { tutorKey: "eunice", hours: 4 },
    ],
    other,
  );
  assert.equal(quote.regularPriceCents, 180_000);
  assert.equal(quote.packagePriceCents, 162_000);
  const michelleNika = quoteCustomSatPackage(
    [
      { tutorKey: "xavier", hours: 7 },
      { tutorKey: "nika", hours: 3 },
    ],
    michelle,
  );
  assert.equal(michelleNika.packagePriceCents, 7 * 18_000 + 3 * 13_500);
  const sophiaNika = quoteCustomSatPackage(
    [
      { tutorKey: "eunice", hours: 4 },
      { tutorKey: "nika", hours: 6 },
    ],
    {
      id: "bf530aa6-faaa-43df-b3cf-140026f3313e",
      email: "kubbasama@gmail.com",
    },
  );
  assert.equal(sophiaNika.regularPriceCents, 150_000);
  assert.equal(sophiaNika.packagePriceCents, 135_000);
  assert.throws(
    () =>
      quoteCustomSatPackage(
        [
          { tutorKey: "xavier", hours: 6 },
          { tutorKey: "nika", hours: 4 },
        ],
        other,
      ),
    /not available/,
  );
  assert.throws(
    () =>
      quoteSatPackageAllocations(
        [
          { tutorKey: "xavier", hours: 6 },
          { tutorKey: "eunice", hours: 3 },
        ],
        other,
      ),
    /10 sessions/,
  );
});

test("stored Eunice and Nika catalog rows realign to $150 without touching other tutors", () => {
  const euniceHour = SAT_TUTOR_PRODUCTS.find((item) => item.slug === "sat-eunice-60")!;
  const alignment = satStoredCatalogAlignment({
    ...euniceHour,
    description: "One prepaid 60-minute SAT tutoring credit with Eunice at $130/hour.",
    totalPriceCents: 13_000,
    effectiveHourlyRateCents: 13_000,
  });
  assert.equal(alignment?.totalPriceCents, 15_000);
  assert.equal(alignment?.clearStripeIds, true);
  assert.match(alignment?.description ?? "", /\$150\/hour/);
  const hybrid = SAT_HYBRID_PACKAGES.find((item) => item.slug === "sat-complete-xavier-eunice-10")!;
  const hybridAlignment = satStoredCatalogAlignment({
    ...hybrid,
    totalPriceCents: 154_800,
    effectiveHourlyRateCents: 15_480,
  });
  assert.equal(hybridAlignment?.totalPriceCents, 162_000);
  assert.equal(hybridAlignment?.clearStripeIds, true);
  const xavierHour = SAT_TUTOR_PRODUCTS.find((item) => item.slug === "sat-xavier-60")!;
  assert.equal(satStoredCatalogAlignment(xavierHour), null);
  const consulting = satStoredCatalogAlignment({
    slug: "college-consulting-eunice-hour",
    name: "College Consulting hour with Eunice",
    description: "One prepaid 60-minute College Consulting credit with Eunice at $130/hour.",
    durationHours: 1,
    totalPriceCents: 13_000,
    effectiveHourlyRateCents: 13_000,
  });
  assert.equal(consulting, null);
});
