export const PORTAL_HOME_HREF = "/portal";
export const PORTAL_BOOKING_SECTION_ID = "booking-schedule";
/** Client portal homepage booking calendar (same section as the public book-SAT flow). */
export const PORTAL_SAT_HREF = `${PORTAL_HOME_HREF}#${PORTAL_BOOKING_SECTION_ID}`;
export const PORTAL_SAT_PURCHASE_HREF = "/portal/sat";
/** Client SAT pages use this to open Change time on the prepaid booking card. */
export const PORTAL_BEGIN_RESCHEDULE_EVENT = "aa-portal-begin-reschedule";
/** Opens the nested Book a tutor area before Change time scrolls to the calendar. */
export const PORTAL_OPEN_BOOK_TUTOR_EVENT = "aa-portal-open-book-tutor";
export const PORTAL_SAT_BOOK_LABEL = "Book sessions";
export const PORTAL_COLLEGE_CONSULTING_BOOK_LABEL = "Book College Consulting";
export const PORTAL_SAT_PURCHASE_LABEL = "Purchase SAT hours";
export const PORTAL_SAT_TUTOR_HREF = "/tutor";
export const PORTAL_SAT_TUTOR_DENIED_TITLE = "SAT booking is for students";
export const PORTAL_SAT_TUTOR_DENIED_BODY =
  "Tutors do not purchase or book SAT credits. Open the tutor workspace to teach and review assigned sessions.";

/** In-portal SAT buy/book is student/client commerce only. */
export function canPurchaseOrBookSatCredits(
  role: string | null | undefined,
): boolean {
  return role === "student";
}

export const NEEL_DHARNI_USER_ID = "6f4c2a80-1b7e-4d3a-9c55-0e8a7b2d4f19";
/** Sophia Sleiman. SAT booking stays on this account; College Consulting stays on Neel's. */
export const SOPHIA_SLEIMAN_SAT_USER_ID = "bf530aa6-faaa-43df-b3cf-140026f3313e";

/** Sama's test student. The server flag opens College Consulting; SAT stays at ?flow=sat. */
export const SAMA_POSTGRAD_TEST_EMAIL = "samapostgrad@gmail.com";

export function isSamaPostgradTestEmail(email: string | null | undefined): boolean {
  return email?.trim().toLowerCase() === SAMA_POSTGRAD_TEST_EMAIL;
}

export function showsSelfServeCollegeConsulting(credits?: {
  selfServeCollegeConsulting?: boolean | null;
} | null): boolean {
  return credits?.selfServeCollegeConsulting === true;
}

/** Neel's portal is College Consulting even when a dashboard payload omits the flag. */
export function showsCollegeConsultingAccount(input: {
  userId?: string | null;
  credits?: { selfServeCollegeConsulting?: boolean | null } | null;
}): boolean {
  return (
    showsSelfServeCollegeConsulting(input.credits) || input.userId === NEEL_DHARNI_USER_ID
  );
}

/** Stripe book/pay chrome. Missing credits fail closed so off-platform clients never flash a CTA. */
export function showsSelfServeSatCommerce(credits?: {
  selfServeSatBooking?: boolean | null;
  twelveSessionPlan?: boolean | null;
  selfServeCollegeConsulting?: boolean | null;
} | null): boolean {
  if (!credits) return false;
  return credits.selfServeSatBooking === true && !isOffPlatformProgramClient(credits);
}

export function canSeePortalSatNav(
  role: string | null | undefined,
  credits?: {
    selfServeSatBooking?: boolean | null;
    twelveSessionPlan?: boolean | null;
    selfServeCollegeConsulting?: boolean | null;
  } | null,
): boolean {
  return (
    canPurchaseOrBookSatCredits(role) &&
    (showsSelfServeSatCommerce(credits) || showsSelfServeCollegeConsulting(credits))
  );
}

/** Taito and other program clients pay outside Stripe and already have scheduled meetings. */
export function isOffPlatformProgramClient(credits?: {
  selfServeSatBooking?: boolean | null;
  twelveSessionPlan?: boolean | null;
  selfServeCollegeConsulting?: boolean | null;
} | null): boolean {
  if (!credits) return false;
  if (showsSelfServeCollegeConsulting(credits)) return false;
  return credits.selfServeSatBooking === false || credits.twelveSessionPlan === true;
}

/** SAT payment/receipts chrome is for in-portal Stripe clients, not off-platform payers such as Taito. */
export function shouldShowSatPaymentReceipts(credits?: {
  selfServeSatBooking?: boolean | null;
  twelveSessionPlan?: boolean | null;
} | null): boolean {
  return !isOffPlatformProgramClient(credits);
}

export function portalPathname(location: string): string {
  return location.split(/[?#]/)[0] || "/";
}

export function isPortalHomePath(location: string): boolean {
  const path = portalPathname(location);
  return path === PORTAL_HOME_HREF || path === "/portal/curriculum";
}

export function scrollToPortalBooking(): boolean {
  const node = document.getElementById(PORTAL_BOOKING_SECTION_ID);
  if (!node) return false;
  // Press to Book and any nested details start collapsed; open every ancestor first.
  let current: HTMLElement | null = node;
  while (current) {
    if (current instanceof HTMLDetailsElement && !current.open) {
      current.open = true;
      current.dispatchEvent(new Event("toggle"));
    }
    current = current.parentElement;
  }
  window.dispatchEvent(new Event(PORTAL_OPEN_BOOK_TUTOR_EVENT));
  node.scrollIntoView({ behavior: "smooth", block: "start" });
  return true;
}

export function goToPortalBooking(input: {
  location: string;
  setLocation: (href: string) => void;
}): void {
  if (typeof window !== "undefined") {
    const url = new URL(window.location.href);
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}#${PORTAL_BOOKING_SECTION_ID}`,
    );
  }
  if (!isPortalHomePath(input.location)) {
    input.setLocation(PORTAL_HOME_HREF);
  }
  const delay = isPortalHomePath(input.location) ? 50 : 250;
  window.setTimeout(() => {
    if (!scrollToPortalBooking()) {
      input.setLocation(PORTAL_SAT_PURCHASE_HREF);
    }
  }, delay);
}
