import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PORTAL_SAT_PURCHASE_HREF, SOPHIA_SLEIMAN_SAT_USER_ID } from "@/lib/portal-sat";

const MICHELLE_MAKAREM_USER_ID = "b21bc32a-82c3-4252-a702-daa3fcdd23af";
import {
  PAYMENT_CONFIRMING_TITLE,
  PAYMENT_GRANTED_TITLE,
} from "@/lib/portal-sat-payment";

const mocks = vi.hoisted(() => ({
  location: "/portal/sat",
  setLocation: vi.fn(),
  remainingHours: 0 as number | string,
  purchasedHours: 0 as number | string,
  usedHours: 0 as number | string,
  currentUser: {
    data: {
      role: "student" as "student" | "tutor" | "administrator" | "viewer",
      id: undefined as string | undefined,
    },
    isLoading: false,
  },
  dashboard: {
    data: {
      credits: {
        selfServeSatBooking: true,
        selfServeCollegeConsulting: false,
        twelveSessionPlan: false,
        remainingHours: 0,
        purchasedHours: 0,
        usedHours: 0,
        collegeConsultingTutors: [] as Array<{ tutorKey: string; name: string; prepaidHours: number }>,
      },
      user: { role: "student", id: "student-1", displayName: "Michelle" },
      upcomingSessions: [
        {
          id: "sat-1",
          subject: "SAT",
          title: "Michelle’s SAT Session with Xavier",
          dateTime: "2027-10-02T16:00:00.000Z",
          timezone: "America/New_York",
          durationMinutes: 60,
          tutor: { name: "Xavier Morales" },
        },
        {
          id: "sat-tokyo",
          subject: "SAT",
          title: "Taito SAT with Eunice",
          dateTime: "2027-10-02T12:00:00.000Z",
          timezone: "Asia/Tokyo",
          durationMinutes: 60,
          tutor: { name: "Eunice Chon" },
        },
        {
          id: "sat-cancelled",
          subject: "SAT",
          title: "SAT capability test — Xavier",
          dateTime: "2027-09-07T20:00:00.000Z",
          timezone: "America/New_York",
          durationMinutes: 60,
          bookingStatus: "cancelled",
          tutor: { name: "Xavier Morales" },
        },
      ],
    },
    isLoading: false,
    error: null,
  },
}));

vi.mock("@workspace/api-client-react", () => ({
  getGetCurrentUserQueryKey: () => ["/api/me"],
  getGetDashboardQueryKey: () => ["/api/dashboard"],
  getGetFinancialsQueryKey: () => ["/api/financials"],
  getGetBookingAvailabilityQueryKey: () => ["availability"],
  getListBookingSessionsQueryKey: () => ["sessions"],
  useGetCurrentUser: () => mocks.currentUser,
  useGetDashboard: () => mocks.dashboard,
  useCreatePaymentCheckout: () => ({ mutate: vi.fn(), isPending: false }),
  useListBookingTutors: () => ({ data: [], isLoading: false }),
  useListBookingSessions: () => ({
    data: mocks.dashboard.data.upcomingSessions
      .filter((session) => {
        const subject = session.subject?.toLowerCase() ?? "";
        if (mocks.dashboard.data.credits.selfServeCollegeConsulting) {
          return subject === "college consulting";
        }
        return subject.startsWith("sat") || /sat/i.test(session.title);
      })
      .map((session) => ({
      id: session.id,
      title: session.title,
      dateTime: session.dateTime,
      timezone: session.timezone,
      durationMinutes: session.durationMinutes,
      bookingStatus: "bookingStatus" in session ? session.bookingStatus : "confirmed",
      tutorName: session.tutor?.name ?? null,
      tutorProfileId: null,
      meetingUrl: null,
      calendarEventUrl: null,
    })),
    isLoading: false,
  }),
  useGetBookingAvailability: () => ({ data: null, isLoading: false }),
  useCreateBookingSession: () => ({ mutate: vi.fn(), isPending: false }),
  useCancelBookingSession: () => ({ mutate: vi.fn(), isPending: false }),
  useRescheduleBookingSession: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock("wouter", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useLocation: () => [mocks.location, mocks.setLocation],
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

import PortalSat from "./sat";

const defaultUpcomingSessions = mocks.dashboard.data.upcomingSessions;

afterEach(() => {
  cleanup();
  mocks.dashboard.data.credits.selfServeSatBooking = true;
  mocks.dashboard.data.credits.selfServeCollegeConsulting = false;
  mocks.dashboard.data.credits.twelveSessionPlan = false;
  mocks.dashboard.data.credits.remainingHours = 0;
  mocks.dashboard.data.credits.purchasedHours = 0;
  mocks.dashboard.data.credits.usedHours = 0;
  mocks.dashboard.data.upcomingSessions = defaultUpcomingSessions;
  mocks.location = PORTAL_SAT_PURCHASE_HREF;
  mocks.remainingHours = 0;
  mocks.purchasedHours = 0;
  mocks.usedHours = 0;
  mocks.currentUser.data = { role: "student", id: undefined };
  mocks.currentUser.isLoading = false;
  mocks.dashboard.data.user = { role: "student", id: "student-1", displayName: "Michelle" };
  window.location.hash = "";
  vi.unstubAllGlobals();
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo) => {
      const url = String(input);
      if (url.includes("/api/credits")) {
        return {
          ok: true,
          json: async () => ({
            remainingHours: mocks.remainingHours,
            purchasedHours: mocks.purchasedHours,
            usedHours: mocks.usedHours,
            tutorBalances: [
              { tutorKey: "eunice", name: "Eunice", hours: 1 },
              { tutorKey: "nika", name: "Nika", hours: 0 },
              { tutorKey: "sophia-lamas", name: "Sophia", hours: 0 },
              { tutorKey: "xavier", name: "Xavier", hours: 2 },
            ],
            unassignedHours: 0.5,
          }),
        };
      }
      if (url.includes("/api/payments/reconcile-checkout")) {
        return { ok: true, json: async () => ({ checkout: { scanned: 0, fulfilled: [], skipped: [] } }) };
      }
      return {
        ok: true,
        json: async () => [
          {
            id: "prod-1",
            slug: "single-sat-session",
            name: "Single SAT session",
            description: "One prepaid hour",
            durationHours: 1,
            totalPriceCents: 13000,
            effectiveHourlyRateCents: 13000,
          },
          {
            id: "prod-10",
            slug: "ten-sat-session-package",
            name: "Ten SAT Session Package",
            description: "Ten prepaid hours",
            durationHours: 10,
            totalPriceCents: 130000,
            effectiveHourlyRateCents: 13000,
          },
          {
            id: "prod-eunice-60",
            slug: "sat-eunice-60",
            name: "SAT 1 hour with Eunice",
            description: "One prepaid 60-minute SAT tutoring credit with Eunice at $150/hour.",
            durationHours: 1,
            totalPriceCents: 15000,
            effectiveHourlyRateCents: 15000,
          },
          {
            id: "prod-xavier-60",
            slug: "sat-xavier-60",
            name: "SAT 1 hour with Xavier",
            description: "One prepaid 60-minute SAT tutoring credit with Xavier at $200/hour.",
            durationHours: 1,
            totalPriceCents: 20000,
            effectiveHourlyRateCents: 20000,
          },
          {
            id: "prod-xavier-5",
            slug: "sat-xavier-5",
            name: "SAT 5-hour pack with Xavier",
            description: "Five prepaid SAT tutoring hours with Xavier at $200/hour.",
            durationHours: 5,
            totalPriceCents: 100000,
            effectiveHourlyRateCents: 20000,
          },
          {
            id: "prod-xavier-10",
            slug: "sat-xavier-10",
            name: "SAT 10-session package with Xavier",
            description: "Ten prepaid 60-minute SAT tutoring credits with Xavier at $180/hour. Save 10% with this 10-session package.",
            durationHours: 10,
            totalPriceCents: 180000,
            effectiveHourlyRateCents: 18000,
          },
          {
            id: "prod-xavier-90",
            slug: "sat-xavier-90",
            name: "SAT 1.5 hours with Xavier",
            description: "One prepaid 90-minute SAT tutoring credit with Xavier.",
            durationHours: 1.5,
            totalPriceCents: 30000,
            effectiveHourlyRateCents: 20000,
          },
          {
            id: "prod-eunice-120",
            slug: "sat-eunice-120",
            name: "SAT 2 hours with Eunice",
            description: "One prepaid 120-minute SAT tutoring credit with Eunice.",
            durationHours: 2,
            totalPriceCents: 30000,
            effectiveHourlyRateCents: 15000,
          },
          {
            id: "prod-sophia-60",
            slug: "sat-sophia-lamas-60",
            name: "SAT 1 hour with Sophia",
            description: "One prepaid 60-minute SAT tutoring credit with Sophia at $180/hour.",
            durationHours: 1,
            totalPriceCents: 18000,
            effectiveHourlyRateCents: 18000,
          },
          {
            id: "prod-hybrid-eunice",
            slug: "sat-complete-xavier-eunice-10",
            name: "Complete SAT (6 Xavier + 4 Eunice)",
            description: "Ten prepaid SAT sessions: 6 Xavier + 4 Eunice. Save 10% with this hybrid package.",
            durationHours: 10,
            totalPriceCents: 162000,
            effectiveHourlyRateCents: 16200,
            regularPriceCents: 180000,
            savingsCents: 18000,
          },
          {
            id: "prod-hybrid-sophia",
            slug: "sat-complete-xavier-sophia-10",
            name: "Complete SAT (6 Xavier + 4 Sophia)",
            description: "Ten prepaid SAT sessions: 6 Xavier + 4 Sophia. Save 10% with this hybrid package.",
            durationHours: 10,
            totalPriceCents: 172800,
            effectiveHourlyRateCents: 17280,
            regularPriceCents: 192000,
            savingsCents: 19200,
          },
        ],
      };
    }),
  );
});

describe("portal SAT book/pay", () => {
  test("Sophia's page pays for the chosen session and keeps the removed pricing blurbs off", async () => {
    mocks.currentUser.data = { role: "student", id: SOPHIA_SLEIMAN_SAT_USER_ID };
    mocks.dashboard.data.user = {
      role: "student",
      id: SOPHIA_SLEIMAN_SAT_USER_ID,
      displayName: "Sophia Sleiman",
    };

    render(<PortalSat />);

    expect(screen.getByRole("heading", { name: "Book sessions" })).toBeTruthy();
    expect(screen.queryByText(/pay for that exact session and come back booked/i)).toBeNull();
    expect(screen.queryByText(/Purchase prepaid hours and book/i)).toBeNull();
    const pageText = screen.getByTestId("portal-sat-page").textContent ?? "";
    expect(pageText.indexOf("Upcoming sessions")).toBeLessThan(pageText.indexOf("Book Here"));
    expect(pageText.indexOf("Book sessions")).toBeLessThan(pageText.indexOf("Book a package"));
    expect(pageText.indexOf("Remaining credits")).toBeLessThan(pageText.indexOf("Book a package"));
    expect(pageText.indexOf("Book a package")).toBeLessThan(pageText.indexOf("Book a tutor"));
    expect(screen.queryByText("Purchase SAT hours")).toBeNull();
    expect(screen.queryByText("Essay editing with Nika")).toBeNull();
    expect(screen.queryByTestId("portal-essay-editing")).toBeNull();
    expect(screen.queryByText("College Consulting")).toBeNull();
    expect(screen.queryByText(/\$100/)).toBeNull();
    expect(screen.queryByText(/Purchase prepaid hours/i)).toBeNull();
    expect(screen.queryByText("Your tutors")).toBeNull();
    expect(screen.queryByText(/hourly rate/i)).toBeNull();
    expect(screen.queryByText(/Hours stay with the tutor/i)).toBeNull();
    expect((await screen.findByTestId("portal-sat-offer-prod-10")).textContent).toContain("$1,300");
  });

  test("keeps purchase and booking inside the portal shell", async () => {
    render(<PortalSat />);
    expect(screen.getByTestId("portal-sat-page")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Book sessions" })).toBeTruthy();
    expect(screen.queryByText(/hourly rate/i)).toBeNull();
    expect(screen.queryByText(/Hours stay with the tutor/i)).toBeNull();
    expect(screen.getByTestId("collapsible-booking-section")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-purchase")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-book-package-toggle").textContent).toMatch(/Book a package/);
    expect(screen.queryByText("Purchase SAT hours")).toBeNull();
    expect(await screen.findByTestId("portal-sat-offer-prod-1")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-offer-prod-1").textContent).toContain("Single SAT session");
    expect(screen.getByTestId("portal-sat-offer-prod-1").textContent).toContain("$130");
    expect(screen.getByTestId("portal-sat-offer-prod-1").textContent).toContain("1 credit");
    expect(screen.getByTestId("portal-sat-offer-prod-10").textContent).toContain("$1,300");
    expect(screen.getByTestId("portal-sat-offer-prod-10").textContent).toContain("10 credits");
    expect(screen.queryByTestId("portal-sat-rate-note")).toBeNull();
    expect(screen.queryByTestId("portal-sat-package-credits")).toBeNull();
    expect(screen.queryByTestId("portal-sat-tutor-credits")).toBeNull();
    expect(screen.getByTestId("portal-sat-remaining-credits-toggle").textContent).toMatch(/Remaining credits/);
    expect(screen.getByTestId("portal-sat-remaining-credits-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("portal-sat-offer-prod-eunice-60").textContent).toContain("$150");
    expect(screen.getByTestId("portal-sat-offer-prod-xavier-60").textContent).toContain("Single Session");
    expect(screen.getByTestId("portal-sat-offer-prod-xavier-5").textContent).toContain("5-Hour Pack");
    expect(screen.getByTestId("portal-sat-offer-prod-xavier-5").textContent).toContain("$1,000");
    expect(screen.getByTestId("portal-sat-offer-prod-xavier-10").textContent).toContain("10-Session Package (Save 10%)");
    expect(screen.getByTestId("portal-sat-offer-prod-xavier-10").textContent).toContain("$1,800");
    expect(screen.getByTestId("portal-sat-offer-tags-prod-xavier-10").textContent).toContain("SAT Math");
    expect(screen.getByTestId("portal-sat-offer-tags-prod-xavier-10").textContent).toContain("College Counseling");
    expect(screen.getByTestId("portal-sat-tutor-xavier-tags").textContent).toContain("SAT Math");
    expect(screen.getByTestId("portal-sat-tutor-xavier-tags").textContent).toContain("College Counseling");
    expect(screen.getByTestId("portal-sat-tutor-sophia-lamas-tags").textContent).toContain("SAT English");
    expect(screen.getByTestId("portal-sat-hybrid-tags-prod-hybrid-eunice").textContent).toContain("SAT Math");
    expect(screen.getByTestId("portal-sat-hybrid-tags-prod-hybrid-eunice").textContent).toContain("College Counseling");
    expect(screen.getByTestId("portal-sat-hybrid-tags-prod-hybrid-eunice").textContent).toContain("SAT English");
    expect(screen.getByTestId("portal-sat-hybrid-tags-prod-hybrid-sophia").textContent).toContain("SAT Math");
    expect(screen.getByTestId("portal-sat-hybrid-tags-prod-hybrid-sophia").textContent).toContain("College Counseling");
    expect(screen.getByTestId("portal-sat-hybrid-tags-prod-hybrid-sophia").textContent).toContain("SAT English");
    expect(screen.getByTestId("portal-sat-custom-tags-one").textContent).toMatch(/SAT Math|SAT English/);
    expect(screen.getByTestId("button-portal-sat-checkout-prod-xavier-60").textContent).toContain("Pay by Card (Stripe)");
    expect(screen.getByTestId("button-portal-sat-wise-prod-xavier-10").textContent).toContain("Pay with Wise · $0 fees");
    expect(screen.getByTestId("portal-sat-fee-compare-prod-xavier-60").textContent).toMatch(/Wise:.*\$0 fees/);
    expect(screen.getByTestId("portal-sat-fee-compare-prod-xavier-60").textContent).toMatch(/Card \(Stripe\)/);
    expect(screen.queryByText("SAT 1.5 hours with Xavier")).toBeNull();
    expect(screen.queryByText("SAT 2 hours with Eunice")).toBeNull();
    expect(screen.getByTestId("portal-sat-hybrid-packages").textContent).toContain("Complete SAT (6 Xavier + 4 Eunice)");
    expect(screen.getByTestId("portal-sat-offer-prod-hybrid-eunice").textContent).toContain("$1,620");
    expect(screen.getByTestId("portal-sat-custom-package").textContent).toContain("Customize your package");
    expect(screen.getByTestId("portal-sat-custom-package").textContent).toMatch(
      /Working with multiple tutors/,
    );
    fireEvent.change(screen.getByTestId("select-custom-tutor-one"), { target: { value: "xavier" } });
    fireEvent.change(screen.getByTestId("select-custom-tutor-two"), { target: { value: "eunice" } });
    fireEvent.change(screen.getByTestId("input-custom-hours-one"), { target: { value: "6" } });
    fireEvent.change(screen.getByTestId("input-custom-hours-two"), { target: { value: "4" } });
    expect(screen.getByTestId("portal-sat-custom-quote").textContent).toContain("$1,620");
    expect(screen.queryByTestId("portal-sat-offer-prod-test")).toBeNull();
    expect(screen.queryByText(/^test$/)).toBeNull();
    expect(screen.getByTestId("portal-sat-upcoming")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-upcoming-sat-1").textContent).toContain("Michelle’s SAT Session with Xavier");
    expect(screen.getByTestId("button-portal-sat-change-time-sat-1")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-upcoming-sat-1").textContent).toMatch(/4:00–5:00 PM UTC/);
    expect(screen.getByTestId("portal-sat-upcoming-sat-tokyo").textContent).toMatch(/12:00–1:00 PM UTC/);
    expect(screen.queryByTestId("portal-sat-upcoming-sat-cancelled")).toBeNull();
    expect(screen.queryByText("Cancelled SAT Session")).toBeNull();
    expect(screen.queryByText("SAT capability test — Xavier")).toBeNull();
    expect(screen.queryByText(/Finance/i)).toBeNull();
  });

  test("creates a pending Wise order and shows payment instructions without granting credits", async () => {
    const wiseBodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/credits")) {
          return {
            ok: true,
            json: async () => ({ remainingHours: 0, purchasedHours: 0, usedHours: 0 }),
          };
        }
        if (url.includes("/api/payments/wise-checkout")) {
          wiseBodies.push(JSON.parse(String(init?.body ?? "{}")));
          return {
            ok: true,
            json: async () => ({
              orderId: "wise-1",
              referenceCode: "WISE-TESTCODE",
              amountCents: 180000,
              durationHours: 10,
              productName: "SAT 10-session package with Xavier",
              instructions:
                "Pay Accepted Admissions $1,800.00 via Wise. Send the payment to admin@acceptedadmissions.org and include your order reference WISE-TESTCODE. Tutoring credits will be added to your portal as soon as payment clears.",
              payeeEmail: "admin@acceptedadmissions.org",
            }),
          };
        }
        return {
          ok: true,
          json: async () => [
            {
              id: "prod-xavier-10",
              slug: "sat-xavier-10",
              name: "SAT 10-session package with Xavier",
              description: "Ten prepaid hours with Xavier.",
              durationHours: 10,
              totalPriceCents: 180000,
              effectiveHourlyRateCents: 18000,
            },
          ],
        };
      }),
    );

    render(<PortalSat />);
    fireEvent.click(await screen.findByTestId("button-portal-sat-wise-prod-xavier-10"));
    expect(await screen.findByTestId("portal-sat-wise-instructions")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-wise-instructions").textContent).toContain("WISE-TESTCODE");
    expect(screen.getByTestId("portal-sat-wise-instructions").textContent).toContain(
      "admin@acceptedadmissions.org",
    );
    expect(screen.getByTestId("portal-sat-wise-instructions").textContent).toMatch(
      /credits will be added to your portal as soon as payment clears/i,
    );
    expect(wiseBodies).toEqual([{ productId: "prod-xavier-10" }]);
    expect(screen.getByTestId("button-portal-sat-wise-check").textContent).toContain("Check Payment Status");
  });

  test("shows upcoming SAT times in the client's Asia/Dubai timezone", async () => {
    mocks.currentUser.data = {
      role: "student",
      timezone: "Asia/Dubai",
    };
    mocks.dashboard.data.user = {
      ...mocks.dashboard.data.user,
      timezone: "Asia/Dubai",
    };

    render(<PortalSat />);
    expect(await screen.findByTestId("portal-sat-upcoming-sat-1")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-upcoming-sat-1").textContent).toMatch(/8:00–9:00 PM GST/);
    expect(screen.getByTestId("portal-sat-upcoming-sat-tokyo").textContent).toMatch(/4:00–5:00 PM GST/);
  });

  test("hides checkout when a tutor opens /portal/sat directly", () => {
    mocks.currentUser.data = { role: "tutor" };
    mocks.dashboard.data.user.role = "tutor";
    render(<PortalSat />);
    expect(screen.getByTestId("portal-sat-access-denied")).toBeTruthy();
    expect(screen.getByText("SAT booking is for students")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open tutor workspace" }).getAttribute("href")).toBe(
      "/tutor",
    );
    expect(screen.queryByTestId("portal-sat-page")).toBeNull();
    expect(screen.queryByTestId("portal-sat-purchase")).toBeNull();
    expect(screen.queryByRole("button", { name: /secure checkout/i })).toBeNull();
    expect(screen.queryByText("Purchase SAT hours")).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
  });

  test("dedupes duplicate SAT meetings and collapses past the next three", () => {
    const dates = ["2027-10-02", "2027-10-09", "2027-10-16", "2027-10-23", "2027-10-30"];
    mocks.dashboard.data.upcomingSessions = dates.flatMap((dateKey) => [
      {
        id: `tokyo-${dateKey}`,
        subject: "SAT",
        title: `Taito SAT ${dateKey}`,
        dateTime: `${dateKey}T12:00:00.000Z`,
        timezone: "Asia/Tokyo",
        durationMinutes: 60,
        tutor: { id: "eunice", name: "Eunice Chon" },
      },
      {
        id: `eastern-${dateKey}`,
        subject: "SAT",
        title: `Taito SAT ${dateKey} ET`,
        dateTime: `${dateKey}T16:00:00.000Z`,
        timezone: "America/New_York",
        durationMinutes: 60,
        tutor: { id: "eunice", name: "Eunice Chon" },
      },
    ]);
    render(<PortalSat />);
    expect(screen.getByTestId("portal-sat-upcoming-tokyo-2027-10-02")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-upcoming-tokyo-2027-10-09")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-upcoming-tokyo-2027-10-16")).toBeTruthy();
    expect(screen.queryByTestId("portal-sat-upcoming-eastern-2027-10-02")).toBeNull();
    expect(screen.queryByTestId("portal-sat-upcoming-tokyo-2027-10-23")).toBeNull();
    expect(screen.getByTestId("portal-sat-upcoming").querySelector("[data-testid='session-list-show-more']")).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("portal-sat-upcoming")).getByTestId("session-list-show-more"));
    expect(screen.getByTestId("portal-sat-upcoming-tokyo-2027-10-23")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-upcoming-tokyo-2027-10-30")).toBeTruthy();
    expect(screen.queryByTestId("portal-sat-upcoming-eastern-2027-10-30")).toBeNull();
  });

  test("does not surface a retired test SAT product even if the catalog payload includes it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/credits")) {
          return {
            ok: true,
            json: async () => ({
              remainingHours: mocks.remainingHours,
              purchasedHours: mocks.purchasedHours,
              usedHours: mocks.usedHours,
            }),
          };
        }
        if (url.includes("/api/payments/reconcile-checkout")) {
          return { ok: true, json: async () => ({ checkout: { scanned: 0, fulfilled: [], skipped: [] } }) };
        }
        return {
          ok: true,
          json: async () => [
            {
              id: "prod-test",
              slug: "test-sat-hour",
              name: "test",
              description: "Temporary $1 test product that grants 1 SAT hour.",
              durationHours: 1,
              totalPriceCents: 100,
              effectiveHourlyRateCents: 100,
            },
            {
              id: "prod-1",
              slug: "single-sat-session",
              name: "Single SAT session",
              description: "One prepaid hour",
              durationHours: 1,
              totalPriceCents: 13000,
              effectiveHourlyRateCents: 13000,
            },
          ],
        };
      }),
    );
    render(<PortalSat />);
    expect(await screen.findByTestId("portal-sat-offer-prod-1")).toBeTruthy();
    expect(screen.queryByTestId("portal-sat-offer-prod-test")).toBeNull();
    expect(screen.queryByText(/^test$/)).toBeNull();
    expect(screen.getByTestId("portal-sat-offer-prod-1").textContent).toContain("$130");
  });

  test("hides checkout for off-platform clients such as Taito", () => {
    mocks.dashboard.data.credits.selfServeSatBooking = false;
    mocks.dashboard.data.credits.twelveSessionPlan = true;
    render(<PortalSat />);
    expect(screen.getByTestId("portal-sat-access-denied")).toBeTruthy();
    expect(screen.getByText("Book sessions is unavailable")).toBeTruthy();
    expect(screen.queryByText(/billing is handled off-platform/i)).toBeNull();
    expect(screen.queryByText(/handled offline/i)).toBeNull();
    expect(screen.getByRole("link", { name: "Open curriculum" }).getAttribute("href")).toBe("/portal");
    expect(screen.queryByTestId("portal-sat-page")).toBeNull();
    expect(screen.queryByTestId("portal-sat-purchase")).toBeNull();
    expect(screen.queryByTestId("portal-sat-upcoming")).toBeNull();
    expect(screen.queryByRole("button", { name: /Change time/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /secure checkout/i })).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    expect(screen.queryByText("Book a tutor")).toBeNull();
    expect(screen.queryByTestId("collapsible-booking-section")).toBeNull();
    expect(screen.queryByText("Press to Book")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Book sessions" })).toBeNull();
  });

  test("keeps Press to Book collapsed and hides Book sessions until it is opened", async () => {
    render(<PortalSat />);
    const details = screen.getByTestId("collapsible-booking-section") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(screen.getByTestId("collapsible-booking-toggle").textContent).toBe("Press to Book");
    expect(screen.getByTestId("portal-sat-upcoming")).toBeTruthy();
    expect(details.contains(screen.getByTestId("portal-sat-purchase"))).toBe(true);
    expect(screen.queryByText("Purchase SAT hours")).toBeNull();
    fireEvent.click(screen.getByTestId("collapsible-booking-summary"));
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(details.open).toBe(true);
    expect(screen.getByTestId("portal-sat-book-package-toggle").textContent).toMatch(/Book a package/);
    expect(screen.getByTestId("portal-sat-book-tutor-toggle").textContent).toMatch(/Book a tutor/);
    expect(screen.getByTestId("portal-sat-remaining-credits-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("portal-sat-book-package-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("portal-sat-book-tutor-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("portal-sat-remaining-credits-panel").hasAttribute("hidden")).toBe(true);
    expect(screen.getByTestId("portal-sat-book-package-panel").hasAttribute("hidden")).toBe(true);
    expect(screen.getByTestId("portal-sat-book-tutor-panel").hasAttribute("hidden")).toBe(true);
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    fireEvent.click(screen.getByTestId("portal-sat-book-package-toggle"));
    expect(screen.getByTestId("portal-sat-book-package-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(await screen.findByTestId("portal-sat-hybrid-packages-toggle")).toBeTruthy();
    expect(screen.getByTestId("portal-sat-hybrid-packages-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("portal-sat-custom-package-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("portal-sat-tutor-xavier-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("portal-sat-book-tutor-toggle").getAttribute("aria-expanded")).toBe("false");
  });

  test("starts every purchase section collapsed and expands them independently", async () => {
    render(<PortalSat />);
    const details = screen.getByTestId("collapsible-booking-section") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    fireEvent.click(screen.getByTestId("portal-sat-book-package-toggle"));
    expect(await screen.findByTestId("portal-sat-hybrid-packages-toggle")).toBeTruthy();
    const sections = [
      "portal-sat-hybrid-packages",
      "portal-sat-custom-package",
      "portal-sat-tutor-xavier",
      "portal-sat-tutor-eunice",
      "portal-sat-tutor-sophia-lamas",
    ];
    for (const testId of sections) {
      expect(screen.getByTestId(`${testId}-toggle`).getAttribute("aria-expanded")).toBe("false");
      expect(screen.getByTestId(`${testId}-panel`).hasAttribute("hidden")).toBe(true);
    }
    expect(screen.getByTestId("portal-sat-tutor-xavier-toggle").textContent).toMatch(/Xavier/);
    expect(screen.getByTestId("portal-sat-tutor-xavier-toggle").textContent).not.toMatch(/\$200\/hr/);
    expect(screen.getByTestId("portal-sat-tutor-sophia-lamas-toggle").textContent).toMatch(/Sophia/);
    expect(screen.getByTestId("portal-sat-tutor-sophia-lamas-toggle").textContent).not.toMatch(/\$180\/hr/);
    expect(screen.getByTestId("portal-sat-tutor-eunice-toggle").textContent).not.toMatch(/\$150\/hr/);

    fireEvent.click(screen.getByTestId("portal-sat-tutor-xavier-toggle"));
    expect(screen.getByTestId("portal-sat-tutor-xavier-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("portal-sat-tutor-xavier-panel").hasAttribute("hidden")).toBe(false);
    expect(screen.getByTestId("portal-sat-tutor-xavier-panel").textContent).toMatch(/\$200\/hr/);
    expect(screen.getByTestId("portal-sat-tutor-sophia-lamas-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("portal-sat-hybrid-packages-toggle").getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(screen.getByTestId("portal-sat-tutor-sophia-lamas-toggle"));
    fireEvent.click(screen.getByTestId("portal-sat-hybrid-packages-toggle"));
    expect(screen.getByTestId("portal-sat-tutor-sophia-lamas-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("portal-sat-hybrid-packages-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("portal-sat-custom-package-toggle").getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("portal-sat-tutor-xavier-tags").textContent).toContain("College Counseling");
    expect(screen.getByTestId("portal-sat-tutor-sophia-lamas-tags").textContent).toContain("SAT English");
  });

  test("shows per-tutor remaining credits and hides the old floating credit lines", async () => {
    mocks.remainingHours = 3.5;
    mocks.dashboard.data.credits.remainingHours = 3.5;
    render(<PortalSat />);
    const details = screen.getByTestId("collapsible-booking-section") as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(screen.queryByText(/Remaining credits:/)).toBeNull();
    expect(screen.queryByText(/^\d+(\.\d+)? prepaid hours?$/i)).toBeNull();
    fireEvent.click(screen.getByTestId("portal-sat-remaining-credits-toggle"));
    expect(screen.getByTestId("portal-sat-remaining-credits-toggle").getAttribute("aria-expanded")).toBe("true");
    await waitFor(() => {
      expect(screen.getByTestId("portal-sat-remaining-credits-eunice").textContent).toMatch(/Eunice/);
    });
    expect(screen.getByTestId("portal-sat-remaining-credits-eunice").textContent).toMatch(/1 credit/);
    expect(screen.getByTestId("portal-sat-remaining-credits-xavier").textContent).toMatch(/2 credits/);
    expect(screen.getByTestId("portal-sat-remaining-credits-unassigned").textContent).toMatch(/0.5 credits/);
    expect(screen.getByTestId("portal-sat-remaining-credits-total").textContent).toMatch(/3.5 credits/);
    fireEvent.click(screen.getByTestId("portal-sat-book-tutor-toggle"));
    expect(screen.queryByText(/^\d+(\.\d+)? prepaid hours?$/i)).toBeNull();
    expect(screen.queryByTestId("portal-sat-tutor-credits")).toBeNull();
  });

  test("opens Michelle's collapsed booking section from Change time", () => {
    mocks.currentUser.data = { role: "student", id: MICHELLE_MAKAREM_USER_ID };
    mocks.dashboard.data.user = {
      role: "student",
      id: MICHELLE_MAKAREM_USER_ID,
      displayName: "Michelle Makarem",
    };
    render(<PortalSat />);
    const details = screen.getByTestId("collapsible-booking-section") as HTMLDetailsElement;
    const booking = document.getElementById("booking-schedule")!;
    booking.scrollIntoView = () => {};
    expect(details.open).toBe(false);
    expect(screen.getByTestId("portal-sat-book-tutor-toggle").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(screen.getByTestId("button-portal-sat-change-time-sat-1"));
    expect(details.open).toBe(true);
    fireEvent(details, new Event("toggle"));
    expect(screen.getByTestId("collapsible-booking-toggle").textContent).toBe("Hide");
    expect(screen.getByTestId("portal-sat-book-tutor-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("portal-sat-book-package-toggle").getAttribute("aria-expanded")).toBe("false");
  });

  test("keeps every student's Press to Book section collapsed on /portal/sat", () => {
    render(<PortalSat />);
    const details = screen.getByTestId("collapsible-booking-section") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(screen.getByTestId("collapsible-booking-toggle").textContent).toBe("Press to Book");
    expect(details.contains(screen.getByTestId("portal-sat-purchase"))).toBe(true);
    expect(screen.queryByText("Purchase SAT hours")).toBeNull();
  });

  test("checkout return does not claim credits are ready while the ledger is still 0", async () => {
    mocks.location = `${PORTAL_SAT_PURCHASE_HREF}?payment=success`;
    mocks.dashboard.data.credits.remainingHours = 0;
    mocks.remainingHours = 0;
    render(<PortalSat />);
    const banner = await screen.findByTestId("portal-sat-payment-success");
    expect(banner.getAttribute("data-credit-state")).toBe("confirming");
    expect(banner.textContent).toContain(PAYMENT_CONFIRMING_TITLE);
    expect(banner.textContent).toMatch(/signed Stripe webhook/i);
    expect(banner.textContent).not.toMatch(/credits are ready/i);
    expect(banner.textContent).not.toMatch(/You have 0 prepaid hour/);
  });

  test("says Stripe confirmed only after the credit ledger increases", async () => {
    mocks.location = `${PORTAL_SAT_PURCHASE_HREF}?payment=success`;
    mocks.dashboard.data.credits.remainingHours = 0;
    mocks.remainingHours = 1;
    render(<PortalSat />);
    await waitFor(() => {
      const banner = screen.getByTestId("portal-sat-payment-success");
      expect(banner.getAttribute("data-credit-state")).toBe("granted");
      expect(banner.textContent).toContain(PAYMENT_GRANTED_TITLE);
      expect(banner.textContent).toMatch(/1 prepaid hour/);
    });
  });

  test("treats a numeric remaining-hour string as granted after checkout", async () => {
    mocks.location = `${PORTAL_SAT_PURCHASE_HREF}?payment=success`;
    mocks.dashboard.data.credits.remainingHours = 0;
    mocks.remainingHours = "1";
    render(<PortalSat />);
    await waitFor(() => {
      const banner = screen.getByTestId("portal-sat-payment-success");
      expect(banner.getAttribute("data-credit-state")).toBe("granted");
      expect(banner.textContent).toContain(PAYMENT_GRANTED_TITLE);
      expect(banner.textContent).toMatch(/1 prepaid hour/);
    });
  });

  test("treats a spent prepaid hour as granted instead of unpaid", async () => {
    mocks.location = `${PORTAL_SAT_PURCHASE_HREF}?payment=success`;
    mocks.dashboard.data.credits.remainingHours = 0;
    mocks.dashboard.data.credits.purchasedHours = 0;
    mocks.dashboard.data.credits.usedHours = 0;
    mocks.remainingHours = 0;
    mocks.purchasedHours = 1;
    mocks.usedHours = 1;
    render(<PortalSat />);
    await waitFor(() => {
      const banner = screen.getByTestId("portal-sat-payment-success");
      expect(banner.getAttribute("data-credit-state")).toBe("granted");
      expect(banner.textContent).toContain(PAYMENT_GRANTED_TITLE);
      expect(banner.textContent).toMatch(/reserved on the booked session/i);
    });
  });

  test("Neel sees College Consulting and no SAT booking copy", async () => {
    mocks.dashboard.data.credits.selfServeSatBooking = false;
    mocks.dashboard.data.credits.selfServeCollegeConsulting = true;
    mocks.dashboard.data.user = {
      role: "student",
      id: "6f4c2a80-1b7e-4d3a-9c55-0e8a7b2d4f19",
      displayName: "Neel Dharni",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/api/credits")) {
          return { ok: true, json: async () => ({ remainingHours: 0, purchasedHours: 0, usedHours: 0 }) };
        }
        return {
          ok: true,
          json: async () => [
            {
              id: "xavier-hour",
              slug: "college-consulting-xavier-hour",
              name: "College Consulting hour with Xavier Morales",
              description:
                "One prepaid 60-minute College Consulting credit with Xavier Morales at $200/hour for Neel Dharni.",
              durationHours: 1,
              totalPriceCents: 20000,
              effectiveHourlyRateCents: 20000,
            },
            {
              id: "eunice-90",
              slug: "college-consulting-eunice-90",
              name: "College Consulting 1.5 hours with Eunice",
              description: "One prepaid 90-minute College Consulting credit with Eunice at $130/hour.",
              durationHours: 1.5,
              totalPriceCents: 19500,
              effectiveHourlyRateCents: 13000,
            },
            {
              id: "essay-async",
              slug: "college-consulting-nika-essay-async",
              name: "Essay editing, 1 hr (async)",
              description: "One hour of asynchronous essay editing with Nika. Upload one PDF. There is no meeting.",
              durationHours: 1,
              totalPriceCents: 10000,
              effectiveHourlyRateCents: 10000,
            },
            {
              id: "essay-followup",
              slug: "college-consulting-nika-essay-followup",
              name: "Essay editing + 1 hr follow-up call, 2 hrs",
              description: "Essay editing plus a one-hour follow-up call with Nika.",
              durationHours: 2,
              totalPriceCents: 20000,
              effectiveHourlyRateCents: 10000,
            },
          ],
        };
      }),
    );
    render(<PortalSat />);
    expect(screen.getByRole("heading", { name: "College Consulting" })).toBeTruthy();
    expect(screen.getByText("Upcoming sessions")).toBeTruthy();
    expect(screen.queryByText(/Xavier is \$200\/hour/)).toBeNull();
    expect(screen.queryByText(/Eunice are \$130\/hour/)).toBeNull();
    expect(screen.queryByText(/Hours do not transfer/i)).toBeNull();
    expect(screen.queryByText(/hours stay on that tutor/i)).toBeNull();
    expect(screen.queryByText(/Each tutor keeps their own hours/i)).toBeNull();
    expect(screen.getByTestId("portal-sat-book-tutor-toggle").textContent).toMatch(/Book a College Consulting session/);
    expect(screen.queryByRole("heading", { name: "Book sessions" })).toBeNull();
    expect(screen.queryByText("Upcoming SAT sessions")).toBeNull();
    expect(screen.queryByText("No upcoming SAT sessions are on this account yet.")).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    expect(screen.queryByText("Book sessions is unavailable")).toBeNull();
    expect(screen.queryByText("SAT session")).toBeNull();
    expect(screen.queryByText("Michelle’s SAT Session with Xavier")).toBeNull();
    expect(await screen.findByText("College Consulting hour with Xavier")).toBeTruthy();
    expect(screen.getByText("$195")).toBeTruthy();
    expect(screen.getByTestId("portal-essay-editing").textContent).toContain("Essay editing with Nika");
    expect(screen.getByTestId("portal-essay-async").textContent).toContain("$100");
    expect(screen.getByTestId("portal-essay-followup").textContent).toContain("$200");
  });

  test("samapostgrad sees Neel's consulting offers and can still open SAT", async () => {
    mocks.dashboard.data.credits.selfServeSatBooking = true;
    mocks.dashboard.data.credits.selfServeCollegeConsulting = true;
    mocks.dashboard.data.user = {
      role: "student",
      id: "sama-user",
      displayName: "Sama Test",
      email: "samapostgrad@gmail.com",
    };
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        urls.push(url);
        if (url.includes("/api/credits")) {
          return { ok: true, json: async () => ({ remainingHours: 0, purchasedHours: 0, usedHours: 0 }) };
        }
        if (url.includes("/api/booking/tutors")) {
          return {
            ok: true,
            json: async () => [
              {
                id: "tutor-nika",
                name: "Nika",
                title: "College consulting",
                photoUrl: null,
                biography: null,
                subjects: ["College Consulting"],
                calendarStatus: "connected",
                providerStatus: "connected",
                hourlyRateCents: 10000,
                prepaidHours: 0,
                bookable: true,
                serviceName: "College Consulting",
                tagline: null,
              },
            ],
          };
        }
        if (url.includes("service=college-consulting")) {
          return {
            ok: true,
            json: async () => [
              {
                id: "nika-hour",
                slug: "college-consulting-nika-hour",
                name: "College Consulting hour with Nika",
                description: "One prepaid 60-minute College Consulting credit with Nika at $100/hour.",
                durationHours: 1,
                totalPriceCents: 10000,
                effectiveHourlyRateCents: 10000,
              },
              {
                id: "xavier-hour",
                slug: "college-consulting-xavier-hour",
                name: "College Consulting hour with Xavier Morales",
                description:
                  "One prepaid 60-minute College Consulting credit with Xavier Morales at $200/hour for Neel Dharni.",
                durationHours: 1,
                totalPriceCents: 20000,
                effectiveHourlyRateCents: 20000,
              },
              {
                id: "essay-async",
                slug: "college-consulting-nika-essay-async",
                name: "Essay editing, 1 hr (async)",
                description: "One hour of asynchronous essay editing with Nika. Upload one PDF. There is no meeting.",
                durationHours: 1,
                totalPriceCents: 10000,
                effectiveHourlyRateCents: 10000,
              },
              {
                id: "essay-followup",
                slug: "college-consulting-nika-essay-followup",
                name: "Essay editing + 1 hr follow-up call, 2 hrs",
                description: "Essay editing plus a one-hour follow-up call with Nika.",
                durationHours: 2,
                totalPriceCents: 20000,
                effectiveHourlyRateCents: 10000,
              },
            ],
          };
        }
        return {
          ok: true,
          json: async () => [
            {
              id: "sat-hour",
              slug: "sat-eunice-60",
              name: "SAT hour with Eunice",
              description: "One prepaid SAT hour.",
              durationHours: 1,
              totalPriceCents: 13000,
              effectiveHourlyRateCents: 13000,
            },
          ],
        };
      }),
    );
    const view = render(<PortalSat />);
    expect(screen.getByRole("heading", { name: "College Consulting" })).toBeTruthy();
    const consultingDetails = screen.getByTestId("collapsible-booking-section") as HTMLDetailsElement;
    consultingDetails.open = true;
    fireEvent(consultingDetails, new Event("toggle"));
    fireEvent.click(screen.getByTestId("portal-sat-book-package-toggle"));
    expect(await screen.findByText("College Consulting hour with Nika")).toBeTruthy();
    expect(screen.getAllByText("$100").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$200").length).toBeGreaterThan(0);
    expect(screen.getByText(/for Neel Dharni/)).toBeTruthy();
    expect(screen.getByTestId("portal-essay-async").textContent).toContain("$100");
    expect(screen.getByTestId("portal-essay-followup").textContent).toContain("$200");
    expect(screen.getAllByRole("button", { name: "Continue to secure checkout" }).length).toBe(4);
    const satLink = screen.getByRole("link", { name: "Open SAT booking" });
    expect(satLink.getAttribute("href")).toBe("/portal/sat?flow=sat");
    expect(urls.some((url) => url.includes("/api/public/products?service=college-consulting"))).toBe(true);
    expect(urls.some((url) => url.includes("/api/booking/tutors?service=college-consulting"))).toBe(true);
    expect(urls.some((url) => url.includes("/api/credits?service=college-consulting"))).toBe(true);
    view.unmount();

    urls.length = 0;
    mocks.location = "/portal/sat?flow=sat";
    render(<PortalSat />);
    expect(screen.getByRole("heading", { name: "Book sessions" })).toBeTruthy();
    const satDetails = screen.getByTestId("collapsible-booking-section") as HTMLDetailsElement;
    satDetails.open = true;
    fireEvent(satDetails, new Event("toggle"));
    fireEvent.click(screen.getByTestId("portal-sat-book-package-toggle"));
    expect(await screen.findByText("SAT hour with Eunice")).toBeTruthy();
    expect(screen.queryByText("College Consulting hour with Nika")).toBeNull();
    const consultingLink = screen.getByRole("link", { name: "Open College Consulting booking" });
    expect(consultingLink.getAttribute("href")).toBe("/portal/sat?flow=consulting");
    expect(urls.some((url) => url.includes("/api/public/products") && !url.includes("service=college-consulting"))).toBe(true);
  });
});
