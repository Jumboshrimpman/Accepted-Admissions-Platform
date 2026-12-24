import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetCurrentUserQueryKey,
  getGetDashboardQueryKey,
  useCreatePaymentCheckout,
  useGetCurrentUser,
  useGetDashboard,
} from "@workspace/api-client-react";
import { CheckCircle2, ChevronDown, RotateCcw, WalletCards } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { BookingCard } from "@/pages/portal/booking-card";
import { EssayEditingOffer, EssayRequestsPanel, isEssayProductSlug } from "@/components/essay-editing-panel";
import { portalCheckoutCopy } from "@/lib/consulting-tutor-display";
import { satTutorSpecialtyTags } from "@/lib/sat-tutor-tags";
import {
  PORTAL_BEGIN_RESCHEDULE_EVENT,
  PORTAL_BOOKING_SECTION_ID,
  PORTAL_OPEN_BOOK_TUTOR_EVENT,
  PORTAL_SAT_PURCHASE_HREF,
  PORTAL_SAT_TUTOR_DENIED_BODY,
  PORTAL_SAT_TUTOR_DENIED_TITLE,
  PORTAL_SAT_TUTOR_HREF,
  canPurchaseOrBookSatCredits,
  isOffPlatformProgramClient,
  isSamaPostgradTestEmail,
  scrollToPortalBooking,
  showsCollegeConsultingAccount,
  showsSelfServeSatCommerce,
  SOPHIA_SLEIMAN_SAT_USER_ID,
} from "@/lib/portal-sat";
import { CollapsibleBookingSection } from "@/components/collapsible-booking-section";
import {
  type PaymentCreditBanner,
  paymentCreditBannerCopy,
  paymentCreditBannerState,
  asCreditHours,
  formatPrepaidCreditCount,
} from "@/lib/portal-sat-payment";
import { isLiveListedSession } from "@/lib/quiz-content";
import { SessionListDisclosure } from "@/components/session-list-disclosure";
import {
  canCancelOrRescheduleSession,
  collapsedListedSessions,
  formatSessionDateTime,
  optionalClientTimezone,
  uniqueListedSessions,
  withDisplayTimezone,
} from "@/lib/session-display";

type Product = {
  id: string;
  slug: string;
  name: string;
  description: string;
  durationHours: number;
  totalPriceCents: number;
  effectiveHourlyRateCents: number;
};

type WiseCheckoutResult = {
  orderId: string;
  referenceCode: string;
  amountCents: number;
  durationHours: number;
  productName: string;
  instructions: string;
  payeeEmail: string;
};

const SAT_TUTOR_SLUG = /^sat-(eunice|victoria|xavier|nika|sophia-lamas)-(60|5|10)$/;
const SAT_HYBRID_SLUG = /^sat-complete-/;

type PackageAllocation = { tutorKey: string; hours: number };

function bundleHourlyCents(hourlyCents: number): number {
  return Math.round(hourlyCents * 0.9);
}

function customPackageQuote(
  products: Product[],
  allocations: PackageAllocation[],
): { regularPriceCents: number; packagePriceCents: number; savingsCents: number } | null {
  if (allocations.length !== 2) return null;
  let regularPriceCents = 0;
  let packagePriceCents = 0;
  for (const allocation of allocations) {
    const hour = products.find((product) => product.slug === `sat-${allocation.tutorKey}-60`);
    if (!hour || !Number.isInteger(allocation.hours) || allocation.hours <= 0) return null;
    regularPriceCents += hour.effectiveHourlyRateCents * allocation.hours;
    packagePriceCents += bundleHourlyCents(hour.effectiveHourlyRateCents) * allocation.hours;
  }
  if (allocations[0]!.hours + allocations[1]!.hours !== 10) return null;
  if (allocations[0]!.tutorKey === allocations[1]!.tutorKey) return null;
  return {
    regularPriceCents,
    packagePriceCents,
    savingsCents: regularPriceCents - packagePriceCents,
  };
}

function satTutorKeyFromSlug(slug: string): string | null {
  return slug.match(SAT_TUTOR_SLUG)?.[1] ?? null;
}

function satOfferKind(product: Product): "single" | "five" | "package" | "length" {
  if (product.durationHours === 10 || product.slug.endsWith("-10")) return "package";
  if (product.durationHours === 5 || product.slug.endsWith("-5")) return "five";
  if (product.durationHours === 1 || product.slug.endsWith("-60")) return "single";
  return "length";
}

function stripeCardCheckoutTotalCents(subtotalCents: number): number {
  if (subtotalCents <= 0) return 0;
  return Math.ceil((subtotalCents + 30) / (1 - 0.029));
}

function formatUsdExact(cents: number): string {
  return (cents / 100).toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function WiseMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
      <path d="M4.2 7.2h3.1l2.1 6.4 2.2-6.4h2.7l2.2 6.4 2.1-6.4h3.1L17.4 18h-3.2l-2.2-6.3L9.8 18H6.6L4.2 7.2Z" />
    </svg>
  );
}

function CheckoutFeeCompare({ subtotalCents, testId }: { subtotalCents: number; testId: string }) {
  const stripeTotal = stripeCardCheckoutTotalCents(subtotalCents);
  const fee = stripeTotal - subtotalCents;
  return (
    <div className="mt-3 grid gap-2 rounded-lg bg-muted/50 p-3 text-sm" data-testid={testId}>
      <p>
        <span className="font-medium">Wise:</span> {formatUsd(subtotalCents)}
        <span className="text-muted-foreground"> · $0 fees · No additional checkout fees</span>
      </p>
      <p>
        <span className="font-medium">Card (Stripe):</span> {formatUsd(subtotalCents)} + {formatUsdExact(fee)} fee
        {" · "}
        {formatUsdExact(stripeTotal)} total
      </p>
    </div>
  );
}

function WisePayLabel({ busy }: { busy: boolean }) {
  return (
    <span className="inline-flex items-center justify-center gap-2">
      <WiseMark />
      {busy ? "Creating Wise order…" : "Pay with Wise · $0 fees"}
    </span>
  );
}

function SpecialtyTags({
  tutorKey,
  testId,
  className = "mt-2 flex flex-wrap gap-1.5",
}: {
  tutorKey: string;
  testId: string;
  className?: string;
}) {
  const tags = satTutorSpecialtyTags(tutorKey);
  if (tags.length === 0) return null;
  return (
    <div className={className} data-testid={testId}>
      {tags.map((tag) => (
        <Badge key={tag} variant="outline" className="rounded-full text-xs">
          {tag}
        </Badge>
      ))}
    </div>
  );
}

function CollapsiblePurchaseSection({
  testId,
  title,
  subtitle,
  tutorKey,
  hourlyRateCents,
  openOnBookTutorJump = false,
  children,
}: {
  testId: string;
  title: string;
  subtitle?: string;
  tutorKey?: string | null;
  hourlyRateCents?: number | null;
  openOnBookTutorJump?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!openOnBookTutorJump) return;
    const openSection = () => setOpen(true);
    window.addEventListener(PORTAL_OPEN_BOOK_TUTOR_EVENT, openSection);
    return () => window.removeEventListener(PORTAL_OPEN_BOOK_TUTOR_EVENT, openSection);
  }, [openOnBookTutorJump]);
  return (
    <section className="rounded-2xl border bg-card" data-testid={testId}>
      <button
        type="button"
        className="flex w-full items-start justify-between gap-3 px-4 py-4 text-left sm:px-5"
        aria-expanded={open}
        data-testid={`${testId}-toggle`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{title}</span>
            {hourlyRateCents ? (
              <span className="text-sm font-medium text-muted-foreground">
                {formatUsd(hourlyRateCents)}/hr
              </span>
            ) : null}
          </span>
          {tutorKey ? (
            <SpecialtyTags
              tutorKey={tutorKey}
              testId={`${testId}-tags`}
              className="mt-2 flex flex-wrap gap-1.5"
            />
          ) : null}
          {subtitle ? <span className="mt-1 block text-sm text-muted-foreground">{subtitle}</span> : null}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium">
          {open ? "Hide" : "Show"}
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      <div className="border-t px-4 py-4 sm:px-5" hidden={!open} data-testid={`${testId}-panel`}>
        {children}
      </div>
    </section>
  );
}

function satOfferTitle(product: Product): string {
  if (!satTutorKeyFromSlug(product.slug)) return portalCheckoutCopy(product.name);
  const kind = satOfferKind(product);
  if (kind === "package") return "10-Session Package (Save 10%)";
  if (kind === "five") return "5-Hour Pack";
  if (kind === "single") return "Single Session";
  return portalCheckoutCopy(product.name);
}

function formatUsd(cents: number): string {
  return (cents / 100).toLocaleString(undefined, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function apiPath(path: string): string {
  return `${basePath}${path}`;
}

const CREDIT_POLL_MS = 2_000;
const CREDIT_POLL_TIMEOUT_MS = 16_000;

export default function PortalSat() {
  const [location, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const dashboard = useGetDashboard();
  const checkout = useCreatePaymentCheckout();
  const { data: currentUser, isLoading: userLoading } = useGetCurrentUser({
    query: { queryKey: getGetCurrentUserQueryKey(), retry: false },
  });
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productError, setProductError] = useState(false);
  const [checkoutProductId, setCheckoutProductId] = useState("");
  const [checkoutMessage, setCheckoutMessage] = useState("");
  const [wiseBusyProductId, setWiseBusyProductId] = useState("");
  const [wiseOrder, setWiseOrder] = useState<WiseCheckoutResult | null>(null);
  const [wiseCheckMessage, setWiseCheckMessage] = useState("");
  const [wiseChecking, setWiseChecking] = useState(false);
  const [customTutorOne, setCustomTutorOne] = useState("");
  const [customTutorTwo, setCustomTutorTwo] = useState("");
  const [customHoursOne, setCustomHoursOne] = useState("6");
  const [customHoursTwo, setCustomHoursTwo] = useState("4");
  const [awaitingWebhook, setAwaitingWebhook] = useState(false);
  const [showPaymentCanceled, setShowPaymentCanceled] = useState(false);
  const [baselineHours, setBaselineHours] = useState<number | null>(null);
  const [baselinePurchasedHours, setBaselinePurchasedHours] = useState<number | null>(null);
  const [ledgerHours, setLedgerHours] = useState<number | null>(null);
  const [ledgerPurchasedHours, setLedgerPurchasedHours] = useState<number | null>(null);
  const [ledgerUsedHours, setLedgerUsedHours] = useState<number | null>(null);
  const [creditPollTimedOut, setCreditPollTimedOut] = useState(false);
  const [reconcilingPayment, setReconcilingPayment] = useState(false);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const query = location.includes("?") ? location.slice(location.indexOf("?") + 1) : "";
  const flow = new URLSearchParams(query).get("flow");
  const samaTrial = isSamaPostgradTestEmail(currentUser?.email ?? dashboard.data?.user?.email);
  const accountConsulting = showsCollegeConsultingAccount({
    userId: dashboard.data?.user?.id ?? currentUser?.id,
    credits: dashboard.data?.credits,
  });
  const collegeConsulting =
    !(samaTrial && flow === "sat") && (accountConsulting || (samaTrial && flow === "consulting"));

  useEffect(() => {
    const query = location.includes("?") ? location.slice(location.indexOf("?") + 1) : "";
    const params = new URLSearchParams(query);
    const payment = params.get("payment");
    if (payment === "success") {
      setAwaitingWebhook(true);
      setCreditPollTimedOut(false);
    }
    if (payment === "canceled") setShowPaymentCanceled(true);
    if (!payment) return;
    params.delete("payment");
    const nextQuery = params.toString();
    setLocation(nextQuery ? `${PORTAL_SAT_PURCHASE_HREF}?${nextQuery}` : PORTAL_SAT_PURCHASE_HREF, { replace: true });
  }, [location, setLocation]);

  useEffect(() => {
    if (userLoading || dashboard.isLoading) return;
    if (typeof window === "undefined") return;
    if (window.location.hash !== `#${PORTAL_BOOKING_SECTION_ID}`) return;
    const timer = window.setTimeout(() => {
      scrollToPortalBooking();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [dashboard.isLoading, userLoading]);

  useEffect(() => {
    if (userLoading || dashboard.isLoading) return;
    let cancelled = false;
    setLoadingProducts(true);
    setProductError(false);
    const productPath = collegeConsulting
      ? "/api/public/products?service=college-consulting"
      : "/api/public/products";
    fetch(apiPath(productPath))
      .then((response) => {
        if (!response.ok) throw new Error("products");
        return response.json() as Promise<unknown>;
      })
      .then((nextProducts) => {
        if (!Array.isArray(nextProducts)) throw new Error("products");
        if (cancelled) return;
        setProducts(
          nextProducts.filter((product): product is Product => {
            if (!product || typeof product !== "object") return false;
            const candidate = product as Record<string, unknown>;
            return (
              typeof candidate.id === "string" &&
              typeof candidate.slug === "string" &&
              candidate.slug !== "test-sat-hour" &&
              typeof candidate.name === "string" &&
              candidate.name.toLowerCase() !== "test" &&
              typeof candidate.description === "string" &&
              typeof candidate.durationHours === "number" &&
              typeof candidate.totalPriceCents === "number"
            );
          }),
        );
      })
      .catch(() => {
        if (!cancelled) setProductError(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingProducts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [collegeConsulting, dashboard.isLoading, userLoading]);

  useEffect(() => {
    if (!awaitingWebhook || dashboard.isLoading || !dashboard.data || baselineHours !== null) return;
    setBaselineHours(asCreditHours(dashboard.data.credits.remainingHours));
    setBaselinePurchasedHours(asCreditHours(dashboard.data.credits.purchasedHours));
  }, [awaitingWebhook, baselineHours, dashboard.data, dashboard.isLoading]);

  useEffect(() => {
    if (!awaitingWebhook || baselineHours === null || baselinePurchasedHours === null || creditPollTimedOut) {
      return;
    }
    let cancelled = false;
    let timer = 0;
    const started = Date.now();
    const applyLedger = (data: {
      remainingHours?: number | string;
      purchasedHours?: number | string;
      usedHours?: number | string;
    }) => {
      const remaining = asCreditHours(data.remainingHours);
      if (remaining === null) return false;
      setLedgerHours(remaining);
      const purchased = asCreditHours(data.purchasedHours);
      if (purchased !== null) setLedgerPurchasedHours(purchased);
      const used = asCreditHours(data.usedHours);
      if (used !== null) setLedgerUsedHours(used);
      queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
      return (
        paymentCreditBannerState({
          remainingHours: remaining,
          baselineHours,
          timedOut: false,
          purchasedHours: purchased ?? undefined,
          baselinePurchasedHours,
        }) === "granted"
      );
    };
    const tick = (reconcileFirst = false) => {
      const load = async () => {
        if (reconcileFirst) {
          await fetch(apiPath("/api/payments/reconcile-checkout"), { method: "POST" }).catch(
            () => undefined,
          );
        }
        const response = await fetch(
          apiPath(collegeConsulting ? "/api/credits?service=college-consulting" : "/api/credits"),
        );
        if (!response.ok) throw new Error("credits");
        return response.json() as Promise<{
          remainingHours?: number;
          purchasedHours?: number;
          usedHours?: number;
        }>;
      };
      load()
        .then((data) => {
          if (cancelled) return;
          if (applyLedger(data)) return;
          if (Date.now() - started >= CREDIT_POLL_TIMEOUT_MS) {
            if (!reconcileFirst) {
              tick(true);
              return;
            }
            setCreditPollTimedOut(true);
            return;
          }
          timer = window.setTimeout(() => tick(false), CREDIT_POLL_MS);
        })
        .catch(() => {
          if (cancelled) return;
          if (Date.now() - started >= CREDIT_POLL_TIMEOUT_MS) {
            setCreditPollTimedOut(true);
            return;
          }
          timer = window.setTimeout(() => tick(false), CREDIT_POLL_MS);
        });
    };
    tick(false);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [awaitingWebhook, baselineHours, baselinePurchasedHours, collegeConsulting, creditPollTimedOut, queryClient]);

  if (dashboard.isLoading || userLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-5">
        <Skeleton className="h-32 rounded-3xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  }

  const commerceCredits = dashboard.data?.credits;
  const showSatCommerce = showsSelfServeSatCommerce(commerceCredits) || collegeConsulting;
  if (!canPurchaseOrBookSatCredits(currentUser?.role) || !showSatCommerce) {
    const tutorDenied = currentUser?.role === "tutor";
    const offPlatformStudent =
      currentUser?.role === "student" &&
      !collegeConsulting &&
      (commerceCredits == null ||
        isOffPlatformProgramClient(commerceCredits) ||
        commerceCredits.selfServeSatBooking !== true);
    const workspaceHref = tutorDenied
      ? PORTAL_SAT_TUTOR_HREF
      : currentUser?.role === "administrator"
        ? "/admin"
        : "/portal";
    const workspaceLabel = tutorDenied
      ? "Open tutor workspace"
      : currentUser?.role === "administrator"
        ? "Open administrator workspace"
        : "Open curriculum";
    return (
      <div className="mx-auto max-w-xl" data-testid="portal-sat-access-denied">
        <Card>
          <CardHeader>
            <CardTitle className="text-2xl">
              {tutorDenied ? PORTAL_SAT_TUTOR_DENIED_TITLE : "Book sessions is unavailable"}
            </CardTitle>
            <CardDescription>
              {tutorDenied
                ? PORTAL_SAT_TUTOR_DENIED_BODY
                : offPlatformStudent
                  ? "This account does not purchase or book SAT credits in the portal. Join Google Meet from the curriculum dates."
                  : "Only a student account can purchase SAT hours or book prepaid SAT credits in the portal."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href={workspaceHref}>{workspaceLabel}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }
  const remainingHours =
    ledgerHours ?? asCreditHours(dashboard.data?.credits.remainingHours) ?? 0;
  const purchasedHours =
    ledgerPurchasedHours ?? asCreditHours(dashboard.data?.credits.purchasedHours) ?? 0;
  const usedHours = ledgerUsedHours ?? asCreditHours(dashboard.data?.credits.usedHours) ?? 0;
  const canCheckout = currentUser?.role === "student";
  const paymentBannerState: PaymentCreditBanner | null =
    awaitingWebhook && baselineHours !== null && baselinePurchasedHours !== null
      ? paymentCreditBannerState({
          remainingHours,
          baselineHours,
          timedOut: creditPollTimedOut,
          purchasedHours,
          baselinePurchasedHours,
        })
      : awaitingWebhook
        ? "confirming"
        : null;
  const paymentBanner = paymentBannerState
    ? paymentCreditBannerCopy(paymentBannerState, remainingHours, { usedHours })
    : null;
  const sophiaSat =
    currentUser?.id === SOPHIA_SLEIMAN_SAT_USER_ID ||
    dashboard.data?.user?.id === SOPHIA_SLEIMAN_SAT_USER_ID;
  const bookingSectionTitle = collegeConsulting
    ? "Pay and book a College Consulting session"
    : "Pay and book a session with a tutor";
  const upcomingSat = uniqueListedSessions(
    (dashboard.data?.upcomingSessions ?? []).filter((session) => {
      if (!isLiveListedSession(session)) return false;
      const subject = session.subject?.toLowerCase() ?? "";
      if (collegeConsulting) return subject === "college consulting";
      return subject.startsWith("sat") || /sat/i.test(session.title);
    }),
  );
  const upcomingSatList = collapsedListedSessions(upcomingSat, showAllUpcoming);

  const startCheckout = (productId: string) => {
    setCheckoutMessage("");
    setWiseOrder(null);
    if (!canCheckout) {
      setCheckoutMessage("Student checkout is available only on provisioned self-serve accounts.");
      return;
    }
    setCheckoutProductId(productId);
    checkout.mutate(
      { data: { productId } },
      {
        onSuccess: (session) => window.location.assign(session.url),
        onError: (error) => {
          setCheckoutMessage(
            (error as { data?: { error?: string } } | null)?.data?.error ??
              "Secure Checkout is temporarily unavailable.",
          );
          setCheckoutProductId("");
        },
      },
    );
  };

  const startCustomStripeCheckout = async (allocations: PackageAllocation[]) => {
    setCheckoutMessage("");
    setWiseOrder(null);
    if (!canCheckout) {
      setCheckoutMessage("Student checkout is available only on provisioned self-serve accounts.");
      return;
    }
    setCheckoutProductId("custom-package");
    try {
      const response = await fetch(apiPath("/api/payments/checkout"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customPackage: { allocations } }),
      });
      const body = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!response.ok || !body.url) {
        throw new Error(body.error ?? "Secure Checkout is temporarily unavailable.");
      }
      window.location.assign(body.url);
    } catch (error) {
      setCheckoutMessage(error instanceof Error ? error.message : "Secure Checkout is temporarily unavailable.");
      setCheckoutProductId("");
    }
  };

  const startWiseCheckout = async (
    productId: string,
    customPackage?: { allocations: PackageAllocation[] },
  ) => {
    setCheckoutMessage("");
    if (!canCheckout) {
      setCheckoutMessage("Student checkout is available only on provisioned self-serve accounts.");
      return;
    }
    setWiseBusyProductId(productId);
    try {
      const response = await fetch(apiPath("/api/payments/wise-checkout"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(customPackage ? { customPackage } : { productId }),
      });
      const body = (await response.json().catch(() => ({}))) as WiseCheckoutResult & { error?: string };
      if (!response.ok) {
        throw new Error(body.error ?? "Wise checkout is temporarily unavailable.");
      }
      setWiseOrder(body);
      setWiseCheckMessage("");
    } catch (error) {
      setCheckoutMessage(error instanceof Error ? error.message : "Wise checkout is temporarily unavailable.");
    } finally {
      setWiseBusyProductId("");
    }
  };

  const checkWisePayment = async () => {
    if (!wiseOrder) return;
    setWiseChecking(true);
    setWiseCheckMessage("");
    try {
      const response = await fetch(apiPath(`/api/payments/wise-orders/${wiseOrder.orderId}/check`), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const body = (await response.json().catch(() => ({}))) as { status?: string; error?: string };
      if (!response.ok) {
        throw new Error(body.error ?? "Wise payment status is temporarily unavailable.");
      }
      if (body.status === "paid") {
        setWiseCheckMessage("Payment confirmed. Tutoring credits are now on your account.");
        queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
      } else {
        setWiseCheckMessage("Payment is still pending. Credits appear after the Wise transfer clears.");
      }
    } catch (error) {
      setWiseCheckMessage(error instanceof Error ? error.message : "Wise payment status is temporarily unavailable.");
    } finally {
      setWiseChecking(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-16" data-testid="portal-sat-page">
      <div>
        <p className="mb-2 text-sm font-medium text-primary">Client portal</p>
        <h1 className="text-3xl font-bold tracking-tight">
          {collegeConsulting ? "College Consulting" : "Book sessions"}
        </h1>
        <p className="mt-1 text-muted-foreground">
          {collegeConsulting
            ? "Credits appear only after a verified Stripe payment. Open times follow that tutor’s calendar and booking notice."
            : sophiaSat
              ? "Pick a tutor, a length, and an open time, then pay for that exact session and come back booked. Credits appear only after a verified Stripe payment. Open times come from the tutor’s Google Calendar."
              : samaTrial
                ? "Purchase prepaid hours and book Nika, Xavier, or Eunice without leaving the portal. Credits appear only after a verified Stripe payment. Open times come from the tutor’s Google Calendar."
                : "Purchase prepaid hours and book Eunice or Xavier without leaving the portal. Credits appear only after a verified Stripe payment. Open times come from the tutor’s Google Calendar."}
        </p>
        {samaTrial ? (
          <p className="mt-3 text-sm">
            <Link
              href={
                collegeConsulting
                  ? `${PORTAL_SAT_PURCHASE_HREF}?flow=sat`
                  : `${PORTAL_SAT_PURCHASE_HREF}?flow=consulting`
              }
              className="font-medium text-primary underline-offset-4 hover:underline"
              data-testid="link-sama-tutor-trial-switch"
            >
              {collegeConsulting ? "Open SAT booking" : "Open College Consulting booking"}
            </Link>
          </p>
        ) : null}
      </div>

      {paymentBanner ? (
        <div
          role="status"
          data-testid="portal-sat-payment-success"
          data-credit-state={paymentBannerState}
          className={`flex items-start gap-3 rounded-2xl border p-4 text-sm ${
            paymentBannerState === "granted"
              ? "border-emerald-200 bg-emerald-50 text-emerald-950"
              : "border-amber-200 bg-amber-50 text-amber-950"
          }`}
        >
          <CheckCircle2
            className={`mt-0.5 h-5 w-5 shrink-0 ${
              paymentBannerState === "granted" ? "text-emerald-600" : "text-amber-700"
            }`}
          />
          <div>
            <p className="font-semibold">{paymentBanner.title}</p>
            <p className="mt-1">{paymentBanner.body}</p>
            {paymentBannerState === "timeout" ? (
              <Button
                className="mt-3 rounded-full"
                size="sm"
                data-testid="button-refresh-payment-status"
                disabled={reconcilingPayment}
                onClick={() => {
                  setReconcilingPayment(true);
                  fetch(apiPath("/api/payments/reconcile-checkout"), { method: "POST" })
                    .catch(() => undefined)
                    .then(() =>
                      fetch(
                        apiPath(
                          collegeConsulting ? "/api/credits?service=college-consulting" : "/api/credits",
                        ),
                      ),
                    )
                    .then(async (response) => {
                      if (!response || !response.ok) throw new Error("credits");
                      return response.json() as Promise<{
                        remainingHours?: number;
                        purchasedHours?: number;
                        usedHours?: number;
                      }>;
                    })
                    .then((data) => {
                      const remaining = asCreditHours(data.remainingHours);
                      if (remaining !== null) setLedgerHours(remaining);
                      const purchased = asCreditHours(data.purchasedHours);
                      if (purchased !== null) setLedgerPurchasedHours(purchased);
                      const used = asCreditHours(data.usedHours);
                      if (used !== null) setLedgerUsedHours(used);
                      queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
                    })
                    .finally(() => setReconcilingPayment(false));
                }}
              >
                {reconcilingPayment ? "Refreshing payment status…" : "Refresh payment status"}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {showPaymentCanceled ? (
        <p role="status" className="rounded-2xl border bg-muted/40 p-4 text-sm text-muted-foreground">
          Checkout was canceled. No charge was made. You can try again below.
        </p>
      ) : null}

      <Card data-testid="portal-sat-upcoming">
        <CardHeader>
          <CardTitle>
            {collegeConsulting ? "Upcoming College Consulting sessions" : "Upcoming SAT sessions"}
          </CardTitle>
          <CardDescription>
            {collegeConsulting
              ? "Booked College Consulting meetings that belong to this client stay in the portal."
              : "Booked SAT meetings that belong to this client stay in the portal."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {upcomingSat.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {collegeConsulting
                ? "No upcoming College Consulting sessions are on this account yet."
                : "No upcoming SAT sessions are on this account yet."}
            </p>
          ) : (
            <>
              {upcomingSatList.visible.map((session) => (
                <div key={session.id} className="rounded-xl border p-3 text-sm" data-testid={`portal-sat-upcoming-${session.id}`}>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-medium">{session.title}</p>
                      <p className="mt-1 text-muted-foreground">
                        {formatSessionDateTime(
                          withDisplayTimezone(session, optionalClientTimezone(currentUser?.timezone)),
                        )}
                        {session.tutor?.name ? ` · ${session.tutor.name}` : ""}
                      </p>
                    </div>
                    {canCancelOrRescheduleSession(session) ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="rounded-full"
                        data-testid={`button-portal-sat-change-time-${session.id}`}
                        onClick={() => {
                          window.dispatchEvent(
                            new CustomEvent(PORTAL_BEGIN_RESCHEDULE_EVENT, {
                              detail: { sessionId: session.id },
                            }),
                          );
                          scrollToPortalBooking();
                        }}
                      >
                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Change time
                      </Button>
                    ) : (
                      <p className="text-xs text-muted-foreground">Past sessions cannot be cancelled or rescheduled.</p>
                    )}
                  </div>
                </div>
              ))}
              <SessionListDisclosure
                canToggle={upcomingSatList.canToggle}
                expanded={showAllUpcoming}
                onToggle={() => setShowAllUpcoming((value) => !value)}
              />
            </>
          )}
        </CardContent>
      </Card>

          {collegeConsulting ? (
            <EssayEditingOffer products={products.filter((product) => isEssayProductSlug(product.slug))} />
          ) : null}
          {collegeConsulting ? <EssayRequestsPanel mode="client" /> : null}
          <CollapsibleBookingSection collapsed title={bookingSectionTitle}>
            <div className="space-y-3">
            <CollapsiblePurchaseSection
              testId="portal-sat-book-package"
              title={collegeConsulting ? "Purchase College Consulting hours" : "Book a package"}
              subtitle={
                collegeConsulting
                  ? "Prepaid College Consulting hours."
                  : "Hybrid packages, custom packages, and tutor hour packs."
              }
            >
            <Card data-testid="portal-sat-purchase">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <WalletCards className="h-5 w-5 text-primary" /> {collegeConsulting ? "Purchase College Consulting hours" : "Book a package"}
              </CardTitle>
              <CardDescription>
                {collegeConsulting
                  ? "Card details stay on Stripe Checkout."
                  : "Choose a 1-hour session, a 5-hour pack, or a 10-session package for each tutor. Card details stay on Stripe Checkout. Wise payments add credits after they clear."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!collegeConsulting ? (
                <p className="text-sm text-muted-foreground" data-testid="portal-sat-rate-note">
                  Standard 2027 rates apply to new purchases — save 10% with a 10-session package.
                </p>
              ) : null}
              <p className="text-sm text-muted-foreground">
                Remaining credits:{" "}
                <span className="font-semibold text-foreground">{remainingHours}</span>
                {remainingHours <= 0 && purchasedHours > 0 && upcomingSat.length > 0
                  ? " — prepaid hour reserved on a booked session"
                  : remainingHours > 0
                    ? " — ready to book below"
                    : ""}
              </p>
              {loadingProducts ? <Skeleton className="h-40 rounded-xl" /> : null}
              {productError ? (
                <p className="text-sm text-destructive">
                  {collegeConsulting
                    ? "College Consulting offers are temporarily unavailable."
                    : "SAT offers are temporarily unavailable."}
                </p>
              ) : null}
              {wiseOrder ? (
                <div
                  className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
                  data-testid="portal-sat-wise-instructions"
                  role="status"
                >
                  <p className="font-semibold">Pay with Wise</p>
                  <p className="mt-2">{wiseOrder.instructions}</p>
                  <p className="mt-2">
                    Order reference: <span className="font-semibold">{wiseOrder.referenceCode}</span>
                  </p>
                  <p className="mt-1">
                    Pay {formatUsd(wiseOrder.amountCents)} to {wiseOrder.payeeEmail} and include this reference.
                    Tutoring credits will be added to your portal as soon as payment clears.
                  </p>
                  <Button
                    className="mt-3"
                    variant="outline"
                    disabled={wiseChecking}
                    data-testid="button-portal-sat-wise-check"
                    onClick={() => {
                      void checkWisePayment();
                    }}
                  >
                    Check Payment Status
                  </Button>
                  {wiseCheckMessage ? (
                    <p className="mt-2" data-testid="portal-sat-wise-check-message">
                      {wiseCheckMessage}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {collegeConsulting ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {products.filter((product) => !isEssayProductSlug(product.slug)).map((product) => {
                    const credits = formatPrepaidCreditCount(product.durationHours);
                    return (
                      <div key={product.id} className="rounded-xl border p-4" data-testid={`portal-sat-offer-${product.id}`}>
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold">{portalCheckoutCopy(product.name)}</p>
                          <Badge variant="secondary">{credits} credit{credits === "1" ? "" : "s"}</Badge>
                        </div>
                        <p className="mt-2 text-sm text-muted-foreground">{portalCheckoutCopy(product.description)}</p>
                        <p className="mt-3 font-display text-3xl">{formatUsd(product.totalPriceCents)}</p>
                        <Button
                          className="mt-4 w-full"
                          data-testid={`button-portal-sat-checkout-${product.id}`}
                          disabled={checkout.isPending}
                          onClick={() => startCheckout(product.id)}
                        >
                          {checkout.isPending && checkoutProductId === product.id
                            ? "Opening secure Checkout…"
                            : "Continue to secure checkout"}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-5">
                  {products.filter((product) => SAT_HYBRID_SLUG.test(product.slug)).length > 0 ? (
                    <CollapsiblePurchaseSection
                      testId="portal-sat-hybrid-packages"
                      title="Complete SAT hybrid packages"
                      subtitle="Two-tutor 10-session packages with 10% off."
                    >
                      <div className="grid gap-3 md:grid-cols-2">
                        {products
                          .filter((product) => SAT_HYBRID_SLUG.test(product.slug))
                          .map((product) => (
                            <div key={product.id} className="rounded-xl border p-4" data-testid={`portal-sat-offer-${product.id}`}>
                              <p className="font-semibold">{product.name}</p>
                              <div className="mt-2 flex flex-wrap gap-1.5" data-testid={`portal-sat-hybrid-tags-${product.id}`}>
                                {(product.slug.includes("eunice")
                                  ? ["xavier", "eunice"]
                                  : ["xavier", "sophia-lamas"]
                                ).flatMap((tutorKey) =>
                                  satTutorSpecialtyTags(tutorKey).map((tag) => (
                                    <Badge key={`${tutorKey}-${tag}`} variant="outline" className="rounded-full text-xs">
                                      {tag}
                                    </Badge>
                                  )),
                                )}
                              </div>
                              <p className="mt-2 text-sm text-muted-foreground">{product.description}</p>
                              <p className="mt-3 font-display text-3xl">{formatUsd(product.totalPriceCents)}</p>
                              <p className="mt-1 text-sm text-muted-foreground">
                                Regular {formatUsd((product as Product & { regularPriceCents?: number }).regularPriceCents ?? product.totalPriceCents)}
                                {" · "}save {formatUsd((product as Product & { savingsCents?: number }).savingsCents ?? 0)} with 10% off
                              </p>
                              <CheckoutFeeCompare
                                subtotalCents={product.totalPriceCents}
                                testId={`portal-sat-fee-compare-${product.id}`}
                              />
                              <div className="mt-4 grid gap-2">
                                <Button
                                  className="w-full"
                                  data-testid={`button-portal-sat-checkout-${product.id}`}
                                  disabled={checkout.isPending || Boolean(wiseBusyProductId)}
                                  onClick={() => startCheckout(product.id)}
                                >
                                  {checkout.isPending && checkoutProductId === product.id
                                    ? "Opening secure Checkout…"
                                    : "Pay by Card (Stripe)"}
                                </Button>
                                <Button
                                  className="w-full"
                                  variant="outline"
                                  data-testid={`button-portal-sat-wise-${product.id}`}
                                  disabled={checkout.isPending || Boolean(wiseBusyProductId)}
                                  onClick={() => void startWiseCheckout(product.id)}
                                >
                                  <WisePayLabel busy={wiseBusyProductId === product.id} />
                                </Button>
                              </div>
                            </div>
                          ))}
                      </div>
                    </CollapsiblePurchaseSection>
                  ) : null}
                  {(() => {
                    const tutorChoices = products
                      .filter((product) => product.slug.endsWith("-60") && satTutorKeyFromSlug(product.slug))
                      .map((product) => ({
                        key: satTutorKeyFromSlug(product.slug)!,
                        label: product.name.replace(/^SAT .* with /, ""),
                        hourlyCents: product.effectiveHourlyRateCents,
                      }));
                    if (tutorChoices.length < 2) return null;
                    const tutorOne = customTutorOne || tutorChoices[0]!.key;
                    const tutorTwo = customTutorTwo || tutorChoices[1]!.key;
                    const allocations = [
                      { tutorKey: tutorOne, hours: Number(customHoursOne) },
                      { tutorKey: tutorTwo, hours: Number(customHoursTwo) },
                    ];
                    const quote = customPackageQuote(products, allocations);
                    return (
                      <CollapsiblePurchaseSection
                        testId="portal-sat-custom-package"
                        title="Customize your package"
                        subtitle="Working with multiple tutors? Choose how many sessions you'd like with each tutor."
                      >
                        <div className="grid gap-3 md:grid-cols-2">
                          <SpecialtyTags tutorKey={tutorOne} testId="portal-sat-custom-tags-one" />
                          <SpecialtyTags tutorKey={tutorTwo} testId="portal-sat-custom-tags-two" />
                          <label className="text-sm font-medium">
                            Tutor 1
                            <select
                              className="mt-2 h-10 w-full rounded-md border bg-background px-3"
                              value={tutorOne}
                              data-testid="select-custom-tutor-one"
                              onChange={(event) => setCustomTutorOne(event.target.value)}
                            >
                              {tutorChoices.map((tutor) => (
                                <option key={tutor.key} value={tutor.key}>
                                  {satTutorSpecialtyTags(tutor.key).length > 0
                                    ? `${tutor.label} · ${satTutorSpecialtyTags(tutor.key).join(" · ")}`
                                    : tutor.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="text-sm font-medium">
                            Sessions with tutor 1
                            <input
                              className="mt-2 h-10 w-full rounded-md border bg-background px-3"
                              type="number"
                              min={1}
                              max={9}
                              value={customHoursOne}
                              data-testid="input-custom-hours-one"
                              onChange={(event) => setCustomHoursOne(event.target.value)}
                            />
                          </label>
                          <label className="text-sm font-medium">
                            Tutor 2
                            <select
                              className="mt-2 h-10 w-full rounded-md border bg-background px-3"
                              value={tutorTwo}
                              data-testid="select-custom-tutor-two"
                              onChange={(event) => setCustomTutorTwo(event.target.value)}
                            >
                              {tutorChoices.map((tutor) => (
                                <option key={tutor.key} value={tutor.key}>
                                  {satTutorSpecialtyTags(tutor.key).length > 0
                                    ? `${tutor.label} · ${satTutorSpecialtyTags(tutor.key).join(" · ")}`
                                    : tutor.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="text-sm font-medium">
                            Sessions with tutor 2
                            <input
                              className="mt-2 h-10 w-full rounded-md border bg-background px-3"
                              type="number"
                              min={1}
                              max={9}
                              value={customHoursTwo}
                              data-testid="input-custom-hours-two"
                              onChange={(event) => setCustomHoursTwo(event.target.value)}
                            />
                          </label>
                        </div>
                        {quote ? (
                          <div className="text-sm" data-testid="portal-sat-custom-quote">
                            <p>Regular price: {formatUsd(quote.regularPriceCents)}</p>
                            <p>Package discount (10%): −{formatUsd(quote.savingsCents)}</p>
                            <p className="font-semibold">Total: {formatUsd(quote.packagePriceCents)}</p>
                            <CheckoutFeeCompare
                              subtotalCents={quote.packagePriceCents}
                              testId="portal-sat-custom-fee-compare"
                            />
                          </div>
                        ) : (
                          <p className="text-sm text-destructive">Choose two different tutors and 10 sessions total.</p>
                        )}
                        <div className="grid gap-2 md:grid-cols-2">
                          <Button
                            disabled={!quote || checkoutProductId === "custom-package" || Boolean(wiseBusyProductId)}
                            data-testid="button-custom-package-stripe"
                            onClick={() => quote && void startCustomStripeCheckout(allocations)}
                          >
                            Pay by Card (Stripe)
                          </Button>
                          <Button
                            variant="outline"
                            disabled={!quote || Boolean(wiseBusyProductId)}
                            data-testid="button-custom-package-wise"
                            onClick={() => quote && void startWiseCheckout("custom-package", { allocations })}
                          >
                            <WisePayLabel busy={Boolean(wiseBusyProductId)} />
                          </Button>
                        </div>
                      </CollapsiblePurchaseSection>
                    );
                  })()}
                  {Array.from(
                    products
                      .filter((product) =>
                        !isEssayProductSlug(product.slug) &&
                        !SAT_HYBRID_SLUG.test(product.slug) &&
                        !/-(90|120)$/.test(product.slug),
                      )
                      .reduce((groups, product) => {
                        const key = satTutorKeyFromSlug(product.slug) ?? product.slug;
                        const current = groups.get(key) ?? [];
                        current.push(product);
                        groups.set(key, current);
                        return groups;
                      }, new Map<string, Product[]>()),
                  ).map(([groupKey, groupProducts]) => {
                    const sorted = [...groupProducts].sort((left, right) => left.durationHours - right.durationHours);
                    const tutorKey = satTutorKeyFromSlug(sorted[0]?.slug ?? "");
                    const tutorLabel = tutorKey
                      ? sorted[0]!.name.replace(/^SAT .* with /, "")
                      : sorted[0]?.name ?? "SAT hours";
                    const hourProduct = sorted.find((product) => product.durationHours === 1) ?? sorted[0];
                    return (
                      <CollapsiblePurchaseSection
                        key={groupKey}
                        testId={`portal-sat-tutor-${groupKey}`}
                        title={tutorLabel}
                        tutorKey={tutorKey}
                        hourlyRateCents={hourProduct?.effectiveHourlyRateCents ?? hourProduct?.totalPriceCents}
                      >
                        <div className="grid gap-3 md:grid-cols-2">
                          {sorted.map((product) => {
                            const credits = formatPrepaidCreditCount(product.durationHours);
                            const kind = satOfferKind(product);
                            const tutorKey = satTutorKeyFromSlug(product.slug);
                            return (
                              <div key={product.id} className="rounded-xl border p-4" data-testid={`portal-sat-offer-${product.id}`}>
                                <div className="flex items-start justify-between gap-2">
                                  <p className="font-semibold">{satOfferTitle(product)}</p>
                                  <Badge variant="secondary">{credits} credit{credits === "1" ? "" : "s"}</Badge>
                                </div>
                                {tutorKey ? (
                                  <SpecialtyTags tutorKey={tutorKey} testId={`portal-sat-offer-tags-${product.id}`} />
                                ) : null}
                                <p className="mt-1 text-sm text-muted-foreground">{portalCheckoutCopy(product.name)}</p>
                                <p className="mt-2 text-sm text-muted-foreground">{portalCheckoutCopy(product.description)}</p>
                                <p className="mt-3 font-display text-3xl">{formatUsd(product.totalPriceCents)}</p>
                                {kind === "package" ? (
                                  <p className="mt-1 text-sm text-muted-foreground">
                                    {formatUsd(product.effectiveHourlyRateCents)}/hr · {formatUsd(product.totalPriceCents)} for 10 hours
                                  </p>
                                ) : null}
                                {kind === "five" ? (
                                  <p className="mt-1 text-sm text-muted-foreground">
                                    {formatUsd(product.effectiveHourlyRateCents)}/hr · {formatUsd(product.totalPriceCents)} for 5 hours
                                  </p>
                                ) : null}
                                <CheckoutFeeCompare
                                  subtotalCents={product.totalPriceCents}
                                  testId={`portal-sat-fee-compare-${product.id}`}
                                />
                                <div className="mt-4 grid gap-2">
                                  <Button
                                    className="w-full"
                                    data-testid={`button-portal-sat-checkout-${product.id}`}
                                    disabled={checkout.isPending || Boolean(wiseBusyProductId)}
                                    onClick={() => startCheckout(product.id)}
                                  >
                                    {checkout.isPending && checkoutProductId === product.id
                                      ? "Opening secure Checkout…"
                                      : "Pay by Card (Stripe)"}
                                  </Button>
                                  <Button
                                    className="w-full"
                                    variant="outline"
                                    data-testid={`button-portal-sat-wise-${product.id}`}
                                    disabled={checkout.isPending || Boolean(wiseBusyProductId)}
                                    onClick={() => void startWiseCheckout(product.id)}
                                  >
                                    <WisePayLabel busy={wiseBusyProductId === product.id} />
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </CollapsiblePurchaseSection>
                    );
                  })}
                </div>
              )}
              {checkoutMessage ? (
                <p className="text-sm text-destructive" role="alert">{checkoutMessage}</p>
              ) : null}
            </CardContent>
          </Card>
            </CollapsiblePurchaseSection>
            <CollapsiblePurchaseSection
              testId="portal-sat-book-tutor"
              title={collegeConsulting ? "Book a College Consulting session" : "Book a tutor"}
              subtitle="Choose a tutor, then pick an open time."
              openOnBookTutorJump
            >
            <BookingCard
              collegeConsulting={collegeConsulting}
              consultingCatalog={samaTrial && collegeConsulting}
              hideTitle
              initialRemainingHours={remainingHours}
              initialPurchasedHours={purchasedHours}
              fallbackSessions={upcomingSat}
            />
            </CollapsiblePurchaseSection>
            </div>
          </CollapsibleBookingSection>
    </div>
  );
}
