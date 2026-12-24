import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { format, parseISO } from "date-fns";

const originalTimezone = process.env.TZ;
process.env.TZ = "America/New_York";

const tutorTimezone = vi.hoisted(() => "Asia/Tokyo");

const mocks = vi.hoisted(() => ({
  queryClient: {
    invalidateQueries: vi.fn(),
  },
  tutorsQuery: {
    data: [
      {
        id: "tutor-xavier",
        name: "Xavier Morales",
        title: "SAT Tutor",
        photoUrl: null,
        biography: "Xavier helps students strengthen SAT reasoning.",
        subjects: ["SAT", "Math"],
        calendarStatus: "connected",
        providerStatus: "connected",
      },
    ],
    isLoading: false,
  },
  sessionsQuery: {
    data: [],
    isLoading: false,
  },
  availabilityQuery: {
    data: null as null | {
      tutor: { timezone: string };
      providerStatus: "connected" | "disconnected";
      slots: string[];
    },
    isLoading: false,
  },
  createBooking: {
    isPending: false,
    mutate: vi.fn(),
  },
  cancelBooking: {
    isPending: false,
    mutate: vi.fn(),
  },
  rescheduleBooking: {
    isPending: false,
    mutate: vi.fn(),
  },
  currentUser: {
    id: "student-1",
    role: "student",
    displayName: "Michelle Makarem",
    email: "makaremmichelle7@gmail.com",
    timezone: tutorTimezone,
    timezoneSource: "admin",
  },
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => mocks.queryClient,
}));

vi.mock("@workspace/api-client-react", () => ({
  getGetBookingAvailabilityQueryKey: () => ["availability"],
  getGetDashboardQueryKey: () => ["dashboard"],
  getGetFinancialsQueryKey: () => ["financials"],
  getListBookingSessionsQueryKey: () => ["sessions"],
  useCancelBookingSession: () => mocks.cancelBooking,
  useCreateBookingSession: () => mocks.createBooking,
  useGetBookingAvailability: () => mocks.availabilityQuery,
  useGetCurrentUser: () => ({
    data: mocks.currentUser,
  }),
  useListBookingSessions: () => mocks.sessionsQuery,
  useListBookingTutors: () => mocks.tutorsQuery,
  useRescheduleBookingSession: () => mocks.rescheduleBooking,
}));

import { BookingCard, clientAvailabilityPanelStatus, clientTutorBookingStatus, resolveBookableTutorId, uniquePortalBookingTutors } from "./booking-card";

function chooseTutorAndDuration(tutorName: string | RegExp = /Xavier\b/i, duration = "1 hour") {
  fireEvent.click(screen.getByRole("button", { name: tutorName }));
  fireEvent.click(screen.getByRole("button", { name: duration }));
}

test("tutor cards show client-facing booking status without hourly rates", () => {
  expect(clientTutorBookingStatus({ bookable: true, providerStatus: "connected" })).toBe("Available to book");
  expect(clientTutorBookingStatus({ bookable: true, providerStatus: "disconnected" })).toBe("Available to book");
  expect(clientTutorBookingStatus({ bookable: false, providerStatus: "connected" })).toBe("No open times yet");
  expect(clientTutorBookingStatus({ bookable: false, providerStatus: "disconnected" })).toBe("Availability coming soon");
});

test("availability panel never calls a bookable tutor calendar disconnected", () => {
  expect(
    clientAvailabilityPanelStatus({
      tutor: { bookable: true, providerStatus: "connected", calendarStatus: "connected" },
      availabilityProviderStatus: "disconnected",
      slotCount: 2,
    }),
  ).toBeNull();
  expect(
    clientAvailabilityPanelStatus({
      tutor: { bookable: true, providerStatus: "connected" },
      availabilityProviderStatus: "connected",
      slotCount: 0,
    }),
  ).toBe("No open times yet");
  expect(
    clientAvailabilityPanelStatus({
      tutor: { bookable: false, providerStatus: "disconnected" },
      availabilityProviderStatus: "disconnected",
      slotCount: 0,
    }),
  ).toBe("Availability coming soon");
});

test("booking tutor pills keep one Sophia and prefer the connected record", () => {
  expect(
    uniquePortalBookingTutors([
      { id: "sophia-disconnected", name: "Sophia", providerStatus: "disconnected" },
      { id: "sophia-connected", name: "Sophia", providerStatus: "connected" },
      { id: "xavier", name: "Xavier", providerStatus: "disconnected" },
    ]).map((tutor) => tutor.id),
  ).toEqual(["sophia-connected", "xavier"]);
});

test("a session card user id still resolves to that tutor's profile", () => {
  expect(
    resolveBookableTutorId(
      { tutorProfileId: "user-nika", tutorName: "Nika Raiffe" },
      [
        { id: "profile-eunice", name: "Eunice" },
        { id: "profile-nika", name: "Nika" },
      ],
    ),
  ).toBe("profile-nika");
  expect(
    resolveBookableTutorId(
      { tutorProfileId: "profile-xavier", tutorName: "Xavier Morales" },
      [{ id: "profile-xavier", name: "Xavier" }],
    ),
  ).toBe("profile-xavier");
});
import { NEEL_DHARNI_USER_ID } from "@/lib/portal-sat";

const firstSlotInstant = new Date();
firstSlotInstant.setUTCDate(firstSlotInstant.getUTCDate() + 2);
firstSlotInstant.setUTCHours(15, 30, 0, 0);
const secondSlotInstant = new Date(firstSlotInstant);
secondSlotInstant.setUTCDate(secondSlotInstant.getUTCDate() + 2);
secondSlotInstant.setUTCHours(23, 0, 0, 0);
const firstSlot = firstSlotInstant.toISOString();
const secondSlot = secondSlotInstant.toISOString();

function tutorDayKey(value: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tutorTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(parseISO(value));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function calendarDate(value: string): Date {
  return parseISO(`${tutorDayKey(value)}T12:00:00`);
}

function tutorTime(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tutorTimezone,
    hour: "numeric",
    minute: "2-digit",
  }).format(parseISO(value));
}

const firstSlotDate = calendarDate(firstSlot);
const secondSlotDate = calendarDate(secondSlot);

function dayButton(date: Date): HTMLButtonElement | null {
  return document.querySelector(
    `button[data-day="${date.toLocaleDateString()}"]`,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tutorsQuery.data = [
    {
      id: "tutor-xavier",
      name: "Xavier Morales",
      title: "SAT Tutor",
      photoUrl: null,
      biography: "Xavier helps students strengthen SAT reasoning.",
      subjects: ["SAT", "Math"],
      calendarStatus: "connected",
      providerStatus: "connected",
    },
  ];
  mocks.availabilityQuery.data = {
    tutor: { timezone: tutorTimezone },
    providerStatus: "connected",
    slots: [firstSlot, secondSlot],
  };
  mocks.availabilityQuery.isLoading = false;
  mocks.sessionsQuery.data = [];
  mocks.sessionsQuery.isLoading = false;
  mocks.currentUser = {
    id: "student-1",
    role: "student",
    displayName: "Michelle Makarem",
    email: "makaremmichelle7@gmail.com",
    timezone: tutorTimezone,
    timezoneSource: "admin",
  };
});

afterEach(() => {
  cleanup();
});

afterAll(() => {
  process.env.TZ = originalTimezone;
});

describe("client availability calendar", () => {
  test("hides the prepaid hours pill when the portal already shows remaining credits", () => {
    render(<BookingCard hideTitle hideBookedSessions />);
    expect(screen.queryByText(/^\d+(\.\d+)? prepaid hours?$/i)).toBeNull();
    expect(screen.queryByText("Checking balance…")).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
  });

  test("asks for a tutor and duration before showing times", () => {
    render(<BookingCard />);
    expect(screen.queryByRole("button", { name: "1 hour" })).toBeNull();
    expect(screen.queryByText("Available times with Xavier")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Xavier\b/i }));
    expect(screen.getByRole("button", { name: "1 hour" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "1.5 hours" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "2 hours" })).toBeTruthy();
    expect(screen.queryByText("Available times with Xavier")).toBeNull();
  });

  test("shows enabled bookable dates, filters times by date, and preserves reserve action", async () => {
    render(<BookingCard />);
    chooseTutorAndDuration();

    await waitFor(() => {
      expect(screen.getByText("Available times with Xavier")).toBeTruthy();
    });

    const unavailableDate = new Date(firstSlotDate);
    unavailableDate.setDate(unavailableDate.getDate() + 1);
    expect(dayButton(firstSlotDate)?.hasAttribute("disabled")).toBe(false);
    expect(dayButton(unavailableDate)?.hasAttribute("disabled")).toBe(true);
    expect(screen.getByText(format(firstSlotDate, "EEEE, MMM d"))).toBeTruthy();
    expect(screen.getByText("12:30 AM")).toBeTruthy();
    expect(screen.queryByText(tutorTime(secondSlot))).toBeNull();

    fireEvent.click(dayButton(secondSlotDate)!);
    expect(screen.getByText(tutorTime(secondSlot))).toBeTruthy();
    expect(screen.queryByText(tutorTime(firstSlot))).toBeNull();

    fireEvent.click(screen.getByText(tutorTime(secondSlot)));
    expect(screen.getByRole("button", { name: "Reserve this session" })).toBeTruthy();
    const hint = screen.getByTestId("booking-calendar-hint");
    expect(hint.textContent).toMatch(/Dates with open times are available to select/);
    expect(hint.className).toMatch(/mt-3/);
    expect(screen.getByTestId("booking-calendar").className).toMatch(/overflow-visible/);
  });

  test("does not show a calendar when the provider is disconnected", () => {
    mocks.tutorsQuery.data = [
      {
        id: "tutor-xavier",
        name: "Xavier Morales",
        title: "SAT Tutor",
        photoUrl: null,
        biography: "Xavier helps students strengthen SAT reasoning.",
        subjects: ["SAT", "Math"],
        calendarStatus: "disconnected",
        providerStatus: "disconnected",
        bookable: false,
      },
    ];
    mocks.availabilityQuery.data = {
      tutor: { timezone: tutorTimezone },
      providerStatus: "disconnected",
      slots: [],
    };

    render(<BookingCard />);
    chooseTutorAndDuration();

    expect(screen.getAllByText("Availability coming soon").length).toBeGreaterThan(0);
    expect(screen.queryByText("Calendar disconnected")).toBeNull();
    expect(screen.queryByText("Dates with open times are available to select.")).toBeNull();
  });

  test("shows fixed times when the calendar is disconnected", async () => {
    mocks.availabilityQuery.data = {
      tutor: { timezone: tutorTimezone },
      providerStatus: "disconnected",
      slots: [firstSlot],
    };

    render(<BookingCard />);
    chooseTutorAndDuration();

    await waitFor(() => {
      expect(screen.getByText("Available times with Xavier")).toBeTruthy();
    });
    expect(screen.queryByText("Availability coming soon")).toBeNull();
    expect(screen.queryByText("Calendar disconnected")).toBeNull();
    expect(screen.getByText(tutorTime(firstSlot))).toBeTruthy();
  });

  test("does not show Calendar disconnected when a bookable tutor still has open times", async () => {
    mocks.tutorsQuery.data = [
      {
        id: "tutor-sophia",
        name: "Sophia Lamas",
        title: "SAT English Tutor",
        photoUrl: null,
        biography: "Sophia coaches SAT English.",
        subjects: ["SAT"],
        calendarStatus: "connected",
        providerStatus: "connected",
        bookable: true,
      },
    ];
    mocks.availabilityQuery.data = {
      tutor: { timezone: tutorTimezone },
      providerStatus: "disconnected",
      slots: [firstSlot],
    };

    render(<BookingCard />);
    chooseTutorAndDuration(/Sophia/, "1.5 hours");

    await waitFor(() => {
      expect(screen.getByText("Available times with Sophia")).toBeTruthy();
    });
    expect(screen.getByText("Available to book")).toBeTruthy();
    expect(screen.queryByText("Calendar disconnected")).toBeNull();
    expect(screen.getByText(tutorTime(firstSlot))).toBeTruthy();
  });
  test("shows tutor biography and switches calendars between tutors", async () => {
    mocks.tutorsQuery.data = [
      {
        id: "tutor-xavier",
        name: "Xavier Morales",
        title: "SAT Tutor",
        photoUrl: null,
        biography: "Xavier helps students strengthen SAT reasoning.",
        subjects: ["SAT", "Math"],
        calendarStatus: "connected",
        providerStatus: "connected",
      },
      {
        id: "tutor-eunice",
        name: "Eunice Chon",
        title: "Scholarship Tutor",
        photoUrl: null,
        biography: "Eunice coaches scholarship and admissions work.",
        subjects: ["Scholarships"],
        calendarStatus: "connected",
        providerStatus: "connected",
      },
    ];

    render(<BookingCard />);
    expect(screen.queryByText("Xavier helps students strengthen SAT reasoning.")).toBeNull();
    fireEvent.click(screen.getByTestId("booking-tutor-bio-tutor-xavier"));
    expect(screen.getByText("Xavier helps students strengthen SAT reasoning.")).toBeTruthy();
    expect(screen.queryByText("Eunice coaches scholarship and admissions work.")).toBeNull();
    fireEvent.click(screen.getByTestId("booking-tutor-bio-tutor-eunice"));
    expect(screen.getByText("Eunice coaches scholarship and admissions work.")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Eunice" })).toBeNull();

    chooseTutorAndDuration(/Eunice/);
    await waitFor(() => {
      expect(screen.getByText("Available times with Eunice")).toBeTruthy();
    });
  });

  test("shows Victoria's tagline and collapsed bio, and hides the control when a bio is empty", () => {
    mocks.tutorsQuery.data = [
      {
        id: "tutor-xavier",
        name: "Xavier Morales",
        title: "College Consulting Tutor",
        photoUrl: "/media/team/xavier-morales.jpg",
        biography: "Xavier is a 2024 graduate of Harvard where he studied Applied Math, Economics, and Philosophy.",
        tagline: "Harvard Math, Econ and CS '24, Rhodes Scholar Oxford MA Philosophy '26, Quant Finance",
        subjects: ["College Consulting"],
        calendarStatus: "connected",
        providerStatus: "connected",
        serviceName: "College Consulting",
        hourlyRateCents: 20000,
        bookable: true,
      },
      {
        id: "tutor-victoria",
        name: "Victoria Wijerathnayapa",
        title: "College Consulting Tutor",
        photoUrl: "/media/team/victoria.jpg",
        biography:
          "Victoria graduated from Harvard in 2025 in Neuroscience and Education, after also being admitted to Brown and Yale. She makes learning engaging through evidence-based strategies, and has mentored students with the Japan-America Academic Center in Boston since 2023 and taught 500+ English lessons to international students. She is now an Operations & Business Development Associate at Todaydream.",
        tagline: "Harvard Neuroscience & Education '25, Instructional Design, Youth Mentor",
        subjects: ["College Consulting"],
        calendarStatus: "disconnected",
        providerStatus: "disconnected",
        serviceName: "College Consulting",
        hourlyRateCents: 13000,
        bookable: false,
      },
      {
        id: "tutor-blank",
        name: "Blank Tutor",
        title: "Tutor",
        photoUrl: null,
        biography: "   ",
        tagline: "",
        subjects: ["College Consulting"],
        calendarStatus: "connected",
        providerStatus: "connected",
        serviceName: "College Consulting",
        hourlyRateCents: 13000,
        bookable: true,
      },
    ];

    render(<BookingCard />);
    expect(
      screen.getByText(
        "Harvard Math, Econ and CS '24, Rhodes Scholar Oxford MA Philosophy '26, Quant Finance",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/2024 graduate of Harvard/)).toBeNull();
    expect(
      screen.getByText("Harvard Neuroscience & Education '25, Instructional Design, Youth Mentor"),
    ).toBeTruthy();
    expect(screen.queryByText(/admitted to Brown and Yale/)).toBeNull();
    fireEvent.click(screen.getByTestId("booking-tutor-bio-tutor-victoria"));
    expect(screen.getByText(/admitted to Brown and Yale/)).toBeTruthy();
    expect(screen.getByText("Availability coming soon")).toBeTruthy();
    expect(screen.queryByText(/Not bookable until Google Calendar is connected/)).toBeNull();
    expect(screen.queryByTestId("booking-tutor-bio-tutor-blank")).toBeNull();
    const photo = screen.getByRole("button", { name: /^Victoria\b/i }).querySelector("img");
    expect(photo?.getAttribute("src")).toBe("/media/portal/victoria.jpg");
    expect(photo?.className).toContain("object-cover");
    expect(photo?.className).toContain("object-center");
    expect(photo?.className).toContain("max-w-28");
    expect(screen.getByRole("button", { name: /^Victoria\b/i })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Victoria" })).toBeNull();
    expect(screen.queryByText(/unlock after a verified Stripe payment/)).toBeNull();
    expect(screen.queryByText(/checked against their live Google Calendar/)).toBeNull();
    expect(screen.queryByText(/checked against that tutor/)).toBeNull();
  });

  test("sends a short-credit client to checkout for the chosen tutor and length", async () => {
    const checkoutBodies: unknown[] = [];
    const assign = vi.fn();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/payments/checkout")) {
        checkoutBodies.push(JSON.parse(String(init?.body ?? "{}")));
        return {
          ok: true,
          json: async () => ({ url: "https://checkout.stripe.test/cs_test", paymentId: "pay_1" }),
        };
      }
      return { ok: true, json: async () => ({ remainingHours: 0, purchasedHours: 0 }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    const originalLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        assign,
        search: "",
        pathname: "/portal",
        href: "http://localhost/portal",
      },
    });
    mocks.tutorsQuery.data = [
      {
        id: "tutor-xavier",
        name: "Xavier Morales",
        title: "SAT Tutor",
        photoUrl: null,
        biography: "Xavier helps students strengthen SAT reasoning.",
        subjects: ["SAT", "Math"],
        calendarStatus: "connected",
        providerStatus: "connected",
        prepaidHours: 0,
      },
      {
        id: "tutor-eunice",
        name: "Eunice Chon",
        title: "SAT Tutor",
        photoUrl: null,
        biography: "Eunice coaches SAT sessions.",
        subjects: ["SAT"],
        calendarStatus: "connected",
        providerStatus: "connected",
        prepaidHours: 0,
      },
    ];

    const slotDate = new Date();
    slotDate.setUTCDate(slotDate.getUTCDate() + 3);
    slotDate.setUTCHours(15, 0, 0, 0);
    const slot = slotDate.toISOString();
    mocks.availabilityQuery.data = {
      tutor: { timezone: "America/New_York" },
      providerStatus: "connected",
      slots: [slot],
    };
    mocks.currentUser = {
      ...mocks.currentUser,
      id: "bf530aa6-faaa-43df-b3cf-140026f3313e",
      displayName: "Sophia Sleiman",
      email: "sophia.sleiman@example.invalid",
      timezone: "America/New_York",
    };

    try {
      render(<BookingCard />);
      fireEvent.click(screen.getByRole("button", { name: /^Xavier\b/i }));
      fireEvent.click(screen.getByRole("button", { name: "1.5 hours" }));
      const slotLabel = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(slot));
      fireEvent.click(screen.getByText(slotLabel));

      await waitFor(() => {
        expect(screen.getByTestId("button-booking-direct-checkout")).toBeTruthy();
      });
      expect(screen.queryByRole("link", { name: /Purchase SAT hours/i })).toBeNull();
      expect(screen.queryByRole("link", { name: /Purchase College Consulting hours/i })).toBeNull();
      expect(screen.queryByText(/full price list/i)).toBeTruthy();
      expect(screen.queryByText(/unlock after a verified Stripe payment/)).toBeNull();
      expect(screen.queryByText(/checked against their live Google Calendar/)).toBeNull();
      expect(screen.queryByText(/checked against that tutor/)).toBeNull();
      expect(screen.queryByText(/Choose Eunice, Victoria, or Xavier, then/)).toBeNull();
      expect(screen.queryByText(/Hours stay with the tutor you buy them for/)).toBeNull();
      expect(screen.queryByText(/Nika is \$100\/hour/)).toBeNull();
      fireEvent.click(screen.getByTestId("button-booking-direct-checkout"));
      await waitFor(() => {
        expect(checkoutBodies).toEqual([
          {
            tutorProfileId: "tutor-xavier",
            durationMinutes: 90,
            startTime: slot,
          },
        ]);
      });
      expect(JSON.stringify(checkoutBodies[0])).not.toMatch(/amountCents|priceCents|unitAmount/);
      expect(assign).toHaveBeenCalledWith("https://checkout.stripe.test/cs_test");
      expect(screen.getByRole("button", { name: /^Eunice\b/i })).toBeTruthy();
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  test("does not treat a reserved prepaid hour as an unpaid purchase", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ remainingHours: 0, purchasedHours: 1, usedHours: 1 }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const futureStart = new Date();
    futureStart.setDate(futureStart.getDate() + 3);
    mocks.sessionsQuery.data = [
      {
        id: "session-future",
        title: "Upcoming SAT session",
        dateTime: futureStart.toISOString(),
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Xavier Morales",
        tutorProfileId: "tutor-xavier",
        meetingUrl: null,
        calendarEventUrl: null,
      },
    ];

    render(<BookingCard />);
    chooseTutorAndDuration();

    await waitFor(() => {
      expect(screen.getByTestId("booking-credit-reserved")).toBeTruthy();
    });
    expect(
      screen.queryByText(/You need a prepaid SAT credit before reserving/i),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Reserve this session" })).toBeNull();
    expect(screen.getAllByRole("button", { name: /Change time/i }).length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });

  test("remaining 0 with a reserved upcoming SAT session still confirms a new time", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ remainingHours: 0, purchasedHours: 1, usedHours: 1 }),
    });
    vi.stubGlobal("fetch", fetchMock);
    mocks.sessionsQuery.data = [
      {
        id: "session-michelle-sep19",
        title: "Michelle’s SAT Session with Xavier",
        dateTime: "2027-09-19T11:00:00.000Z",
        timezone: "Asia/Dubai",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Xavier Morales",
        tutorProfileId: "tutor-xavier",
        meetingUrl: null,
        calendarEventUrl: null,
      },
    ];

    render(<BookingCard initialRemainingHours={0} initialPurchasedHours={1} />);
    chooseTutorAndDuration();

    await waitFor(() => {
      expect(screen.getByTestId("booking-credit-reserved")).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId("button-change-session-time-session-michelle-sep19"));
    expect(screen.getByText(/prepaid hour stays reserved while you reschedule/i)).toBeTruthy();
    expect(screen.queryByText(/You need a prepaid SAT credit before reserving/i)).toBeNull();
    expect(screen.queryByTestId("booking-credit-reserved")).toBeNull();

    fireEvent.click(screen.getByText("12:30 AM"));
    const confirm = screen.getByRole("button", { name: "Confirm new time" });
    expect(confirm.hasAttribute("disabled")).toBe(false);
    fireEvent.click(confirm);
    expect(mocks.rescheduleBooking.mutate).toHaveBeenCalledWith(
      { sessionId: "session-michelle-sep19", data: { startTime: firstSlot } },
      expect.any(Object),
    );
    expect(mocks.createBooking.mutate).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  test("remaining credit after cancel-restore unlocks booking instead of change-time copy", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ remainingHours: 1, purchasedHours: 1, usedHours: 0 }),
    });
    vi.stubGlobal("fetch", fetchMock);
    mocks.sessionsQuery.data = [];

    render(<BookingCard />);
    chooseTutorAndDuration();

    await waitFor(() => {
      expect(screen.getByTestId("booking-credit-available")).toBeTruthy();
    });
    expect(screen.getAllByText(/1 prepaid hour/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/You need a prepaid SAT credit before reserving/i)).toBeNull();
    expect(screen.queryByTestId("booking-credit-reserved")).toBeNull();
    expect(screen.queryByRole("button", { name: /Change time/i })).toBeNull();
    expect(screen.getByTestId("booking-empty-sessions").textContent).toMatch(/remaining credit/i);
    fireEvent.click(screen.getByText("12:30 AM"));
    expect(screen.getByRole("button", { name: "Reserve this session" }).hasAttribute("disabled")).toBe(false);
    vi.unstubAllGlobals();
  });

  test("dashboard remaining credit unlocks booking even if the credits fetch fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    mocks.sessionsQuery.data = [];

    render(<BookingCard initialRemainingHours={1} initialPurchasedHours={1} />);
    chooseTutorAndDuration();

    await waitFor(() => {
      expect(screen.getByTestId("booking-credit-available")).toBeTruthy();
    });
    expect(screen.queryByText(/You need a prepaid SAT credit before reserving/i)).toBeNull();
    fireEvent.click(screen.getByText("12:30 AM"));
    expect(screen.getByRole("button", { name: "Reserve this session" }).hasAttribute("disabled")).toBe(false);
    vi.unstubAllGlobals();
  });

  test("spent credit with no upcoming session does not tell the client to change time", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ remainingHours: 0, purchasedHours: 1, usedHours: 1 }),
    });
    vi.stubGlobal("fetch", fetchMock);
    mocks.sessionsQuery.data = [];

    render(<BookingCard />);
    chooseTutorAndDuration();

    await waitFor(() => {
      expect(screen.getByTestId("booking-credit-spent")).toBeTruthy();
    });
    expect(screen.queryByTestId("booking-credit-reserved")).toBeNull();
    expect(screen.queryByRole("button", { name: /Change time/i })).toBeNull();
    expect(screen.getByTestId("booking-empty-sessions").textContent).toMatch(/No prepaid sessions reserved yet/i);
    fireEvent.click(screen.getByText("12:30 AM"));
    expect(screen.queryByRole("button", { name: "Reserve this session" })).toBeNull();
    vi.unstubAllGlobals();
  });

  test("a past reserved session does not unlock Change time when remaining is 0", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ remainingHours: 0, purchasedHours: 1, usedHours: 1 }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const pastStart = new Date();
    pastStart.setHours(pastStart.getHours() - 3);
    mocks.sessionsQuery.data = [
      {
        id: "session-past",
        title: "Past SAT session",
        dateTime: pastStart.toISOString(),
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Xavier Morales",
        tutorProfileId: "tutor-xavier",
        meetingUrl: null,
        calendarEventUrl: null,
      },
    ];

    render(<BookingCard initialRemainingHours={0} initialPurchasedHours={1} />);
    chooseTutorAndDuration();
    fireEvent.click(screen.getByTestId("session-list-show-more"));

    await waitFor(() => {
      expect(screen.getByTestId("booking-credit-spent")).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: /Change time/i })).toBeNull();
    expect(screen.getByText("Past sessions cannot be cancelled or rescheduled.")).toBeTruthy();
    vi.unstubAllGlobals();
  });

  test("lists the Oct 2 Tokyo meeting as 9:00 PM JST instead of 8:00 AM Tokyo", () => {
    mocks.sessionsQuery.data = [
      {
        id: "1cc3dea5-9532-4dc2-9cea-3d1e5d65d119",
        title: "Taito’s SAT Session with Eunice",
        dateTime: "2027-10-02T12:00:00.000Z",
        timezone: "Asia/Tokyo",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Eunice Chon",
        tutorProfileId: "tutor-eunice",
        meetingUrl: null,
        calendarEventUrl: null,
      },
    ];

    render(<BookingCard />);

    expect(screen.getByText("Taito’s SAT Session with Eunice")).toBeTruthy();
    expect(screen.getByText(/9:00–10:00 PM JST/)).toBeTruthy();
    expect(screen.queryByText(/8:00\s*AM/)).toBeNull();
    expect(screen.queryByText(/8:00 AM.*Tokyo|Tokyo.*8:00 AM/i)).toBeNull();
  });

  test("hides cancel and reschedule for past sessions and keeps them for upcoming ones", () => {
    const pastStart = new Date();
    pastStart.setHours(pastStart.getHours() - 3);
    const futureStart = new Date();
    futureStart.setDate(futureStart.getDate() + 3);
    mocks.sessionsQuery.data = [
      {
        id: "session-past",
        title: "Past SAT session",
        dateTime: pastStart.toISOString(),
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Xavier Morales",
        tutorProfileId: "tutor-xavier",
        meetingUrl: null,
        calendarEventUrl: null,
      },
      {
        id: "session-future",
        title: "Upcoming SAT session",
        dateTime: futureStart.toISOString(),
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Xavier Morales",
        tutorProfileId: "tutor-xavier",
        meetingUrl: null,
        calendarEventUrl: null,
      },
    ];

    render(<BookingCard />);

    expect(screen.getByText("Upcoming SAT session")).toBeTruthy();
    expect(screen.queryByText("Past SAT session")).toBeNull();
    fireEvent.click(screen.getByTestId("session-list-show-more"));
    expect(screen.getByText("Past SAT session")).toBeTruthy();
    expect(screen.getByText("Past sessions cannot be cancelled or rescheduled.")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Change time/i })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /Cancel/i })).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: /Cancel/i }));
    expect(mocks.cancelBooking.mutate).toHaveBeenCalledWith(
      { sessionId: "session-future", data: { reason: "Cancelled by student" } },
      expect.any(Object),
    );
  });

  test("dedupes the same meeting and shows three upcoming booked sessions by default", () => {
    const dates = ["2027-10-02", "2027-10-09", "2027-10-16", "2027-10-23"];
    mocks.sessionsQuery.data = dates.flatMap((dateKey) => [
      {
        id: `tokyo-${dateKey}`,
        title: `Taito SAT ${dateKey}`,
        dateTime: `${dateKey}T12:00:00.000Z`,
        timezone: "Asia/Tokyo",
        durationMinutes: 60,
        subject: "SAT",
        bookingStatus: "confirmed",
        tutorName: "Eunice Chon",
        tutor: { id: "eunice", name: "Eunice Chon" },
        tutorProfileId: "tutor-eunice",
        meetingUrl: "https://meet.google.com/rih-iayt-okb",
        calendarEventUrl: null,
      },
      {
        id: `eastern-${dateKey}`,
        title: `Taito SAT ${dateKey} ET`,
        dateTime: `${dateKey}T16:00:00.000Z`,
        timezone: "America/New_York",
        durationMinutes: 60,
        subject: "SAT",
        bookingStatus: "confirmed",
        tutorName: "Eunice Chon",
        tutor: { id: "eunice", name: "Eunice Chon" },
        tutorProfileId: "tutor-eunice",
        meetingUrl: "https://meet.google.com/rih-iayt-okb",
        calendarEventUrl: null,
      },
    ]);

    render(<BookingCard />);

    expect(screen.getByText("Taito SAT 2027-10-02")).toBeTruthy();
    expect(screen.getByText("Taito SAT 2027-10-09")).toBeTruthy();
    expect(screen.getByText("Taito SAT 2027-10-16")).toBeTruthy();
    expect(screen.queryByText("Taito SAT 2027-10-23")).toBeNull();
    expect(screen.queryByText("Taito SAT 2027-10-02 ET")).toBeNull();
    fireEvent.click(screen.getByTestId("session-list-show-more"));
    expect(screen.getByText("Taito SAT 2027-10-23")).toBeTruthy();
    expect(screen.queryByText("Taito SAT 2027-10-23 ET")).toBeNull();
  });

  test("shows Nika by first name at $150 an hour", () => {
    mocks.tutorsQuery.data = [
      {
        id: "tutor-eunice",
        name: "Eunice Chon",
        title: "SAT Tutor",
        photoUrl: null,
        biography: "Eunice coaches SAT sessions.",
        subjects: ["SAT"],
        calendarStatus: "connected",
        providerStatus: "connected",
        serviceName: "SAT",
        hourlyRateCents: 15000,
        bookable: true,
      },
      {
        id: "tutor-nika",
        name: "Nika Raiffe",
        title: "SAT Tutor",
        photoUrl: "/media/team/nika-raiffe.png",
        biography: "Nika is a senior studying political science.",
        tagline: "Columbia and Sciences Po",
        subjects: ["SAT"],
        calendarStatus: "disconnected",
        providerStatus: "disconnected",
        serviceName: "SAT",
        hourlyRateCents: 15000,
        bookable: false,
      },
    ];

    render(<BookingCard />);
    expect(screen.getByRole("button", { name: /^Nika\b/i })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Nika" })).toBeNull();
    expect(screen.getByText("Availability coming soon")).toBeTruthy();
    expect(screen.queryByText(/\$150\/hr/)).toBeNull();
    expect(screen.queryByText("Nika Raiffe")).toBeNull();
  });

  test("hides a cancelled Sep 7 Xavier session from Your booked sessions", () => {
    mocks.sessionsQuery.data = [
      {
        id: "e66d31e8-b953-4a0c-a067-f30f142b4461",
        title: "SAT capability test — Xavier",
        dateTime: "2026-09-07T20:00:00.000Z",
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "cancelled",
        tutorName: "Xavier Morales",
        tutorProfileId: "tutor-xavier",
        meetingUrl: null,
        calendarEventUrl: null,
      },
      {
        id: "session-live",
        title: "Upcoming SAT session",
        dateTime: "2027-10-09T16:00:00.000Z",
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Xavier Morales",
        tutorProfileId: "tutor-xavier",
        meetingUrl: null,
        calendarEventUrl: null,
      },
    ];

    render(<BookingCard />);

    expect(screen.getByText("Your booked sessions")).toBeTruthy();
    expect(screen.getByText("Upcoming SAT session")).toBeTruthy();
    expect(screen.queryByText("SAT capability test — Xavier")).toBeNull();
  });

  test("a College Consulting fallback session does not use an SAT title", () => {
    render(
      <BookingCard
        collegeConsulting
        fallbackSessions={[
          {
            id: "consult-untitled",
            dateTime: "2027-10-21T22:05:00.000Z",
            timezone: "America/New_York",
            durationMinutes: 60,
            bookingStatus: "confirmed",
          },
        ]}
      />,
    );
    expect(screen.getByText("College Consulting session")).toBeTruthy();
    expect(screen.queryByText("SAT session")).toBeNull();
  });

  test("shows Nika's shared Meet on Neel's session card", () => {
    mocks.sessionsQuery.data = [
      {
        id: "neel-nika",
        title: "Neel’s College Consulting Session with Nika",
        dateTime: "2027-10-21T22:05:00.000Z",
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Nika Raiffe",
        tutorProfileId: "tutor-nika",
        meetingUrl: null,
        calendarEventUrl: null,
      },
      {
        id: "neel-eunice",
        title: "Neel’s College Consulting Session with Eunice",
        dateTime: "2027-10-22T20:00:00.000Z",
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Eunice Chon",
        tutorProfileId: "tutor-eunice",
        meetingUrl: null,
        calendarEventUrl: null,
      },
    ];

    const previousUserId = mocks.currentUser.id;
    mocks.currentUser.id = NEEL_DHARNI_USER_ID;
    try {
      render(<BookingCard collegeConsulting />);

      expect(screen.getByTestId("session-meet-url-neel-nika").textContent).toBe(
        "https://meet.google.com/rih-iayt-okb",
      );
      expect(screen.getByRole("link", { name: "Meet" }).getAttribute("href")).toBe(
        "https://meet.google.com/rih-iayt-okb",
      );
      expect(screen.queryByTestId("session-meet-url-neel-eunice")).toBeNull();
    } finally {
      mocks.currentUser.id = previousUserId;
    }
  });

  test("shows Michelle's dedicated Meet on a Sophia Lamas session card", () => {
    const sophiaRoom = "https://meet.google.com/ase-tqtz-ywj";
    mocks.sessionsQuery.data = [
      {
        id: "michelle-sophia-lamas",
        title: "Michelle’s SAT Session with Sophia",
        dateTime: "2027-11-20T17:00:00.000Z",
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Sophia Lamas",
        tutorProfileId: "tutor-sophia-lamas",
        meetingUrl: null,
        calendarEventUrl: null,
      },
      {
        id: "michelle-xavier",
        title: "Michelle’s SAT Session with Xavier",
        dateTime: "2027-11-15T17:00:00.000Z",
        timezone: "America/New_York",
        durationMinutes: 60,
        bookingStatus: "confirmed",
        tutorName: "Xavier Morales",
        tutorProfileId: "tutor-xavier",
        meetingUrl: "https://meet.google.com/rih-iayt-okb",
        calendarEventUrl: null,
      },
    ];

    render(<BookingCard />);

    expect(screen.getByTestId("session-meet-url-michelle-sophia-lamas").textContent).toBe(
      sophiaRoom,
    );
    const sophiaMeet = screen.getAllByRole("link", { name: "Meet" }).find((link) =>
      link.getAttribute("href") === sophiaRoom,
    );
    expect(sophiaMeet).toBeTruthy();
    expect(sophiaMeet?.getAttribute("href")).not.toBe("https://meet.google.com/xqq-zivk-ewx");
    expect(sophiaMeet?.getAttribute("href")).not.toBe("https://meet.google.com/rih-iayt-okb");
    expect(screen.queryByTestId("session-meet-url-michelle-xavier")).toBeNull();
    const xavierMeet = screen.getAllByRole("link", { name: "Meet" }).find((link) =>
      link.getAttribute("href") === "https://meet.google.com/rih-iayt-okb",
    );
    expect(xavierMeet).toBeTruthy();
  });

  test("Victoria coming soon shows her rate and hides slots and reserve", async () => {
    mocks.tutorsQuery.data = [
      {
        id: "tutor-victoria",
        name: "Victoria Wijerathnayapa",
        title: "SAT Tutor",
        photoUrl: null,
        biography: null,
        subjects: ["SAT"],
        calendarStatus: "disconnected",
        providerStatus: "disconnected",
        hourlyRateCents: 13000,
        bookable: false,
        comingSoon: true,
        serviceName: "SAT",
      },
      {
        id: "tutor-xavier",
        name: "Xavier Morales",
        title: "SAT Tutor",
        photoUrl: null,
        biography: null,
        subjects: ["SAT"],
        calendarStatus: "connected",
        providerStatus: "connected",
        hourlyRateCents: 20000,
        bookable: true,
        comingSoon: false,
        serviceName: "SAT",
      },
    ];
    render(<BookingCard />);
    fireEvent.click(screen.getByRole("button", { name: /^Victoria\b/i }));
    expect(screen.getByTestId("booking-tutor-coming-soon").textContent).toMatch(/Coming soon/);
    expect(screen.getByTestId("booking-tutor-coming-soon").textContent).toMatch(
      /Victoria is on your roster/,
    );
    expect(screen.getByTestId("booking-tutor-coming-soon").textContent).not.toMatch(/\$130\/hr/);
    expect(screen.getByTestId("booking-tutor-coming-soon").textContent).not.toMatch(
      /Google Calendar/,
    );
    expect(screen.queryByText("Available times with Victoria")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reserve this session" })).toBeNull();
    chooseTutorAndDuration(/^Xavier\b/i);
    await waitFor(() => {
      expect(screen.getByText("Available times with Xavier")).toBeTruthy();
    });
  });
});
