import assert from "node:assert/strict";
import test from "node:test";
import { MICHELLE_MAKAREM_CLERK_USER_ID } from "./calendar-pair-attendees.ts";
import {
  SAT_HYBRID_PACKAGES,
  canBuySatHybridPackage,
  quoteCustomSatPackage,
  quoteSatPackageAllocations,
} from "./sat-packages.ts";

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
  assert.equal(eunice?.regularPriceCents, 172_000);
  assert.equal(eunice?.totalPriceCents, 154_800);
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
  assert.equal(quote.regularPriceCents, 172_000);
  assert.equal(quote.packagePriceCents, 154_800);
  const michelleNika = quoteCustomSatPackage(
    [
      { tutorKey: "xavier", hours: 7 },
      { tutorKey: "nika", hours: 3 },
    ],
    michelle,
  );
  assert.equal(michelleNika.packagePriceCents, 7 * 18_000 + 3 * 13_500);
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
