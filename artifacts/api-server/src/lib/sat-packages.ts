/**
 * 10-session SAT packages. Prices are always computed from canonical tutor
 * hourly rates with a 10% bundle discount. Client-supplied totals are ignored.
 */

import {
  SAT_BUNDLE_HOURS,
  SAT_TUTOR_KEYS,
  SAT_TUTOR_PRODUCTS,
  canBookSatTutor,
  displayedSatHourlyCents,
  satBundleHourlyCents,
  satTutorHourSlug,
  type SatTutorKey,
  type SatTutorViewer,
} from "./sat-tutor-pricing.ts";

export const SAT_CUSTOM_PACKAGE_SLUG = "sat-custom-10";

export type SatPackageAllocationInput = {
  tutorKey: string;
  hours: number;
};

export type SatPackageAllocation = {
  tutorKey: SatTutorKey;
  hours: number;
  hourSlug: string;
  hourlyCents: number;
  bundleHourlyCents: number;
};

export type SatPackageQuote = {
  allocations: SatPackageAllocation[];
  durationHours: number;
  regularPriceCents: number;
  packagePriceCents: number;
  savingsCents: number;
};

export type SatHybridPackageSpec = {
  slug: string;
  name: string;
  description: string;
  allocations: Array<{ tutorKey: SatTutorKey; hours: number }>;
  durationHours: number;
  regularPriceCents: number;
  totalPriceCents: number;
  effectiveHourlyRateCents: number;
};

function tutorFirstName(tutorKey: SatTutorKey): string {
  if (tutorKey === "sophia-lamas") return "Sophia";
  if (tutorKey === "eunice") return "Eunice";
  if (tutorKey === "xavier") return "Xavier";
  if (tutorKey === "nika") return "Nika";
  return "Victoria";
}

export function isSatTutorKey(value: string): value is SatTutorKey {
  return (SAT_TUTOR_KEYS as readonly string[]).includes(value);
}

export function quoteSatPackageAllocations(
  rawAllocations: readonly SatPackageAllocationInput[],
  user: SatTutorViewer | null | undefined,
  options?: { enforceVisibility?: boolean },
): SatPackageQuote {
  if (!Array.isArray(rawAllocations) || rawAllocations.length === 0) {
    throw new Error("Choose how many sessions you'd like with each tutor.");
  }
  const seen = new Set<string>();
  const allocations: SatPackageAllocation[] = [];
  for (const raw of rawAllocations) {
    const tutorKey = String(raw?.tutorKey ?? "").trim();
    const hours = Number(raw?.hours);
    if (!isSatTutorKey(tutorKey)) {
      throw new Error("Choose a bookable SAT tutor.");
    }
    if (!Number.isInteger(hours) || hours <= 0) {
      throw new Error("Each tutor needs a whole number of sessions.");
    }
    if (seen.has(tutorKey)) {
      throw new Error("Choose each tutor only once.");
    }
    if (options?.enforceVisibility !== false && !canBookSatTutor(tutorKey, user)) {
      throw new Error("That tutor is not available for this account.");
    }
    seen.add(tutorKey);
    const hourlyCents = displayedSatHourlyCents(tutorKey, user);
    allocations.push({
      tutorKey,
      hours,
      hourSlug: satTutorHourSlug(tutorKey),
      hourlyCents,
      bundleHourlyCents: satBundleHourlyCents(hourlyCents),
    });
  }
  const durationHours = allocations.reduce((total, item) => total + item.hours, 0);
  if (durationHours !== SAT_BUNDLE_HOURS) {
    throw new Error("A package must add up to 10 sessions.");
  }
  const regularPriceCents = allocations.reduce(
    (total, item) => total + item.hourlyCents * item.hours,
    0,
  );
  const packagePriceCents = allocations.reduce(
    (total, item) => total + item.bundleHourlyCents * item.hours,
    0,
  );
  return {
    allocations,
    durationHours,
    regularPriceCents,
    packagePriceCents,
    savingsCents: regularPriceCents - packagePriceCents,
  };
}

export function quoteCustomSatPackage(
  rawAllocations: readonly SatPackageAllocationInput[],
  user: SatTutorViewer | null | undefined,
): SatPackageQuote {
  if (!Array.isArray(rawAllocations) || rawAllocations.length !== 2) {
    throw new Error("Choose two tutors and how many sessions you'd like with each.");
  }
  return quoteSatPackageAllocations(rawAllocations, user);
}

function hybridSpec(
  slug: string,
  allocations: Array<{ tutorKey: SatTutorKey; hours: number }>,
): SatHybridPackageSpec {
  const quote = quoteSatPackageAllocations(allocations, null, { enforceVisibility: false });
  const label = allocations
    .map((item) => `${item.hours} ${tutorFirstName(item.tutorKey)}`)
    .join(" + ");
  return {
    slug,
    name: `Complete SAT (${label})`,
    description: `Ten prepaid SAT sessions: ${label}. Save 10% with this hybrid package.`,
    allocations,
    durationHours: SAT_BUNDLE_HOURS,
    regularPriceCents: quote.regularPriceCents,
    totalPriceCents: quote.packagePriceCents,
    effectiveHourlyRateCents: Math.round(quote.packagePriceCents / SAT_BUNDLE_HOURS),
  };
}

export const SAT_HYBRID_PACKAGES: SatHybridPackageSpec[] = [
  hybridSpec("sat-complete-xavier-sophia-10", [
    { tutorKey: "xavier", hours: 6 },
    { tutorKey: "sophia-lamas", hours: 4 },
  ]),
  hybridSpec("sat-complete-xavier-eunice-10", [
    { tutorKey: "xavier", hours: 6 },
    { tutorKey: "eunice", hours: 4 },
  ]),
];

export const SAT_CUSTOM_PACKAGE_PRODUCT = {
  slug: SAT_CUSTOM_PACKAGE_SLUG,
  name: "Custom SAT 10-session package",
  description:
    "Ten prepaid SAT sessions split across two tutors. Save 10% with this custom package.",
  durationHours: SAT_BUNDLE_HOURS,
  totalPriceCents: 0,
  effectiveHourlyRateCents: 0,
};

export const SAT_PACKAGE_PRODUCTS = [...SAT_HYBRID_PACKAGES, SAT_CUSTOM_PACKAGE_PRODUCT];
export const SAT_PACKAGE_PRODUCT_SLUGS = SAT_PACKAGE_PRODUCTS.map((product) => product.slug);

export type SatStoredCatalogProduct = {
  slug: string;
  name: string;
  description: string;
  durationHours: unknown;
  totalPriceCents: number;
  effectiveHourlyRateCents: number;
};

export type SatCatalogAlignment = {
  name: string;
  description: string;
  durationHours: number;
  totalPriceCents: number;
  effectiveHourlyRateCents: number;
  clearStripeIds: boolean;
};

const CANONICAL_SAT_CATALOG = new Map(
  [...SAT_TUTOR_PRODUCTS, ...SAT_PACKAGE_PRODUCTS].map((product) => [product.slug, product]),
);

/** Align a stored SAT catalog row to the current published rate. Historical payments stay unchanged. */
export function satStoredCatalogAlignment(
  product: SatStoredCatalogProduct,
): SatCatalogAlignment | null {
  const canonical = CANONICAL_SAT_CATALOG.get(product.slug);
  if (!canonical) return null;
  const durationHours = Number(product.durationHours);
  const priceChanged = Number(product.totalPriceCents) !== canonical.totalPriceCents;
  const matches =
    product.name === canonical.name &&
    product.description === canonical.description &&
    durationHours === canonical.durationHours &&
    !priceChanged &&
    Number(product.effectiveHourlyRateCents) === canonical.effectiveHourlyRateCents;
  if (matches) return null;
  return {
    name: canonical.name,
    description: canonical.description,
    durationHours: canonical.durationHours,
    totalPriceCents: canonical.totalPriceCents,
    effectiveHourlyRateCents: canonical.effectiveHourlyRateCents,
    clearStripeIds: priceChanged,
  };
}

const HYBRID_BY_SLUG = new Map(SAT_HYBRID_PACKAGES.map((product) => [product.slug, product]));

export function satHybridPackageForSlug(slug: string): SatHybridPackageSpec | null {
  return HYBRID_BY_SLUG.get(slug) ?? null;
}

export function isSatHybridPackageSlug(slug: string): boolean {
  return HYBRID_BY_SLUG.has(slug);
}

export function isSatCustomPackageSlug(slug: string): boolean {
  return slug === SAT_CUSTOM_PACKAGE_SLUG;
}

export function isSatPackageCheckoutSlug(slug: string): boolean {
  return isSatHybridPackageSlug(slug) || isSatCustomPackageSlug(slug);
}

export function canBuySatHybridPackage(
  slug: string,
  user: SatTutorViewer | null | undefined,
): boolean {
  const hybrid = satHybridPackageForSlug(slug);
  if (!hybrid) return false;
  return hybrid.allocations.every((item) => canBookSatTutor(item.tutorKey, user));
}

export function displayedHybridPackagePriceCents(
  slug: string,
  user: SatTutorViewer | null | undefined,
): number {
  const hybrid = satHybridPackageForSlug(slug);
  if (!hybrid) return 0;
  return quoteSatPackageAllocations(hybrid.allocations, user).packagePriceCents;
}

export function packageAllocationsFromMetadata(metadata: unknown): SatPackageAllocationInput[] | null {
  if (!metadata || typeof metadata !== "object") return null;
  const raw = (metadata as { packageAllocations?: unknown }).packageAllocations;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const tutorKey = String((item as { tutorKey?: unknown }).tutorKey ?? "");
      const hours = Number((item as { hours?: unknown }).hours);
      if (!tutorKey || !Number.isFinite(hours)) return null;
      return { tutorKey, hours };
    })
    .filter((item): item is SatPackageAllocationInput => Boolean(item));
}

export function compactPackageAllocations(
  allocations: readonly SatPackageAllocation[],
): Array<{ tutorKey: SatTutorKey; hours: number; hourSlug: string }> {
  return allocations.map((item) => ({
    tutorKey: item.tutorKey,
    hours: item.hours,
    hourSlug: item.hourSlug,
  }));
}

export function fulfillmentAllocationsFromMetadata(
  metadata: unknown,
  products: Array<{ id: string; slug: string }>,
): Array<{ tutorKey: string; hours: number; productId: string }> {
  const raw = packageAllocationsFromMetadata(metadata);
  if (!raw) return [];
  return raw.flatMap((item) => {
    if (!isSatTutorKey(item.tutorKey)) return [];
    const slug =
      typeof (item as { hourSlug?: unknown }).hourSlug === "string"
        ? String((item as { hourSlug?: unknown }).hourSlug)
        : satTutorHourSlug(item.tutorKey);
    const product = products.find((row) => row.slug === slug);
    if (!product) return [];
    return [{ tutorKey: item.tutorKey, hours: item.hours, productId: product.id }];
  });
}

export function customPackageAllocationsFromBody(body: Record<string, unknown>): SatPackageAllocationInput[] | null {
  const custom = body.customPackage;
  if (!custom || typeof custom !== "object") return null;
  const allocations = (custom as { allocations?: unknown }).allocations;
  if (!Array.isArray(allocations)) return null;
  return allocations.map((item) => ({
    tutorKey: String((item as { tutorKey?: unknown })?.tutorKey ?? ""),
    hours: Number((item as { hours?: unknown })?.hours),
  }));
}
