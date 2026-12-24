/**
 * Per-tutor SAT catalog. Stored prices are the standard rates.
 * A 10-session package is 10 prepaid hours at 10% off that tutor's hourly rate.
 *
 * Existing prepaid hours stay on their original ledger rows. Untagged debits
 * and the shared $130 slugs form a legacy pool. That pool can book Eunice,
 * Victoria, and — for Michelle only — Xavier. New purchases are tagged to one
 * tutor and book only that tutor. Xavier's $200 hours never come from the
 * legacy $130 pool.
 *
 * Nika's SAT rows are $150/hour. The shared SAT catalog shows every standard
 * tutor to every self-serve client, so Nika is limited to Sophia Sleiman,
 * Michelle Makarem, and Sama's test student. Nika-tagged hours do not book
 * another tutor. Sophia Sleiman's legacy $130 pool can also book Nika, one
 * ledger hour per session hour. Neel's College Consulting prices are a separate catalog.
 *
 * Xavier is $200 for every student, including Michelle and Sophia Sleiman.
 * Eunice is $150. Sophia Lamas's SAT English rows are $180/hour and are offered
 * to Michelle only. Sophia Lamas never accepts the legacy $130 pool.
 */

import {
  MICHELLE_MAKAREM_CLERK_USER_ID,
  MICHELLE_MAKAREM_EMAIL,
} from "./calendar-pair-attendees.ts";
import { ACCEPTED_SAT_CATALOG_SLUGS } from "./sat-catalog.ts";
// @ts-expect-error Node's strip-types test runner resolves the source extension directly.
import { isSamaPostgradTestStudent } from "./college-consulting.ts";
import {
  remainingCreditHours,
  remainingCreditHoursForProducts,
  roundCreditHours,
} from "./credit-hours.ts";
import { VICTORIA_BOOKING_ENABLED } from "./victoria-booking.ts";

export const SAT_TUTOR_KEYS = ["eunice", "victoria", "xavier", "nika", "sophia-lamas"] as const;
export type SatTutorKey = (typeof SAT_TUTOR_KEYS)[number];

/** Public specialty tags shown on SAT pricing cards and tutor listings. */
export const SAT_TUTOR_SPECIALTY_TAGS: Partial<Record<SatTutorKey, readonly string[]>> = {
  xavier: ["SAT Math", "College Counseling"],
  eunice: ["SAT English", "English Learning"],
  nika: ["SAT English", "English Learning"],
  "sophia-lamas": ["SAT English"],
};

export function satTutorSpecialtyTags(tutorKey: string | null | undefined): string[] {
  if (!tutorKey || !(SAT_TUTOR_KEYS as readonly string[]).includes(tutorKey)) return [];
  return [...(SAT_TUTOR_SPECIALTY_TAGS[tutorKey as SatTutorKey] ?? [])];
}

export function withSatTutorSpecialtyTags(
  subjects: readonly string[] | null | undefined,
  tutorKey: string | null | undefined,
): string[] {
  const next = [...(subjects ?? [])];
  for (const tag of satTutorSpecialtyTags(tutorKey)) {
    if (!next.some((subject) => subject.trim().toLowerCase() === tag.toLowerCase())) {
      next.push(tag);
    }
  }
  return next;
}

/** Sophia Sleiman. Nika's SAT portal also includes Michelle and Sama's test student. */
export const SOPHIA_SLEIMAN_SAT_USER_ID = "bf530aa6-faaa-43df-b3cf-140026f3313e";

export const EUNICE_SAT_HOURLY_CENTS = 15_000;
export const NIKA_SAT_HOURLY_CENTS = 15_000;
export const SOPHIA_LAMAS_SAT_HOURLY_CENTS = 18_000;
export const SAT_BUNDLE_HOURS = 10;
export const SAT_FIVE_PACK_HOURS = 5;
export const SAT_BUNDLE_DISCOUNT = 0.1;
export const SAT_RETIRED_LENGTH_SLUGS = SAT_TUTOR_KEYS.flatMap((tutorKey) => [
  `sat-${tutorKey}-90`,
  `sat-${tutorKey}-120`,
]);

const SAT_TUTORS = [
  { key: "eunice" as const, firstName: "Eunice", fullName: "Eunice Chon", hourlyCents: EUNICE_SAT_HOURLY_CENTS },
  {
    key: "victoria" as const,
    firstName: "Victoria",
    fullName: "Victoria Wijerathnayapa",
    hourlyCents: 13_000,
  },
  { key: "xavier" as const, firstName: "Xavier", fullName: "Xavier Morales", hourlyCents: 20_000 },
  { key: "nika" as const, firstName: "Nika", fullName: "Nika Raiffe", hourlyCents: NIKA_SAT_HOURLY_CENTS },
  {
    key: "sophia-lamas" as const,
    firstName: "Sophia",
    fullName: "Sophia Lamas",
    hourlyCents: SOPHIA_LAMAS_SAT_HOURLY_CENTS,
  },
];

const SAT_LENGTHS = [
  { suffix: "60", durationHours: 1, label: "1 hour", minutesLabel: "60-minute" },
] as const;

export type SatTutorProductSpec = {
  slug: string;
  tutorKey: SatTutorKey;
  firstName: string;
  fullName: string;
  name: string;
  description: string;
  durationHours: number;
  totalPriceCents: number;
  effectiveHourlyRateCents: number;
};

function priceForHourly(hourlyCents: number, durationHours: number): number {
  if (durationHours === 1.5) return Math.round(hourlyCents * 1.5);
  return Math.round(hourlyCents * durationHours);
}

export function satBundleHourlyCents(hourlyCents: number): number {
  return Math.round(hourlyCents * (1 - SAT_BUNDLE_DISCOUNT));
}

export function satBundlePriceCents(hourlyCents: number): number {
  return satBundleHourlyCents(hourlyCents) * SAT_BUNDLE_HOURS;
}

export function isSatBundleHours(durationHours: number): boolean {
  return Number(durationHours) === SAT_BUNDLE_HOURS;
}

function descriptionFor(
  firstName: string,
  minutesLabel: string,
  hourlyCents: number,
): string {
  return `One prepaid ${minutesLabel} SAT tutoring credit with ${firstName} at $${hourlyCents / 100}/hour.`;
}

function fivePackDescriptionFor(firstName: string, hourlyCents: number): string {
  return `Five prepaid 60-minute SAT tutoring credits with ${firstName} at $${hourlyCents / 100}/hour.`;
}

function packageDescriptionFor(firstName: string, hourlyCents: number): string {
  const bundleHourly = satBundleHourlyCents(hourlyCents);
  return `Ten prepaid 60-minute SAT tutoring credits with ${firstName} at $${bundleHourly / 100}/hour. Save 10% with this 10-session package.`;
}

export const SAT_TUTOR_PRODUCTS: SatTutorProductSpec[] = SAT_TUTORS.flatMap((tutor) => [
  ...SAT_LENGTHS.map((length) => ({
    slug: `sat-${tutor.key}-${length.suffix}`,
    tutorKey: tutor.key,
    firstName: tutor.firstName,
    fullName: tutor.fullName,
    name: `SAT ${length.label} with ${tutor.firstName}`,
    description: descriptionFor(tutor.firstName, length.minutesLabel, tutor.hourlyCents),
    durationHours: length.durationHours,
    totalPriceCents: priceForHourly(tutor.hourlyCents, length.durationHours),
    effectiveHourlyRateCents: tutor.hourlyCents,
  })),
  {
    slug: `sat-${tutor.key}-5`,
    tutorKey: tutor.key,
    firstName: tutor.firstName,
    fullName: tutor.fullName,
    name: `SAT 5 hours with ${tutor.firstName}`,
    description: fivePackDescriptionFor(tutor.firstName, tutor.hourlyCents),
    durationHours: SAT_FIVE_PACK_HOURS,
    totalPriceCents: tutor.hourlyCents * SAT_FIVE_PACK_HOURS,
    effectiveHourlyRateCents: tutor.hourlyCents,
  },
  {
    slug: `sat-${tutor.key}-10`,
    tutorKey: tutor.key,
    firstName: tutor.firstName,
    fullName: tutor.fullName,
    name: `SAT 10-session package with ${tutor.firstName}`,
    description: packageDescriptionFor(tutor.firstName, tutor.hourlyCents),
    durationHours: SAT_BUNDLE_HOURS,
    totalPriceCents: satBundlePriceCents(tutor.hourlyCents),
    effectiveHourlyRateCents: satBundleHourlyCents(tutor.hourlyCents),
  },
]);

export const SAT_TUTOR_PRODUCT_SLUGS = SAT_TUTOR_PRODUCTS.map((product) => product.slug);
export const SAT_TUTOR_CREDIT_SLUGS = [...SAT_TUTOR_PRODUCT_SLUGS, ...SAT_RETIRED_LENGTH_SLUGS];

const PRODUCT_BY_SLUG = new Map(SAT_TUTOR_PRODUCTS.map((product) => [product.slug, product]));

export type MichelleIdentity = {
  clerkUserId?: string | null;
  email?: string | null;
};

export function isMichelleMakaremUser(user: MichelleIdentity | null | undefined): boolean {
  if (!user) return false;
  if (user.clerkUserId === MICHELLE_MAKAREM_CLERK_USER_ID) return true;
  const email = user.email?.trim().toLowerCase() ?? "";
  return email === MICHELLE_MAKAREM_EMAIL;
}

export type SatTutorViewer = MichelleIdentity & { id?: string | null };

/**
 * Eunice and Xavier stay on the shared SAT roster.
 * Victoria is omitted while VICTORIA_BOOKING_ENABLED is false. Her hour-pool rules stay.
 * Nika is bookable for Sophia Sleiman, Michelle Makarem, and Sama's test student.
 * Sophia Lamas is bookable for Michelle Makarem only.
 */
export function canBookSatTutor(
  tutorKey: SatTutorKey,
  user: SatTutorViewer | null | undefined,
): boolean {
  if (tutorKey === "victoria" && !VICTORIA_BOOKING_ENABLED) return false;
  if (tutorKey === "sophia-lamas") return isMichelleMakaremUser(user);
  if (tutorKey !== "nika") return true;
  if (!user) return false;
  if (user.id === SOPHIA_SLEIMAN_SAT_USER_ID) return true;
  if (isSamaPostgradTestStudent(user)) return true;
  return isMichelleMakaremUser(user);
}

export function satTutorKeyForSlug(slug: string): SatTutorKey | null {
  const listed = PRODUCT_BY_SLUG.get(slug)?.tutorKey;
  if (listed) return listed;
  const retired = slug.match(/^sat-(eunice|victoria|xavier|nika|sophia-lamas)-(90|120)$/);
  return retired ? (retired[1] as SatTutorKey) : null;
}

export function satTutorKeyForName(name: string | null | undefined): SatTutorKey | null {
  const normalized = name?.trim().toLowerCase() ?? "";
  return SAT_TUTORS.find((tutor) => tutor.fullName.toLowerCase() === normalized)?.key ?? null;
}

export function satTutorHourSlug(tutorKey: SatTutorKey): string {
  return `sat-${tutorKey}-60`;
}

export function satTutorProductSortKey(slug: string): number {
  const product = PRODUCT_BY_SLUG.get(slug);
  if (!product) return 1_000;
  return SAT_TUTOR_KEYS.indexOf(product.tutorKey) * 10 + product.durationHours;
}

export function isLegacySharedSatSlug(slug: string): boolean {
  return ACCEPTED_SAT_CATALOG_SLUGS.has(slug);
}

export function isStandardSatTutorProduct(product: {
  slug: string;
  active: boolean;
  durationHours: number;
  totalPriceCents: number;
}): boolean {
  const expected = PRODUCT_BY_SLUG.get(product.slug);
  return Boolean(
    expected &&
      product.active &&
      Number(product.durationHours) === expected.durationHours &&
      Number(product.totalPriceCents) === expected.totalPriceCents,
  );
}

export function displayedSatHourlyCents(
  tutorKey: SatTutorKey,
  _user: MichelleIdentity | null | undefined,
): number {
  return SAT_TUTORS.find((tutor) => tutor.key === tutorKey)!.hourlyCents;
}

export function displayedSatPriceCents(
  product: { slug: string; durationHours: number; totalPriceCents: number },
  user: MichelleIdentity | null | undefined,
): number {
  const spec = PRODUCT_BY_SLUG.get(product.slug);
  if (!spec) return Number(product.totalPriceCents);
  const hourly = displayedSatHourlyCents(spec.tutorKey, user);
  if (isSatBundleHours(Number(product.durationHours))) return satBundlePriceCents(hourly);
  return priceForHourly(hourly, Number(product.durationHours));
}

export function displayedSatBookingPriceCents(
  tutorKey: SatTutorKey,
  durationMinutes: number,
  user: MichelleIdentity | null | undefined,
): number {
  return priceForHourly(displayedSatHourlyCents(tutorKey, user), durationMinutes / 60);
}

export function displayedSatDescription(
  product: { slug: string; description: string; durationHours: number },
  user: MichelleIdentity | null | undefined,
): string {
  const spec = PRODUCT_BY_SLUG.get(product.slug);
  if (!spec) return product.description;
  const hourly = displayedSatHourlyCents(spec.tutorKey, user);
  if (isSatBundleHours(Number(product.durationHours))) {
    if (satBundleHourlyCents(hourly) === spec.effectiveHourlyRateCents) return product.description;
    return packageDescriptionFor(spec.firstName, hourly);
  }
  if (Number(product.durationHours) === SAT_FIVE_PACK_HOURS) {
    if (hourly === spec.effectiveHourlyRateCents) return product.description;
    return fivePackDescriptionFor(spec.firstName, hourly);
  }
  if (hourly === spec.effectiveHourlyRateCents) return product.description;
  const length = SAT_LENGTHS.find((item) => item.durationHours === Number(product.durationHours));
  return descriptionFor(spec.firstName, length?.minutesLabel ?? "SAT", hourly);
}

/**
 * Eunice and Victoria always accept the legacy $130 pool. Xavier does only for Michelle.
 * Nika does only for Sophia Sleiman, matched by portal user id, one ledger hour per session hour.
 * Sophia Lamas never does: her hours are bought at $180 and tagged to her.
 */
export function allowsLegacySatPool(
  tutorKey: SatTutorKey,
  user: (MichelleIdentity & { id?: string | null }) | null | undefined,
): boolean {
  if (tutorKey === "sophia-lamas") return false;
  if (tutorKey === "nika") return user?.id === SOPHIA_SLEIMAN_SAT_USER_ID;
  if (tutorKey === "eunice" || tutorKey === "victoria") return true;
  return isMichelleMakaremUser(user);
}

export type SatLedgerEntry = {
  entryType: string;
  hours: unknown;
  productId?: string | null;
};

export function legacySatHours(
  entries: readonly SatLedgerEntry[],
  legacyProductIds: readonly string[],
): number {
  const ids = new Set(legacyProductIds);
  return remainingCreditHours(
    entries.filter((entry) => !entry.productId || ids.has(entry.productId)),
  );
}

export function satSpendableHours(
  entries: readonly SatLedgerEntry[],
  args: {
    tutorProductIds: readonly string[];
    legacyProductIds: readonly string[];
    allowLegacy: boolean;
  },
): number {
  const tutorHours = remainingCreditHoursForProducts(entries, args.tutorProductIds);
  if (!args.allowLegacy) return tutorHours;
  return roundCreditHours(tutorHours + legacySatHours(entries, args.legacyProductIds));
}

const SAT_CREDIT_DISPLAY_ORDER: SatTutorKey[] = ["eunice", "nika", "sophia-lamas", "xavier", "victoria"];

export type SatTutorCreditBalance = {
  tutorKey: SatTutorKey;
  name: string;
  hours: number;
};

/** Tagged remaining hours per tutor, plus leftover untagged/legacy hours so the rows add up to the ledger total. */
export function satTutorCreditBalances(
  entries: readonly SatLedgerEntry[],
  products: ReadonlyArray<{ id: string; slug: string }>,
  remainingHours: number,
): { tutorBalances: SatTutorCreditBalance[]; unassignedHours: number } {
  const hoursByTutor = new Map<SatTutorKey, number>();
  for (const tutorKey of SAT_TUTOR_KEYS) {
    const productIds = products
      .filter((product) => satTutorKeyForSlug(product.slug) === tutorKey)
      .map((product) => product.id);
    hoursByTutor.set(tutorKey, remainingCreditHoursForProducts(entries, productIds));
  }
  const taggedHours = roundCreditHours(
    [...hoursByTutor.values()].reduce((total, hours) => total + hours, 0),
  );
  const tutorBalances = SAT_CREDIT_DISPLAY_ORDER.flatMap((tutorKey) => {
    const hours = hoursByTutor.get(tutorKey) ?? 0;
    if (tutorKey === "victoria" && hours <= 0) return [];
    const spec = SAT_TUTORS.find((tutor) => tutor.key === tutorKey);
    return [{ tutorKey, name: spec?.firstName ?? tutorKey, hours }];
  });
  return {
    tutorBalances,
    unassignedHours: roundCreditHours(Math.max(0, remainingHours - taggedHours)),
  };
}

export type SatDebit = { productId: string | null; hours: number };

export function satDebitPlan(
  entries: readonly SatLedgerEntry[],
  args: {
    requiredHours: number;
    tutorProductIds: readonly string[];
    legacyProductIds: readonly string[];
    tutorHourProductId: string | null;
    allowLegacy: boolean;
  },
): { ok: true; debits: SatDebit[] } | { ok: false } {
  const required = roundCreditHours(args.requiredHours);
  if (required <= 0) return { ok: false };
  const tutorHours = remainingCreditHoursForProducts(entries, args.tutorProductIds);
  const legacyHours = args.allowLegacy ? legacySatHours(entries, args.legacyProductIds) : 0;
  if (roundCreditHours(tutorHours + legacyHours) + 1e-9 < required) return { ok: false };
  const fromTutor = roundCreditHours(Math.min(tutorHours, required));
  const fromLegacy = roundCreditHours(required - fromTutor);
  const debits: SatDebit[] = [];
  if (fromTutor > 0) {
    if (!args.tutorHourProductId) return { ok: false };
    debits.push({ productId: args.tutorHourProductId, hours: fromTutor });
  }
  if (fromLegacy > 0) debits.push({ productId: null, hours: fromLegacy });
  if (debits.length === 0) return { ok: false };
  return { ok: true, debits };
}

export type AdminSatPreviewOffer = {
  slug: string;
  name: string;
  description: string;
  priceCents: number;
  durationHours: number;
  durationMinutes: 60;
};

/** Administrator preview is locked to 60-minute offers. Prices follow the viewed client. */
export function previewOffersFromSatTutorProducts(
  products: Array<{
    slug: string;
    name: string;
    description: string;
    active: boolean;
    durationHours: number;
    totalPriceCents: number;
  }>,
  user: MichelleIdentity | null | undefined,
): AdminSatPreviewOffer[] {
  return products
    .filter((product) => {
      const tutorKey = satTutorKeyForSlug(product.slug);
      if (!tutorKey || !isStandardSatTutorProduct(product) || Number(product.durationHours) !== 1) {
        return false;
      }
      // Victoria is off every preview while VICTORIA_BOOKING_ENABLED is false.
      // When it is on, only Sophia's preview shows her $130 hour.
      if (tutorKey === "victoria") {
        return VICTORIA_BOOKING_ENABLED && user?.id === SOPHIA_SLEIMAN_SAT_USER_ID;
      }
      return canBookSatTutor(tutorKey, user);
    })
    .slice()
    .sort((left, right) => satTutorProductSortKey(left.slug) - satTutorProductSortKey(right.slug))
    .map((product) => ({
      slug: product.slug,
      name: product.name,
      description: displayedSatDescription(product, user),
      priceCents: displayedSatPriceCents(product, user),
      durationHours: 1,
      durationMinutes: 60 as const,
    }));
}
