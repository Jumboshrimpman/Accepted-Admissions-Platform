import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Dashboard } from "@workspace/api-client-react";

const mocks = vi.hoisted(() => ({
  queryClient: {
    invalidateQueries: vi.fn(),
  },
  dashboard: null as Dashboard | null,
  queue: [] as Array<{
    id: string;
    attemptId: string;
    questionId: string;
    studentName: string;
    skill: string;
    reason: string;
    prediction: string | null;
    finalAnswer: string | null;
    status: "open" | "reviewed";
    tutorNote: string | null;
  }>,
  updateReview: {
    isPending: false,
    mutate: vi.fn(),
  },
  billingPayments: [] as Array<{
    id: string;
    purchasedAt: string;
    label: string;
    service: string;
    tutorName: string | null;
    hours: number | null;
    sessionTitle: string | null;
    sessionStart: string | null;
    amountCents: number | null;
    status: string;
    documentUrl?: string | null;
  }>,
  customFetch: vi.fn(async () => ({ assignmentId: "quiz", studentResolvedAt: null })),
}));

vi.mock("@workspace/api-client-react", () => ({
  getGetDashboardQueryKey: () => ["dashboard"],
  getGetFinancialsQueryKey: () => ["financials"],
  getGetBillingHistoryQueryKey: () => ["billing-history"],
  useGetBillingHistory: () => ({
    data: { readOnly: false, payments: mocks.billingPayments },
    isLoading: false,
    error: null,
  }),
  getListReviewQueueQueryKey: () => ["review-queue"],
  getGetBookingAvailabilityQueryKey: () => ["availability"],
  getListBookingSessionsQueryKey: () => ["sessions"],
  useGetDashboard: () => ({
    data: mocks.dashboard,
    isLoading: false,
    error: null,
  }),
  useListReviewQueue: () => ({
    data: mocks.queue,
    isLoading: false,
  }),
  useUpdateReviewQueueItem: () => mocks.updateReview,
  useGetCurrentUser: () => ({
    data: { role: "tutor" },
  }),
  useListCalendarConnections: () => ({
    data: [],
    isLoading: false,
    refetch: vi.fn(async () => undefined),
  }),
  useDisconnectCalendar: () => ({
    isPending: false,
    mutate: vi.fn(),
  }),
  useListBookingTutors: () => ({
    data: [],
    isLoading: false,
  }),
  useListBookingSessions: () => ({
    data: [],
    isLoading: false,
  }),
  useGetBookingAvailability: () => ({
    data: null,
    isLoading: false,
  }),
  useCreateBookingSession: () => ({
    isPending: false,
    mutate: vi.fn(),
  }),
  useCancelBookingSession: () => ({
    isPending: false,
    mutate: vi.fn(),
  }),
  useRescheduleBookingSession: () => ({
    isPending: false,
    mutate: vi.fn(),
  }),
  customFetch: (...args: unknown[]) => mocks.customFetch(...args),
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => mocks.queryClient,
}));

vi.mock("wouter", () => ({
  Link: ({ href, children, ...props }: { href: string; children: unknown }) => (
    <a href={href} {...props}>
      {children as never}
    </a>
  ),
  useLocation: () => ["/portal", vi.fn()],
}));

import FallWelcomeDashboard, { ClientDashboardView } from "./fall-welcome-dashboard";
import TutorDashboard from "@/pages/tutor/dashboard";

function dashboardForRole(
  role: "student" | "tutor" | "viewer",
): Dashboard {
  const isTutor = role === "tutor";
  return {
    user: {
      id: `${role}-user`,
      displayName: role === "viewer" ? "Parent Viewer" : isTutor ? "Eunice Chon" : "Taito Goto",
      email: `${role}@example.invalid`,
      role,
      avatarUrl: null,
      ...(role === "viewer"
        ? {
            viewingAs: {
              id: "student-user",
              displayName: "Taito Goto",
              email: "taito0525@gmail.com",
              timezone: "Asia/Tokyo",
            },
          }
        : {}),
    },
    welcomeMessage: "Your Fall program is ready.",
    courses: [
      {
        id: "course-fall",
        title: "Fall 2026 SAT & IELTS",
        subject: "SAT & IELTS",
        term: "Fall 2026",
        status: "active",
        sessionCount: 2,
        completedSessionCount: 0,
        tutors: isTutor
          ? []
          : [
              {
                id: "eunice",
                name: "Eunice Chon",
                specialty: "SAT Tutor",
                avatarUrl: null,
              },
              {
                id: "nika",
                name: "Nika Raiffe",
                specialty: "English Tutor",
                avatarUrl: null,
              },
            ],
      },
    ],
    upcomingSessions: isTutor
      ? [
          {
            id: "session-sat",
            courseId: "course-fall",
            dateTime: "2026-10-02T12:00:00.000Z",
            timezone: "Asia/Tokyo",
            durationMinutes: 60,
            subject: "SAT",
            title: "Taito’s SAT Session with Eunice",
            status: "published",
            meetingUrl: "https://meet.google.com/sat-room",
            calendarEventUrl: "https://calendar.google.com/calendar/r/day?date=20261002",
            tutor: { id: "tutor-user", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null },
            student: { id: "student", name: "Taito Goto" },
          },
        ]
      : [
          {
            id: "session-sat",
            courseId: "course-fall",
            dateTime: "2026-10-02T12:00:00.000Z",
            timezone: "Asia/Tokyo",
            durationMinutes: 60,
            subject: "SAT",
            title: "Taito’s SAT Session with Eunice",
            status: "published",
            meetingUrl: "https://meet.google.com/sat-room",
            calendarEventUrl: "https://calendar.google.com/calendar/r/day?date=20261002",
            tutor: { id: "tutor", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null },
            student: { id: role === "viewer" ? "student-user" : `${role}-user`, name: "Taito Goto" },
          },
          {
            id: "session-ielts",
            courseId: "course-fall",
            dateTime: "2026-10-23T12:00:00.000Z",
            timezone: "Asia/Tokyo",
            durationMinutes: 60,
            subject: "IELTS",
            title: "Taito’s English Session with Nika",
            status: "published",
            meetingUrl: "https://meet.google.com/ielts-room",
            calendarEventUrl: "https://calendar.google.com/calendar/r/day?date=20261023",
            tutor: { id: "tutor-2", name: "Nika Raiffe", specialty: "IELTS Tutor", avatarUrl: null },
            student: { id: role === "viewer" ? "student-user" : `${role}-user`, name: "Taito Goto" },
          },
        ],
    assignments: isTutor
      ? []
      : [
          {
            id: "assignment-active",
            title: "Timed practice",
            subject: "SAT",
            status: "published",
            deadline: "2099-10-01T00:00:00.000Z",
            questionCount: 5,
            timeLimitMinutes: 20,
            attemptCount: 1,
            maxAttempts: 2,
            latestScore: null,
            latestAttemptId: "attempt-active",
            latestAttemptStatus: "active",
          },
          {
            id: "assignment-score",
            title: "Reading results",
            subject: "SAT",
            status: "published",
            deadline: null,
            questionCount: 5,
            timeLimitMinutes: 20,
            attemptCount: 1,
            maxAttempts: 2,
            latestScore: 85,
            latestAttemptId: "attempt-submitted",
            latestAttemptStatus: "submitted",
          },
          {
            id: "assignment-complete",
            title: "Completed without score",
            subject: "IELTS",
            status: "published",
            deadline: null,
            questionCount: 5,
            timeLimitMinutes: 20,
            attemptCount: 1,
            maxAttempts: 1,
            latestScore: null,
            latestAttemptId: "attempt-expired",
            latestAttemptStatus: "expired",
          },
          {
            id: "assignment-past-due",
            title: "Missed deadline",
            subject: "SAT",
            status: "published",
            deadline: "2000-01-01T00:00:00.000Z",
            questionCount: 5,
            timeLimitMinutes: 20,
            attemptCount: 0,
            maxAttempts: 1,
            latestScore: null,
            latestAttemptId: null,
            latestAttemptStatus: null,
          },
        ],
    recentScores: [],
    reviewSkills: [],
    credits: {
      purchasedHours: isTutor ? 0 : 4,
      usedHours: 0,
      remainingHours: isTutor ? 0 : 4,
      readOnly: role === "viewer",
      selfServeSatBooking: false,
      twelveSessionPlan: !isTutor,
    },
    progress: {
      totalSessions: isTutor ? 1 : 2,
      completedSessions: 0,
      averageScore: null,
      strengths: [],
      weaknesses: [],
    },
    assignedStudents: isTutor
      ? [
          {
            id: "student",
            name: "Taito Goto",
            courseId: "course-fall",
            courseTitle: "Fall 2026 SAT & IELTS",
            subject: "SAT",
          },
        ]
      : [],
    newSubmissions: [],
    openReviewCount: isTutor ? 1 : 0,
  } as unknown as Dashboard;
}

function tutorSubmission(attemptId: string, assignmentTitle: string, submittedAt: string) {
  return {
    attemptId,
    assignmentId: `assignment-${attemptId}`,
    assignmentTitle,
    studentUserId: "student",
    studentName: "Taito Goto",
    status: "submitted" as const,
    score: 80,
    submittedAt,
    reviewStatus: "new" as const,
    mistakeCount: 2,
    tutorNotes: null,
    analysisPreview: null,
    nextFocus: [],
    sessionOpener: null,
    skipRehash: [],
    sectionBreakdown: [],
    missClusters: [],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.billingPayments = [];
  mocks.queue = [
    {
      id: "queue-1",
      attemptId: "attempt-1",
      questionId: "question-1",
      studentName: "Taito Goto",
      skill: "Boundaries",
      reason: "Review the punctuation choice.",
      prediction: "A",
      finalAnswer: "B",
      status: "open",
      tutorNote: null,
    },
  ];
  mocks.updateReview.isPending = false;
});

afterEach(() => {
  cleanup();
});

describe("authenticated role dashboard flows", () => {
  test("student sees scoped sessions, meeting links, and every assignment status", () => {
    mocks.dashboard = dashboardForRole("student");
    render(<FallWelcomeDashboard />);

    expect(screen.queryByText(/October 2, 2026/)).toBeNull();
    fireEvent.click(screen.getByTestId("taito-fall-2026-sessions-toggle"));
    expect(screen.getAllByText(/October 2, 2026/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("English").length).toBeGreaterThan(0);
    expect(screen.getAllByText("9:00–10:00 PM JST").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /Open/i }).length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByTestId("off-platform-billing-note")).toBeNull();
    expect(screen.queryByText(/billing is handled off-platform/i)).toBeNull();
    expect(screen.queryByText(/handled offline/i)).toBeNull();
    expect(screen.queryByTestId("portal-payment-receipts")).toBeNull();
    expect(screen.queryByText("SAT session payment and receipts")).toBeNull();
    expect(screen.queryByText("Your SAT session payment")).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    expect(screen.getByTestId("client-quizzes").textContent).toContain("Quizzes");
    expect(screen.getByText("In progress")).toBeTruthy();
    expect(screen.queryByText("Past due")).toBeNull();
    fireEvent.click(screen.getByTestId("taito-fall-2026-quizzes-toggle"));
    expect(screen.getByText("Past due")).toBeTruthy();
    expect(screen.getByTestId("prework-deadline-assignment-active").textContent).toMatch(/Due before/);
    expect(screen.getByText("85%")).toBeTruthy();
    expect(screen.getByText("Complete")).toBeTruthy();
    expect(screen.queryByText("Your tutors")).toBeNull();
    expect(screen.queryByTestId("client-tutor-roster")).toBeNull();
    expect(screen.getByText("Welcome back, Taito.")).toBeTruthy();
    expect(screen.getByText("2027 curriculum")).toBeTruthy();
    expect(screen.getByText("Session roadmap")).toBeTruthy();
  });

  test("upcoming English pre-work sits at the top with its real count, due date, and start link", () => {
    const base = dashboardForRole("student");
    const fillers = ["Algebra drill", "Biology drill", "Chemistry drill", "History drill"].map(
      (title, index) => ({
        id: `filler-${index}`,
        title,
        subject: "SAT",
        status: "published" as const,
        deadline: null,
        questionCount: 2,
        timeLimitMinutes: 10,
        attemptCount: 0,
        maxAttempts: 1,
        latestScore: null,
        latestAttemptId: null,
        latestAttemptStatus: null,
      }),
    );
    mocks.dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: false },
      curriculumSessions: [
        {
          id: "english-oct-23",
          courseId: "course-fall",
          dateTime: "2099-10-23T16:00:00.000Z",
          timezone: "America/New_York",
          durationMinutes: 60,
          subject: "IELTS",
          title: "Taito’s English Session with Nika",
          status: "published",
          meetingUrl: "https://meet.google.com/ielts-room",
          calendarEventUrl: null,
          tutor: { id: "nika", name: "Nika Raiffe", specialty: "English Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Taito Goto" },
          readiness: "not_started",
          nextAction: "Take quiz",
          currentFocus: "English communication.",
          preparation: {
            id: "english-24",
            sessionId: "english-oct-23",
            deliveryPhase: "before_session",
            title: "IELTS-style diagnostic reading",
            subject: "IELTS",
            status: "published",
            deadline: null,
            questionCount: 24,
            timeLimitMinutes: 42,
            attemptCount: 0,
            maxAttempts: 1,
            latestScore: null,
            latestAttemptId: null,
            latestAttemptStatus: null,
          },
          latestResult: null,
        },
      ],
      assignments: [
        ...fillers,
        {
          id: "empty-english",
          sessionId: "english-oct-23",
          title: "IELTS-style diagnostic reading",
          subject: "IELTS",
          status: "published",
          deadline: null,
          questionCount: 0,
          timeLimitMinutes: 42,
          attemptCount: 0,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: null,
          latestAttemptStatus: null,
        },
        {
          id: "english-24",
          sessionId: "english-oct-23",
          deliveryPhase: "before_session",
          title: "IELTS-style diagnostic reading",
          subject: "IELTS",
          status: "published",
          deadline: null,
          questionCount: 24,
          timeLimitMinutes: 42,
          attemptCount: 0,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: null,
          latestAttemptStatus: null,
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);
    const quizzes = screen.getByTestId("client-quizzes");
    expect(quizzes.querySelector("[data-testid^='client-quiz-']")?.getAttribute("data-testid")).toBe(
      "client-quiz-english-24",
    );
    const english = screen.getByTestId("client-quiz-english-24");
    expect(english.textContent).toContain("24 questions");
    expect(english.textContent).toMatch(/Due before your session/i);
    expect(english.textContent).toContain("Start pre-work");
    expect(english.querySelector("a")?.getAttribute("href")).toBe("/portal/assignments/english-24");
    expect(screen.queryByTestId("client-quiz-empty-english")).toBeNull();
    expect(screen.getByTestId("featured-prework-summary").textContent).toContain("24 questions");
    expect(screen.getByTestId("featured-prework-deadline").textContent).toMatch(/Due before your session/i);
    expect(screen.getByTestId("prework-deadline-english-24").textContent).toBe(
      screen.getByTestId("featured-prework-deadline").textContent,
    );
  });

  test("off-platform student and parent mirror omit billing and deferred-prep lines", () => {
    const deferredPrep =
      "Homework was not finished. The live plan now carries the unfinished prep so the student and tutor can complete it together.";
    const base = dashboardForRole("student");
    mocks.dashboard = {
      ...base,
      assignments: [
        ...base.assignments,
        {
          id: "assignment-deferred",
          title: "The live plan handles the unfinished prep.",
          subject: "SAT",
          status: "published",
          deadline: "2099-10-01T00:00:00.000Z",
          questionCount: 4,
          timeLimitMinutes: 15,
          attemptCount: 0,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: null,
          latestAttemptStatus: null,
        },
      ],
      curriculumSessions: [
        {
          id: "session-sat",
          courseId: "course-fall",
          dateTime: "2026-10-02T12:00:00.000Z",
          timezone: "Asia/Tokyo",
          durationMinutes: 60,
          subject: "SAT",
          title: "Taito’s SAT Session with Eunice",
          status: "published",
          meetingUrl: "https://meet.google.com/sat-room",
          calendarEventUrl: null,
          tutor: { id: "eunice", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Taito Goto" },
          readiness: "not_started",
          nextAction: "Take quiz",
          currentFocus: "The live plan handles the unfinished prep",
          preparation: {
            id: "assignment-deferred",
            title: deferredPrep,
            latestAttemptStatus: null,
          },
          latestResult: null,
        },
      ],
    } as Dashboard;
    const { unmount } = render(<FallWelcomeDashboard />);

    expect(screen.queryByTestId("off-platform-billing-note")).toBeNull();
    expect(screen.queryByText(/billing/i)).toBeNull();
    expect(screen.queryByText(/handled offline/i)).toBeNull();
    expect(screen.queryByText(/unfinished prep/i)).toBeNull();
    expect(screen.queryByText(/live plan handles/i)).toBeNull();
    expect(screen.queryByText(/live plan now carries/i)).toBeNull();
    expect(screen.queryByRole("link", { name: /Purchase session credits/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Book a SAT session/i })).toBeNull();
    fireEvent.click(screen.getByTestId("taito-fall-2026-sessions-toggle"));
    expect(screen.getAllByText(/October 2, 2026/).length).toBeGreaterThan(0);
    unmount();

    mocks.dashboard = {
      ...mocks.dashboard,
      user: {
        id: "viewer-user",
        displayName: "Ryo",
        email: "ryo@jaac.co.jp",
        role: "viewer",
        avatarUrl: null,
        viewingAs: {
          id: "student-user",
          displayName: "Taito Goto",
          email: "taito0525@gmail.com",
          timezone: "Asia/Tokyo",
        },
      },
      credits: {
        ...base.credits,
        readOnly: true,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    expect(screen.getByRole("status").textContent).toContain("Viewing as Taito Goto");
    expect(screen.queryByTestId("off-platform-billing-note")).toBeNull();
    expect(screen.queryByText(/billing/i)).toBeNull();
    expect(screen.queryByText(/unfinished prep/i)).toBeNull();
    expect(screen.queryByText(/live plan handles/i)).toBeNull();
    expect(screen.queryByRole("link", { name: /Buy more SAT credits/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Book a SAT session/i })).toBeNull();
  });

  test("past-session quizzes show Complete and stay collapsed under Quizzes", () => {
    const now = Date.now();
    const past = new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString();
    const today = new Date(now).toISOString();
    const future = new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString();
    const base = dashboardForRole("student");
    const sessionFields = {
      courseId: "course-fall",
      durationMinutes: 60,
      subject: "SAT",
      status: "published" as const,
      meetingUrl: "https://meet.google.com/sat-room",
      calendarEventUrl: null,
      tutor: { id: "eunice", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null },
      student: { id: "student-user", name: "Taito Goto" },
      readiness: "not_started" as const,
      nextAction: "Take quiz",
      currentFocus: "SAT reasoning.",
      latestResult: null,
    };
    mocks.dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: false },
      user: { ...base.user, timezone: "Asia/Dubai" },
      assignments: [
        {
          id: "past-prework",
          sessionId: "past-session",
          title: "Yesterday pre-work",
          subject: "SAT",
          status: "published",
          deadline: null,
          questionCount: 5,
          timeLimitMinutes: 20,
          attemptCount: 0,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: null,
          latestAttemptStatus: null,
        },
        {
          id: "past-live",
          sessionId: "past-session",
          deliveryPhase: "during_session",
          title: "Yesterday in-session work",
          subject: "SAT",
          status: "published",
          deadline: null,
          questionCount: 4,
          timeLimitMinutes: 20,
          attemptCount: 1,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: "attempt-live",
          latestAttemptStatus: "active",
        },
        {
          id: "today-quiz",
          sessionId: "today-session",
          title: "Today pre-work",
          subject: "SAT",
          status: "published",
          deadline: null,
          questionCount: 5,
          timeLimitMinutes: 20,
          attemptCount: 0,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: null,
          latestAttemptStatus: null,
        },
        {
          id: "future-quiz",
          sessionId: "future-session",
          title: "Upcoming pre-work",
          subject: "SAT",
          status: "published",
          deadline: "2099-10-01T00:00:00.000Z",
          questionCount: 5,
          timeLimitMinutes: 20,
          attemptCount: 1,
          maxAttempts: 2,
          latestScore: null,
          latestAttemptId: "attempt-future",
          latestAttemptStatus: "paused",
        },
      ],
      curriculumSessions: [
        {
          ...sessionFields,
          id: "past-session",
          dateTime: past,
          timezone: "America/New_York",
          title: "Past SAT session",
          preparation: { id: "past-prework", title: "Yesterday pre-work", latestAttemptStatus: null },
        },
        {
          ...sessionFields,
          id: "today-session",
          dateTime: today,
          timezone: "America/New_York",
          title: "Today SAT session",
          preparation: { id: "today-quiz", title: "Today pre-work", latestAttemptStatus: null },
        },
        {
          ...sessionFields,
          id: "future-session",
          dateTime: future,
          timezone: "America/New_York",
          title: "Future SAT session",
          preparation: { id: "future-quiz", title: "Upcoming pre-work", latestAttemptStatus: "paused" },
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    const quizzes = screen.getByTestId("client-quizzes");
    expect(within(quizzes).getByTestId("client-quiz-today-quiz").textContent).toContain("Not started");
    expect(within(quizzes).getByTestId("client-quiz-today-quiz").textContent).not.toContain("Complete");
    expect(within(quizzes).getByTestId("prework-deadline-today-quiz").textContent).toMatch(
      /Due before your session: .+ GST/,
    );
    expect(within(quizzes).getByTestId("client-quiz-future-quiz").textContent).toContain("In progress");
    expect(within(quizzes).queryByTestId("client-quiz-past-prework")).toBeNull();
    const collapsedIds = [...quizzes.querySelectorAll("[data-testid^='client-quiz-']")].map((node) =>
      node.getAttribute("data-testid"),
    );
    expect(collapsedIds).toEqual([
      "client-quiz-today-quiz",
      "client-quiz-future-quiz",
      "client-quiz-past-live",
    ]);
    expect(within(quizzes).getByTestId("client-quiz-past-live").textContent).toContain("Complete");
    expect(within(quizzes).getByTestId("assignment-notifications-show-more").textContent).toContain("Show more");

    fireEvent.click(within(quizzes).getByTestId("assignment-notifications-show-more"));
    expect(within(quizzes).getByTestId("prework-deadline-future-quiz").textContent).toMatch(
      /Due before your session/,
    );
    const pastPrework = within(quizzes).getByTestId("client-quiz-past-prework");
    const pastLive = within(quizzes).getByTestId("client-quiz-past-live");
    expect(pastPrework.textContent).toContain("Yesterday pre-work");
    expect(pastPrework.textContent).toContain("Complete");
    expect(pastLive.textContent).toContain("Yesterday in-session work");
    expect(pastLive.textContent).toContain("Complete");
    expect(pastPrework.textContent).toContain("Review");
    expect(pastPrework.textContent).not.toContain("Start pre-work");
    expect(pastPrework.textContent).not.toContain("Due before");
    expect(pastLive.textContent).not.toContain("Due before");
    expect(within(quizzes).getByTestId("assignment-notifications-show-more").textContent).toContain("Show less");
    fireEvent.click(within(quizzes).getByTestId("assignment-notifications-show-more"));
    expect(within(quizzes).queryByTestId("client-quiz-past-prework")).toBeNull();
    expect(within(quizzes).getByTestId("client-quiz-future-quiz")).toBeTruthy();
    expect(within(quizzes).getByTestId("client-quiz-today-quiz")).toBeTruthy();
    expect(within(quizzes).getByTestId("assignment-notifications-show-more").textContent).toContain("Show more");
  });

  test("Geometry Area and Volume is a standalone to-do and not the session prep", () => {
    const base = dashboardForRole("student");
    mocks.dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: false },
      assignments: [
        {
          id: "area-volume",
          sessionId: null,
          title: "Geometry Area and Volume",
          subject: "SAT Math",
          status: "published",
          deadline: null,
          questionCount: 12,
          timeLimitMinutes: 30,
          attemptCount: 0,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: null,
          latestAttemptStatus: null,
        },
      ],
      curriculumSessions: [
        {
          id: "session-sat",
          courseId: "course-fall",
          dateTime: "2026-10-02T12:00:00.000Z",
          timezone: "Asia/Tokyo",
          durationMinutes: 60,
          subject: "SAT",
          title: "Michelle’s SAT Session with Xavier",
          status: "published",
          meetingUrl: null,
          calendarEventUrl: null,
          tutor: { id: "xavier", name: "Xavier Morales", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Michelle Makarem" },
          readiness: "ready",
          nextAction: "Open session plan",
          currentFocus: "SAT reasoning.",
          preparation: { id: "other-prep", title: "SAT pre-work", latestAttemptStatus: null },
          latestResult: null,
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);
    const card = screen.getByTestId("client-quiz-area-volume");
    expect(within(card).getByTestId("client-quiz-todo-area-volume").textContent).toBe("To-do");
    expect(card.textContent).toContain("Geometry Area and Volume");
    expect(card.textContent).toContain("Start quiz");
    expect(card.textContent).not.toContain("Due before");
    expect(screen.getByText(/Before: SAT pre-work/)).toBeTruthy();
    expect(screen.queryByText(/Before: Geometry Area and Volume/)).toBeNull();
  });

  test("Xavier follow-up quizzes and Factoring Notes stay on the client dashboard", () => {
    const base = dashboardForRole("student");
    const past = "2020-01-15T06:00:00.000Z";
    const quizFields = {
      sessionId: "xavier-session",
      subject: "SAT Math",
      status: "published" as const,
      deadline: null,
      questionCount: 10,
      timeLimitMinutes: 30,
      attemptCount: 0,
      maxAttempts: 1,
      latestScore: null,
      latestAttemptId: null,
      latestAttemptStatus: null,
    };
    mocks.dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: false },
      user: { ...base.user, timezone: "Asia/Dubai" },
      assignments: [
        {
          ...quizFields,
          id: "algebra",
          title: "Algebra pre-work",
        },
        {
          ...quizFields,
          id: "biology",
          sessionId: null,
          title: "Biology pre-work",
        },
        {
          ...quizFields,
          id: "chemistry",
          sessionId: null,
          title: "Chemistry pre-work",
        },
        {
          ...quizFields,
          id: "geometry-area",
          title: "Geometry Area and Volume",
        },
        {
          ...quizFields,
          id: "geometry-sat",
          title: "Geometry SAT Questions",
        },
        {
          ...quizFields,
          id: "factoring",
          title: "Factoring Quiz",
        },
        {
          ...quizFields,
          id: "sat-math",
          title: "SAT Math Problems",
        },
      ],
      materials: [
        {
          id: "factoring-notes",
          sessionId: "xavier-session",
          title: "Factoring Notes",
          description: "Factoring notes from this session. Download the PDF and keep it open while you practice.",
          url: "/media/factoring/xavier-factoring-notes.pdf",
          kind: "external_link",
        },
      ],
      curriculumSessions: [
        {
          id: "xavier-session",
          courseId: "course-fall",
          dateTime: past,
          timezone: "Asia/Dubai",
          durationMinutes: 60,
          subject: "SAT",
          title: "Michelle’s SAT Session with Xavier",
          status: "completed",
          meetingUrl: null,
          calendarEventUrl: null,
          tutor: { id: "xavier", name: "Xavier Morales", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Michelle Makarem" },
          readiness: "complete",
          nextAction: "Open session plan",
          currentFocus: "Factoring.",
          preparation: { id: "algebra", title: "Algebra pre-work", latestAttemptStatus: null },
          latestResult: null,
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    const quizzes = screen.getByTestId("client-quizzes");
    expect(
      [...quizzes.querySelectorAll("[data-testid^='client-quiz-']")].map((node) =>
        node.getAttribute("data-testid"),
      ),
    ).toEqual(["client-quiz-factoring", "client-quiz-geometry-area", "client-quiz-geometry-sat"]);
    expect(within(quizzes).getByTestId("client-quiz-factoring").textContent).toContain("Not started");
    expect(within(quizzes).queryByTestId("client-quiz-sat-math")).toBeNull();
    expect(within(quizzes).queryByTestId("client-quiz-biology")).toBeNull();
    expect(within(quizzes).queryByTestId("client-quiz-chemistry")).toBeNull();
    expect(within(quizzes).queryByText("Algebra pre-work")).toBeNull();
    expect(within(quizzes).getByTestId("client-quiz-factoring").querySelector("a")?.getAttribute("href")).toBe(
      "/portal/assignments/factoring",
    );
    fireEvent.click(within(quizzes).getByTestId("assignment-notifications-show-more"));
    expect(within(quizzes).getByTestId("client-quiz-sat-math").textContent).toContain("Not started");
    expect(within(quizzes).getByTestId("client-quiz-geometry-area").textContent).toContain("Not started");
    expect(within(quizzes).getByTestId("client-quiz-geometry-sat").textContent).toContain("Not started");
    expect(within(quizzes).getByTestId("client-quiz-sat-math").textContent).toContain("Start quiz");
    expect(within(quizzes).getByTestId("assignment-notifications-show-more").textContent).toContain("Show less");

    const notes = screen.getByTestId("client-material-factoring-notes");
    expect(notes.textContent).toContain("Factoring Notes");
    expect(notes.textContent).toContain("Download the PDF");
    const download = screen.getByTestId("client-material-download-factoring-notes");
    expect(download.getAttribute("href")).toBe("/media/factoring/xavier-factoring-notes.pdf");
    expect(download.getAttribute("download")).toBe("xavier-factoring-notes.pdf");
    expect(download.textContent).toContain("Download Factoring Notes");
  });

  test("administrator preview opens follow-up quizzes and Factoring Notes", () => {
    const base = dashboardForRole("student");
    mocks.dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: false },
      assignments: [
        {
          id: "factoring",
          sessionId: "xavier-session",
          title: "Factoring Quiz",
          subject: "SAT Math",
          status: "published",
          deadline: null,
          questionCount: 26,
          timeLimitMinutes: 39,
          attemptCount: 0,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: null,
          latestAttemptStatus: null,
        },
        {
          id: "sat-math",
          sessionId: "xavier-session",
          title: "SAT Math Problems",
          subject: "SAT Math",
          status: "published",
          deadline: null,
          questionCount: 22,
          timeLimitMinutes: 33,
          attemptCount: 0,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: null,
          latestAttemptStatus: null,
        },
      ],
      materials: [
        {
          id: "factoring-notes",
          sessionId: "xavier-session",
          title: "Factoring Notes",
          description: "Factoring notes from this session.",
          url: "/media/factoring/xavier-factoring-notes.pdf",
          kind: "external_link",
        },
      ],
    } as Dashboard;
    render(<ClientDashboardView dashboard={mocks.dashboard} adminPreview />);

    const quizzes = screen.getByTestId("client-quizzes");
    expect(within(quizzes).getByTestId("client-quiz-factoring").textContent).toContain("Factoring Quiz");
    expect(within(quizzes).getByTestId("client-quiz-sat-math").textContent).toContain("SAT Math Problems");
    expect(
      within(quizzes).getAllByRole("link", { name: /Review quiz/i }).map((link) => link.getAttribute("href")),
    ).toEqual([
      "/admin/curriculum?section=curriculum&tab=quizzes&quiz=factoring",
      "/admin/curriculum?section=curriculum&tab=quizzes&quiz=sat-math",
    ]);
    expect(within(quizzes).queryByRole("link", { name: /Start quiz/i })).toBeNull();
    expect(within(quizzes).queryByTestId("assignment-notifications-show-more")).toBeNull();
    expect(screen.getByTestId("client-material-download-factoring-notes").getAttribute("href")).toBe(
      "/media/factoring/xavier-factoring-notes.pdf",
    );
    expect(screen.getAllByRole("button", { name: "Read only" }).length).toBeGreaterThan(0);
  });

  test("student and admin preview collapse quizzes after three and leave the roadmap alone", () => {
    const titles = ["Alpha quiz", "Beta quiz", "Gamma quiz", "Zeta quiz"];
    const assignments = titles.map((title, index) => ({
      id: `quiz-${index}`,
      title,
      subject: "SAT",
      status: "published" as const,
      deadline: null,
      questionCount: 4,
      timeLimitMinutes: 20,
      attemptCount: 0,
      maxAttempts: 1,
      latestScore: null,
      latestAttemptId: null,
      latestAttemptStatus: null,
    }));
    const base = dashboardForRole("student");
    const dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: true },
      assignments,
    } as Dashboard;
    const expectWindow = (preview: boolean) => {
      const quizzes = screen.getByTestId("client-quizzes");
      const ids = () =>
        [...quizzes.querySelectorAll("[data-testid^='client-quiz-']")].map((node) =>
          node.getAttribute("data-testid"),
        );
      expect(ids()).toEqual(["client-quiz-quiz-0", "client-quiz-quiz-1", "client-quiz-quiz-2"]);
      expect(quizzes.textContent).not.toContain("Zeta quiz");
      const toggle = within(quizzes).getByTestId("assignment-notifications-show-more");
      expect(toggle.textContent).toContain("Show more");
      if (preview) {
        expect(within(quizzes).getAllByRole("link", { name: /Review quiz/i }).length).toBe(3);
      } else {
        expect(within(quizzes).getAllByRole("link", { name: /Resume|Start|Review/i }).length).toBe(3);
      }
      expect(screen.getByText("Session roadmap")).toBeTruthy();
      fireEvent.click(toggle);
      expect(ids()).toEqual([
        "client-quiz-quiz-0",
        "client-quiz-quiz-1",
        "client-quiz-quiz-2",
        "client-quiz-quiz-3",
      ]);
      expect(toggle.textContent).toContain("Show less");
      expect(screen.getByText("Session roadmap")).toBeTruthy();
      fireEvent.click(toggle);
      expect(ids()).toEqual(["client-quiz-quiz-0", "client-quiz-quiz-1", "client-quiz-quiz-2"]);
      expect(toggle.textContent).toContain("Show more");
    };

    mocks.dashboard = dashboard;
    render(<FallWelcomeDashboard />);
    expectWindow(false);
    cleanup();

    render(<ClientDashboardView dashboard={dashboard} adminPreview />);
    expectWindow(true);
    cleanup();

    const three = { ...dashboard, assignments: assignments.slice(0, 3) } as Dashboard;
    mocks.dashboard = three;
    render(<FallWelcomeDashboard />);
    expect(screen.getByTestId("client-quizzes").textContent).toContain("Gamma quiz");
    expect(screen.queryByTestId("assignment-notifications-show-more")).toBeNull();
    expect(screen.getByText("Session roadmap")).toBeTruthy();
  });

  test("the student can resolve a quiz and the admin preview cannot", async () => {
    const titles = ["Soon quiz", "Next quiz", "Third quiz", "Fourth quiz", "Fifth quiz"];
    const assignments = titles.map((title, index) => ({
      id: `quiz-${index}`,
      title,
      subject: "SAT",
      status: "published" as const,
      deadline: `2027-10-2${index + 1}T12:00:00.000Z`,
      questionCount: 4,
      timeLimitMinutes: 20,
      attemptCount: 0,
      maxAttempts: 1,
      latestScore: null,
      latestAttemptId: null,
      latestAttemptStatus: null,
      studentResolvedAt: index === 0 ? "2026-10-20T12:00:00.000Z" : null,
    }));
    const dashboard = {
      ...dashboardForRole("student"),
      assignments,
    } as Dashboard;
    mocks.dashboard = dashboard;
    render(<FallWelcomeDashboard />);
    const quizzes = screen.getByTestId("client-quizzes");
    const activeIds = () =>
      [...quizzes.querySelectorAll("[data-testid^='client-quiz-']")].map((node) =>
        node.getAttribute("data-testid"),
      );
    expect(activeIds()).toEqual([
      "client-quiz-quiz-1",
      "client-quiz-quiz-2",
      "client-quiz-quiz-3",
    ]);
    expect(quizzes.textContent).not.toContain("Soon quiz");
    expect(screen.getByTestId("quiz-resolve-quiz-1")).toBeTruthy();
    expect(screen.queryByTestId("quiz-resolve-quiz-0")).toBeNull();
    fireEvent.click(screen.getByTestId("quiz-resolve-quiz-1"));
    await waitFor(() => {
      expect(mocks.customFetch).toHaveBeenCalledWith(
        "/api/assignments/quiz-1/resolution",
        expect.objectContaining({ method: "POST" }),
      );
    });
    expect(mocks.queryClient.invalidateQueries).toHaveBeenCalled();

    const studentResolvedToggle = screen.getByTestId("client-resolved-quizzes-toggle");
    expect(studentResolvedToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(studentResolvedToggle);
    expect(studentResolvedToggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("client-quiz-quiz-0").textContent).toContain("Soon quiz");
    expect(screen.getByTestId("quiz-resolved-mark-quiz-0").textContent).toContain("Resolved");
    fireEvent.click(screen.getByTestId("quiz-unresolve-quiz-0"));
    await waitFor(() => {
      expect(mocks.customFetch).toHaveBeenCalledWith(
        "/api/assignments/quiz-0/resolution",
        expect.objectContaining({ method: "DELETE" }),
      );
    });
    cleanup();

    render(<ClientDashboardView dashboard={dashboard} adminPreview />);
    const preview = screen.getByTestId("client-quizzes");
    expect(preview.textContent).not.toContain("Soon quiz");
    expect(screen.queryByRole("button", { name: /^Resolve$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Undo$/ })).toBeNull();
    const previewResolvedToggle = screen.getByTestId("client-resolved-quizzes-toggle");
    expect(previewResolvedToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(previewResolvedToggle);
    expect(previewResolvedToggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("quiz-resolved-mark-quiz-0").textContent).toContain(
      "Resolved by the student",
    );
    expect(screen.queryByTestId("quiz-unresolve-quiz-0")).toBeNull();
    expect(screen.queryByTestId("quiz-resolve-quiz-1")).toBeNull();
    cleanup();

    const viewer = {
      ...dashboardForRole("viewer"),
      assignments,
    } as Dashboard;
    render(<ClientDashboardView dashboard={viewer} />);
    expect(screen.queryByRole("button", { name: /^Resolve$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Undo$/ })).toBeNull();
    const viewerResolvedToggle = screen.getByTestId("client-resolved-quizzes-toggle");
    expect(viewerResolvedToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(viewerResolvedToggle);
    expect(viewerResolvedToggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("quiz-resolved-mark-quiz-0").textContent).toContain(
      "Resolved by the student",
    );
  });

  test("Taito’s client dashboard does not show clean-question wording", () => {
    const dashboard = dashboardForRole("student");
    dashboard.assignments = [
      {
        ...dashboard.assignments[0]!,
        id: "diagnostic",
        title: "SAT diagnostic (104 clean questions) — Taito’s SAT Session with Eunice",
        latestAttemptId: null,
        latestAttemptStatus: null,
        attemptCount: 0,
      },
    ];
    mocks.dashboard = dashboard;
    render(<FallWelcomeDashboard />);
    const quizzes = screen.getByTestId("client-quizzes");
    expect(quizzes.textContent).toContain(
      "SAT diagnostic (104 questions) — Taito’s SAT Session with Eunice",
    );
    expect(quizzes.textContent).not.toMatch(/clean questions?/i);
    expect(document.body.textContent).not.toMatch(/clean questions?/i);
  });

  test("Taito’s Fall 2026 roadmap stays collapsed while 2027 meetings stay in the primary list", () => {
    const fallDates = [
      "2026-10-02",
      "2026-10-09",
      "2026-10-16",
      "2026-10-23",
      "2026-10-30",
      "2026-11-06",
      "2026-11-13",
      "2026-11-20",
      "2026-11-27",
      "2026-12-04",
      "2026-12-11",
      "2026-12-18",
    ] as const;
    const englishDates = new Set(["2026-10-23", "2026-11-13", "2026-12-04"]);
    const curriculumSessions = fallDates.flatMap((dateKey) => {
      const subject = englishDates.has(dateKey) ? "IELTS" : "SAT";
      const tutor =
        subject === "IELTS"
          ? { id: "nika", name: "Nika Raiffe", specialty: "English Tutor", avatarUrl: null }
          : { id: "eunice", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null };
      const title =
        subject === "IELTS"
          ? "Taito’s English Session with Nika"
          : "Taito’s SAT Session with Eunice";
      const shared = {
        courseId: "course-fall",
        durationMinutes: 60,
        subject,
        title,
        status: "published" as const,
        meetingUrl: "https://meet.google.com/rih-iayt-okb",
        calendarEventUrl: null,
        tutor,
        student: { id: "student-user", name: "Taito Goto" },
        readiness: "ready" as const,
        nextAction: "Open session plan",
        currentFocus: subject === "IELTS" ? "English communication." : "SAT reasoning.",
        preparation: null,
        latestResult: null,
      };
      return [
        {
          ...shared,
          id: `tokyo-${dateKey}`,
          dateTime: `${dateKey}T12:00:00.000Z`,
          timezone: "Asia/Tokyo",
        },
        {
          ...shared,
          id: `eastern-${dateKey}`,
          dateTime: `${dateKey}T16:00:00.000Z`,
          timezone: "America/New_York",
        },
      ];
    });

    mocks.dashboard = {
      ...dashboardForRole("student"),
      curriculumSessions: [
        ...curriculumSessions,
        {
          id: "term3-feb-5",
          courseId: "course-2027",
          dateTime: "2027-02-05T12:00:00.000Z",
          timezone: "Asia/Tokyo",
          durationMinutes: 60,
          subject: "SAT",
          title: "Taito’s SAT Session with Eunice · Term 3",
          status: "published",
          meetingUrl: "https://meet.google.com/rih-iayt-okb",
          calendarEventUrl: null,
          tutor: { id: "eunice", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Taito Goto" },
          readiness: "ready",
          nextAction: "Open session plan",
          currentFocus: "SAT reasoning.",
          preparation: null,
          latestResult: null,
        },
      ],
    } as Dashboard;
    vi.useFakeTimers({ now: new Date("2026-12-26T00:00:00.000Z"), toFake: ["Date"] });
    try {
      render(<FallWelcomeDashboard />);

      expect(screen.getByText("0 of 1")).toBeTruthy();
      const list = document.getElementById("portal-session-roadmap")!;
      expect(list.querySelectorAll("li")).toHaveLength(1);
      expect(within(list).getByText("Friday, February 5, 2027")).toBeTruthy();
      expect(within(list).queryByText(/October 2, 2026/)).toBeNull();
      expect(screen.queryByText("Friday, October 23, 2026")).toBeNull();

      const archiveToggle = screen.getByTestId("taito-fall-2026-sessions-toggle");
      expect(archiveToggle.textContent).toContain("Fall 2026 sessions (12)");
      fireEvent.click(archiveToggle);
      expect(screen.getByTestId("roadmap-session-number-term3-feb-5").textContent).toBe("1");
      const archive = document.getElementById("taito-fall-2026-sessions-list")!;
      expect(archive.querySelectorAll("li")).toHaveLength(12);
      expect(within(archive).getAllByText(/October 2, 2026/)).toHaveLength(1);
      expect(within(archive).getByText("Friday, December 18, 2026")).toBeTruthy();
      expect(within(archive).getAllByText(/October 23, 2026/)).toHaveLength(1);
      expect(within(archive).getByTestId("roadmap-session-number-tokyo-2026-10-02").textContent).toBe("1");
      expect(within(archive).getByTestId("roadmap-session-number-tokyo-2026-10-23").textContent).toBe("4");
      expect(within(archive).getByTestId("roadmap-session-number-tokyo-2026-12-18").textContent).toBe("12");
      fireEvent.click(archiveToggle);
      expect(document.getElementById("taito-fall-2026-sessions-list")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test("the session roadmap shows the next three upcoming meetings until See more", () => {
    const base = dashboardForRole("student");
    const at = (daysFromNow: number) =>
      new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000).toISOString();
    const meeting = (id: string, title: string, daysFromNow: number) => ({
      id,
      courseId: "course-fall",
      dateTime: at(daysFromNow),
      timezone: "America/New_York",
      durationMinutes: 60,
      subject: "SAT" as const,
      title,
      status: "published" as const,
      meetingUrl: "https://meet.google.com/sophia-room",
      calendarEventUrl: null,
      tutor: { id: "xavier", name: "Xavier Morales", specialty: "SAT Tutor", avatarUrl: null },
      student: { id: "student-user", name: "Sophia Sleiman" },
      readiness: "ready" as const,
      nextAction: "Open session plan",
      currentFocus: "SAT reasoning.",
      preparation: null,
      latestResult: null,
    });
    mocks.dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: false, selfServeSatBooking: false },
      upcomingSessions: [],
      curriculumSessions: [
        meeting("past", "Past SAT meeting", -5),
        meeting("one", "First upcoming SAT", 1),
        meeting("two", "Second upcoming SAT", 2),
        meeting("three", "Third upcoming SAT", 3),
        meeting("four", "Fourth upcoming SAT", 4),
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    const list = document.getElementById("portal-session-roadmap");
    expect(list).toBeTruthy();
    const openLink = (id: string) =>
      list!.querySelector(`a[href="/portal/courses/course-fall/sessions/${id}"]`);
    expect(screen.getByText("First upcoming SAT")).toBeTruthy();
    expect(openLink("one")).toBeTruthy();
    expect(openLink("two")).toBeTruthy();
    expect(openLink("three")).toBeTruthy();
    expect(openLink("four")).toBeNull();
    expect(openLink("past")).toBeNull();
    expect(list!.querySelectorAll("li")).toHaveLength(3);
    const toggle = screen.getByTestId("session-list-show-more");
    expect(toggle.tagName).toBe("BUTTON");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe("portal-session-roadmap");
    expect(toggle.textContent).toContain("See more (1)");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.textContent).toContain("Show less");
    expect(openLink("four")).toBeTruthy();
    expect(openLink("past")).toBeNull();
    expect(list!.querySelectorAll("li")).toHaveLength(4);

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(openLink("four")).toBeNull();
    expect(list!.querySelectorAll("li")).toHaveLength(3);

    const past = screen.getByTestId("portal-past-sessions") as HTMLDetailsElement;
    expect(past.open).toBe(false);
    expect(past.querySelector("summary")?.textContent).toContain("Past sessions (1)");
    expect(past.querySelector('a[href="/portal/courses/course-fall/sessions/past"]')).toBeTruthy();
  });

  test("three or fewer upcoming meetings show no See more control", () => {
    const base = dashboardForRole("student");
    const at = (daysFromNow: number) =>
      new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000).toISOString();
    const meeting = (id: string, title: string, daysFromNow: number) => ({
      id,
      courseId: "course-fall",
      dateTime: at(daysFromNow),
      timezone: "America/New_York",
      durationMinutes: 60,
      subject: "SAT" as const,
      title,
      status: "published" as const,
      meetingUrl: "https://meet.google.com/sophia-room",
      calendarEventUrl: null,
      tutor: { id: "xavier", name: "Xavier Morales", specialty: "SAT Tutor", avatarUrl: null },
      student: { id: "student-user", name: "Sophia Sleiman" },
      readiness: "ready" as const,
      nextAction: "Open session plan",
      currentFocus: "SAT reasoning.",
      preparation: null,
      latestResult: null,
    });
    mocks.dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: false, selfServeSatBooking: false },
      upcomingSessions: [],
      curriculumSessions: [
        meeting("past", "Past SAT meeting", -5),
        meeting("one", "First upcoming SAT", 1),
        meeting("two", "Second upcoming SAT", 2),
        meeting("three", "Third upcoming SAT", 3),
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    const list = document.getElementById("portal-session-roadmap");
    expect(list).toBeTruthy();
    const openLink = (id: string) =>
      list!.querySelector(`a[href="/portal/courses/course-fall/sessions/${id}"]`);
    expect(openLink("one")).toBeTruthy();
    expect(openLink("two")).toBeTruthy();
    expect(openLink("three")).toBeTruthy();
    expect(openLink("past")).toBeNull();
    expect(list!.querySelectorAll("li")).toHaveLength(3);
    expect(screen.queryByTestId("session-list-show-more")).toBeNull();
    expect(screen.queryByRole("button", { name: /See more/i })).toBeNull();
    const past = screen.getByTestId("portal-past-sessions") as HTMLDetailsElement;
    expect(past.open).toBe(false);
    expect(past.querySelector('a[href="/portal/courses/course-fall/sessions/past"]')).toBeTruthy();
  });

  test("ended meetings leave the roadmap for a collapsed Past sessions list, newest first", () => {
    const base = dashboardForRole("student");
    const at = (daysFromNow: number) =>
      new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000).toISOString();
    const meeting = (
      id: string,
      title: string,
      daysFromNow: number,
      extra: Record<string, unknown> = {},
    ) => ({
      id,
      courseId: "course-fall",
      dateTime: at(daysFromNow),
      timezone: "Asia/Dubai",
      durationMinutes: 60,
      subject: "SAT" as const,
      title,
      status: "published" as const,
      meetingUrl: "https://meet.google.com/michelle-room",
      calendarEventUrl: null,
      tutor: { id: "xavier", name: "Xavier Morales", specialty: "SAT Tutor", avatarUrl: null },
      student: { id: "student-user", name: "Michelle Makarem" },
      readiness: "ready" as const,
      nextAction: "Open session plan",
      currentFocus: "SAT reasoning.",
      preparation: null,
      latestResult: null,
      ...extra,
    });
    mocks.dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: false, selfServeSatBooking: false },
      upcomingSessions: [],
      curriculumSessions: [
        meeting("sep20", "Sep 20 SAT", -50, {
          readiness: "in_progress",
          preparation: { id: "quiz-sep20", title: "Pre-work", latestAttemptStatus: "active" },
        }),
        meeting("oct18", "Oct 18 SAT", -22, { latestResult: { analysis: null } }),
        meeting("nov1", "Nov 1 SAT", -9, { readiness: "not_started" }),
        meeting("nov15", "Nov 15 SAT", 5),
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    const list = document.getElementById("portal-session-roadmap")!;
    expect(list.querySelectorAll("li")).toHaveLength(1);
    expect(list.querySelector('a[href="/portal/courses/course-fall/sessions/nov15"]')).toBeTruthy();
    for (const id of ["sep20", "oct18", "nov1"]) {
      expect(list.querySelector(`a[href="/portal/courses/course-fall/sessions/${id}"]`)).toBeNull();
    }

    const past = screen.getByTestId("portal-past-sessions") as HTMLDetailsElement;
    expect(past.open).toBe(false);
    expect(past.querySelector("summary")?.textContent).toContain("Past sessions (3)");
    const rows = Array.from(past.querySelectorAll("li")).map((row) => row.getAttribute("data-testid"));
    expect(rows).toEqual([
      "portal-past-session-nov1",
      "portal-past-session-oct18",
      "portal-past-session-sep20",
    ]);
    expect(past.textContent).not.toContain("Preparation due");
    expect(past.textContent).not.toContain("In progress");
    expect(screen.getByTestId("portal-past-session-oct18").textContent).toContain("Ended · result available");
    expect(screen.getByTestId("portal-past-session-nov1").textContent).toContain("Ended");
    for (const id of ["sep20", "oct18", "nov1"]) {
      expect(past.querySelector(`a[href="/portal/courses/course-fall/sessions/${id}"]`)).toBeTruthy();
    }
    // Ended meetings drop the join link but keep the session page.
    expect(past.querySelector('a[href="https://meet.google.com/michelle-room"]')).toBeNull();
    cleanup();

    // The admin client preview uses the same split, read-only.
    render(<ClientDashboardView dashboard={mocks.dashboard} adminPreview />);
    const previewList = document.getElementById("portal-session-roadmap")!;
    expect(previewList.querySelectorAll("li")).toHaveLength(1);
    const previewPast = screen.getByTestId("portal-past-sessions") as HTMLDetailsElement;
    expect(previewPast.open).toBe(false);
    expect(previewPast.querySelector("summary")?.textContent).toContain("Past sessions (3)");
    expect(previewPast.querySelectorAll("li")).toHaveLength(3);
  });

  test("a client with only ended meetings sees an empty upcoming roadmap and the past list", () => {
    const base = dashboardForRole("student");
    const ended = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    mocks.dashboard = {
      ...base,
      credits: { ...base.credits, twelveSessionPlan: false, selfServeSatBooking: false },
      upcomingSessions: [],
      curriculumSessions: [
        {
          id: "old",
          courseId: "course-fall",
          dateTime: ended,
          timezone: "America/New_York",
          durationMinutes: 60,
          subject: "SAT",
          title: "Old SAT",
          status: "published",
          meetingUrl: null,
          calendarEventUrl: null,
          tutor: { id: "xavier", name: "Xavier Morales", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Sophia Sleiman" },
          readiness: "ready",
          nextAction: "Open session plan",
          currentFocus: "SAT reasoning.",
          preparation: null,
          latestResult: null,
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    expect(document.getElementById("portal-session-roadmap")).toBeNull();
    expect(screen.getByTestId("portal-session-roadmap-empty").textContent).toContain(
      "No upcoming sessions are scheduled",
    );
    const past = screen.getByTestId("portal-past-sessions") as HTMLDetailsElement;
    expect(past.open).toBe(false);
    expect(past.querySelector('a[href="/portal/courses/course-fall/sessions/old"]')).toBeTruthy();
  });

  test("client portals do not list approved tutor relationships", () => {
    const base = dashboardForRole("student");
    mocks.dashboard = {
      ...base,
      courses: base.courses.map((course) => ({ ...course, tutors: [] })),
      upcomingSessions: [],
      curriculumSessions: [],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    expect(screen.queryByText("Your tutors")).toBeNull();
    expect(screen.queryByTestId("client-tutor-roster")).toBeNull();
    expect(screen.queryByText(/approved tutor relationships/i)).toBeNull();
  });

  test("Progress counts a session after quiz submit even when readiness is still ready", () => {
    const base = dashboardForRole("student");
    mocks.dashboard = {
      ...base,
      curriculumSessions: [
        {
          id: "session-sat",
          courseId: "course-fall",
          dateTime: "2027-02-05T12:00:00.000Z",
          timezone: "Asia/Tokyo",
          durationMinutes: 60,
          subject: "SAT",
          title: "Taito’s SAT Session with Eunice",
          status: "published",
          meetingUrl: "https://meet.google.com/sat-room",
          calendarEventUrl: null,
          tutor: { id: "eunice", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Taito Goto" },
          readiness: "ready",
          nextAction: "Review answers",
          currentFocus: "SAT reasoning.",
          preparation: { id: "prep-1", title: "October diagnostic", latestAttemptStatus: "submitted" },
          latestResult: { analysis: { strengths: ["Command of Evidence"] } },
        },
        {
          id: "session-ielts",
          courseId: "course-fall",
          dateTime: "2027-02-12T12:00:00.000Z",
          timezone: "Asia/Tokyo",
          durationMinutes: 60,
          subject: "IELTS",
          title: "Taito’s English Session with Nika",
          status: "published",
          meetingUrl: "https://meet.google.com/ielts-room",
          calendarEventUrl: null,
          tutor: { id: "nika", name: "Nika Raiffe", specialty: "English Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Taito Goto" },
          readiness: "ready",
          nextAction: "Take quiz",
          currentFocus: "English communication.",
          preparation: null,
          latestResult: null,
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    expect(screen.getByText("1 of 2")).toBeTruthy();
  });

  test("viewer gets the same scoped review surface in explicit view-only mode", () => {
    mocks.dashboard = dashboardForRole("viewer");
    render(<FallWelcomeDashboard />);

    expect(screen.getByRole("status").textContent).toContain("Viewing as Taito Goto");
    expect(screen.getByRole("status").textContent).toContain("read-only");
    expect(screen.queryByText("Your tutors")).toBeNull();
    fireEvent.click(screen.getByTestId("taito-fall-2026-sessions-toggle"));
    expect(screen.getAllByText(/October 2, 2026/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /Open/i }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    expect(screen.queryByRole("button", { name: /Mark reviewed/i })).toBeNull();
    expect(screen.queryByTestId("client-credit-balance")).toBeNull();
    expect(screen.queryByRole("link", { name: /Purchase SAT/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Book a SAT session/i })).toBeNull();
    expect(screen.queryByTestId("off-platform-billing-note")).toBeNull();
    expect(screen.queryByText(/billing is handled off-platform/i)).toBeNull();
    expect(screen.queryByText(/handled offline/i)).toBeNull();
  });

  test("a parent viewer does not see Michelle-style booking even if self-serve flags leak", () => {
    mocks.dashboard = {
      ...dashboardForRole("viewer"),
      user: {
        id: "viewer-user",
        displayName: "Ryo",
        email: "ryo@jaac.co.jp",
        role: "viewer",
        avatarUrl: null,
        viewingAs: {
          id: "student-user",
          displayName: "Taito Goto",
          email: "taito0525@gmail.com",
          timezone: "Asia/Tokyo",
        },
      },
      credits: {
        purchasedHours: 1,
        usedHours: 0,
        remainingHours: 1,
        readOnly: true,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    expect(screen.queryByTestId("client-credit-balance")).toBeNull();
    expect(screen.queryByRole("link", { name: /Buy more SAT credits/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Purchase session credits/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Book a SAT session/i })).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    expect(screen.queryByText(/Pay \$130/)).toBeNull();
    expect(screen.queryByTestId("off-platform-billing-note")).toBeNull();
    expect(screen.queryByText(/billing is handled off-platform/i)).toBeNull();
    expect(screen.queryByText(/handled offline/i)).toBeNull();
  });

  test("administrator preview keeps client data visible without client actions", () => {
    mocks.dashboard = dashboardForRole("student");
    render(<ClientDashboardView dashboard={mocks.dashboard} adminPreview />);

    expect(screen.getByRole("status").textContent).toContain("Read-only client preview");
    expect(screen.queryByText("Your tutors")).toBeNull();
    fireEvent.click(screen.getByTestId("taito-fall-2026-sessions-toggle"));
    expect(screen.getAllByText(/October 2, 2026/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Read only" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /Open session/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Join meeting/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Open calendar/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Start|Continue|View result/i })).toBeNull();
  });

  test("tutor sees only tutor workspace controls and can review assigned work", () => {
    mocks.dashboard = {
      ...dashboardForRole("tutor"),
      newSubmissions: [
        {
          attemptId: "attempt-1",
          assignmentId: "assignment-1",
          assignmentTitle: "October 2 SAT diagnostic",
          studentUserId: "student",
          studentName: "Taito Goto",
          status: "submitted",
          score: 80,
          submittedAt: "2026-09-30T12:00:00.000Z",
          reviewStatus: "new",
          mistakeCount: 2,
          tutorNotes: null,
          analysisPreview:
            "Open with the 3 Transitions misses first — start at “Which transition best connects”.",
          nextFocus: ["SAT Math", "Math", "Reading and Writing", "Transitions"],
          sessionOpener:
            "Open with the 3 Transitions misses first — start at “Which transition best connects”.",
          skipRehash: ["Evidence (100% · 4/4)"],
          sectionBreakdown: [
            { section: "rw", label: "Reading and Writing", accuracy: 80, total: 10, missCount: 2 },
            { section: "math", label: "Math", accuracy: 90, total: 10, missCount: 1 },
          ],
          missClusters: [{ label: "Transitions", missCount: 3, examples: ["Which transition best connects"] }],
        },
      ],
    } as Dashboard;
    render(<TutorDashboard />);

    expect(screen.getAllByText("Taito Goto").length).toBeGreaterThan(0);
    expect(screen.getByText("9:00–10:00 PM JST")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open workspace/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Join meeting/i }).getAttribute("href")).toBe(
      "https://meet.google.com/sat-room",
    );
    expect(screen.getByRole("link", { name: /Open calendar/i }).getAttribute("href")).toBe(
      "https://calendar.google.com/calendar/r/day?date=20261002",
    );
    expect(screen.getByText("New submission alerts")).toBeTruthy();
    expect(screen.getByText("1 to review")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /Review submission/i })).toHaveLength(1);
    expect(screen.queryByText(/Flagged skills/i)).toBeNull();
    expect(screen.getByTestId("tutor-analysis-brief").textContent).toMatch(/Transitions/);
    expect(screen.getByTestId("tutor-analysis-brief").textContent).toMatch(/Reading and Writing 80%/);
    expect(screen.getByTestId("tutor-analysis-brief").textContent).not.toMatch(
      /Focus:\s*SAT Math · Math · Reading and Writing/,
    );
    fireEvent.click(screen.getByRole("button", { name: /Clear flags/i }));
    expect(mocks.updateReview.mutate).toHaveBeenCalledWith(
      { itemId: "queue-1", data: { status: "reviewed", tutorNote: "Reviewed and approved." } },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    );
  });

  test("shows every tutor submission alert when there are three or fewer", () => {
    mocks.queue = [];
    mocks.dashboard = {
      ...dashboardForRole("tutor"),
      newSubmissions: [
        tutorSubmission("attempt-3", "Newest quiz", "2026-09-03T12:00:00.000Z"),
        tutorSubmission("attempt-2", "Middle quiz", "2026-09-02T12:00:00.000Z"),
        tutorSubmission("attempt-1", "Oldest quiz", "2026-09-01T12:00:00.000Z"),
      ],
    } as Dashboard;
    render(<TutorDashboard />);

    expect(screen.getByTestId("submission-alert-attempt-3")).toBeTruthy();
    expect(screen.getByTestId("submission-alert-attempt-2")).toBeTruthy();
    expect(screen.getByTestId("submission-alert-attempt-1")).toBeTruthy();
    expect(screen.queryByTestId("assignment-notifications-show-more")).toBeNull();
  });

  test("shows the three newest tutor submission alerts and a Show more control when more exist", () => {
    mocks.queue = [];
    mocks.dashboard = {
      ...dashboardForRole("tutor"),
      newSubmissions: [
        tutorSubmission("attempt-oldest", "Oldest quiz", "2026-09-01T12:00:00.000Z"),
        tutorSubmission("attempt-2", "Second quiz", "2026-09-02T12:00:00.000Z"),
        tutorSubmission("attempt-3", "Third quiz", "2026-09-03T12:00:00.000Z"),
        tutorSubmission("attempt-4", "Fourth quiz", "2026-09-04T12:00:00.000Z"),
        tutorSubmission("attempt-newest", "Newest quiz", "2026-09-05T12:00:00.000Z"),
      ],
    } as Dashboard;
    render(<TutorDashboard />);

    expect(screen.getByTestId("submission-alert-attempt-newest")).toBeTruthy();
    expect(screen.getByTestId("submission-alert-attempt-4")).toBeTruthy();
    expect(screen.getByTestId("submission-alert-attempt-3")).toBeTruthy();
    expect(screen.queryByTestId("submission-alert-attempt-2")).toBeNull();
    expect(screen.queryByTestId("submission-alert-attempt-oldest")).toBeNull();
    expect(screen.getByTestId("assignment-notifications-show-more").textContent).toContain("Show more");
    expect(screen.getByText("5 to review")).toBeTruthy();

    fireEvent.click(screen.getByTestId("assignment-notifications-show-more"));
    expect(screen.getByTestId("submission-alert-attempt-2")).toBeTruthy();
    expect(screen.getByTestId("submission-alert-attempt-oldest")).toBeTruthy();
    expect(screen.getByTestId("assignment-notifications-show-more").textContent).toContain("Show less");

    fireEvent.click(screen.getByTestId("assignment-notifications-show-more"));
    expect(screen.queryByTestId("submission-alert-attempt-oldest")).toBeNull();
    expect(screen.getByTestId("assignment-notifications-show-more").textContent).toContain("Show more");
  });

  test("a completed standalone geometry quiz alerts the tutor with score and misses", () => {
    mocks.queue = [];
    mocks.dashboard = {
      ...dashboardForRole("tutor"),
      newSubmissions: [
        {
          ...tutorSubmission("attempt-geo", "Geometry Area and Volume", "2026-09-27T18:00:00.000Z"),
          studentName: "Michelle Makarem",
          score: 67,
          mistakeCount: 4,
          sessionId: null,
          sessionDateTime: null,
        },
      ],
    } as Dashboard;
    render(<TutorDashboard />);
    const alert = screen.getByTestId("submission-alert-attempt-geo");
    expect(alert.textContent).toContain("Michelle Makarem");
    expect(alert.textContent).toContain("Geometry Area and Volume");
    expect(alert.textContent).toContain("67%");
    expect(alert.textContent).toContain("4 mistakes");
    expect(within(alert).getByRole("link", { name: /Review submission/i })).toBeTruthy();
    expect(within(alert).queryByRole("link", { name: /Open meeting plan/i })).toBeNull();
  });

  test("adaptive guidance never shows Skill not in extract to clients", () => {
    mocks.dashboard = {
      ...dashboardForRole("student"),
      credits: {
        purchasedHours: 4,
        usedHours: 0,
        remainingHours: 4,
        readOnly: false,
        selfServeSatBooking: false,
        twelveSessionPlan: false,
      },
      curriculumSessions: [
        {
          id: "session-sat",
          courseId: "course-fall",
          dateTime: "2026-10-02T12:00:00.000Z",
          timezone: "Asia/Tokyo",
          durationMinutes: 60,
          subject: "SAT",
          title: "Taito’s SAT Session with Eunice",
          status: "published",
          meetingUrl: "https://meet.google.com/sat-room",
          calendarEventUrl: null,
          tutor: { id: "tutor", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Taito Goto" },
          readiness: "ready",
          nextAction: "Review answers",
          currentFocus: "Skill not in extract",
          preparation: null,
          latestResult: {
            status: "submitted",
            score: 31,
            attemptId: "attempt-1",
            analysis: {
              source: "deterministic",
              label: "Adaptive skill analysis",
              provider: null,
              strengths: ["Skill not in extract (80% accuracy)"],
              weaknesses: ["Skill not in extract (31% accuracy)"],
              mistakePatterns: ["Skill not in extract: 11 misses"],
              nextFocus: ["Skill not in extract"],
              feedback: "Skill not in extract needs more practice.",
              missClusters: [{ label: "Algebra", kind: "domain", missCount: 8 }],
              sectionBreakdown: [
                { section: "math", label: "Math", accuracy: 31, total: 16, missCount: 11 },
              ],
            },
          },
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    expect(screen.getByText("Adaptive guidance")).toBeTruthy();
    expect(screen.queryByText(/Skill not in extract/i)).toBeNull();
    expect(screen.getByTestId("adaptive-missed-skill").textContent).toMatch(/Algebra/);
    expect(screen.getByTestId("adaptive-next-practice").textContent).toMatch(/Practice Algebra next/);
  });

  test("Sophia's SAT credits and Neel's consulting credits omit checkout blurbs", () => {
    const phrases = [
      /unlock after a verified Stripe payment/,
      /checked against their live Google Calendar/,
      /checked against that tutor/,
    ];
    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "bf530aa6-faaa-43df-b3cf-140026f3313e",
        displayName: "Sophia Sleiman",
        email: "sophia.sleiman@example.invalid",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 0,
        usedHours: 0,
        remainingHours: 0,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
    } as Dashboard;
    const sophia = render(<FallWelcomeDashboard />);
    const sophiaCredits = screen.getByTestId("client-credit-balance") as HTMLDetailsElement;
    expect(sophiaCredits.open).toBe(false);
    expect(sophiaCredits.textContent).toContain("0 credits remaining");
    const sophiaText = screen.getByTestId("client-dashboard").textContent ?? "";
    expect(sophiaText.indexOf("Welcome back, Sophia.")).toBeLessThan(sophiaText.indexOf("0 credits remaining"));
    expect(screen.getByTestId("client-dashboard").lastElementChild).toBe(screen.getByTestId("billing-history"));
    for (const phrase of phrases) expect(screen.queryByText(phrase)).toBeNull();
    sophia.unmount();

    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "6f4c2a80-1b7e-4d3a-9c55-0e8a7b2d4f19",
        displayName: "Neel Dharni",
        email: "neel.dharni@example.invalid",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 1,
        usedHours: 0,
        remainingHours: 1,
        readOnly: false,
        selfServeCollegeConsulting: true,
        selfServeSatBooking: false,
        twelveSessionPlan: false,
      },
    } as Dashboard;
    render(<FallWelcomeDashboard />);
    const neelCredits = screen.getByTestId("client-credit-balance") as HTMLDetailsElement;
    expect(neelCredits.open).toBe(false);
    expect(neelCredits.textContent).toContain("1 hour credits remaining");
    expect(screen.getByRole("button", { name: "Book a College Consulting session" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Buy College Consulting hours" }).getAttribute("href")).toBe(
      "/portal/sat",
    );
    expect(screen.queryByRole("button", { name: "Book a SAT session" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Buy more SAT credits/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Purchase session credits/i })).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    for (const phrase of phrases) expect(screen.queryByText(phrase)).toBeNull();
  });

  test("samapostgrad with the consulting flag uses Neel's purchase actions", () => {
    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "sama-user",
        displayName: "Sama Test",
        email: "samapostgrad@gmail.com",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 0,
        usedHours: 0,
        remainingHours: 0,
        readOnly: false,
        selfServeCollegeConsulting: true,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
      curriculumSessions: [],
      upcomingSessions: [],
    } as Dashboard;
    render(<FallWelcomeDashboard />);
    const credits = screen.getByTestId("client-credit-balance") as HTMLDetailsElement;
    expect(credits.textContent).toContain("College Consulting credits · 0 prepaid hours total");
    expect(screen.getByRole("link", { name: "Purchase College Consulting hours" }).getAttribute("href")).toBe(
      "/portal/sat",
    );
    expect(screen.getAllByText("Book a College Consulting session").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Book College Consulting" })).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    expect(screen.queryByRole("link", { name: /Buy more SAT credits/i })).toBeNull();
  });

  test("Michelle can self-serve SAT booking for Xavier or Eunice", () => {
    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "michelle-user",
        displayName: "Michelle Makarem",
        email: "michaelmakarem@gmail.com",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 0,
        usedHours: 0,
        remainingHours: 0,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
      curriculumSessions: [
        {
          id: "session-michelle-sat",
          courseId: "course-fall",
          dateTime: "2027-09-19T11:00:00.000Z",
          timezone: "Asia/Dubai",
          durationMinutes: 60,
          subject: "SAT",
          title: "Michelle’s SAT Session with Xavier",
          status: "published",
          meetingUrl: "https://meet.google.com/michelle-sat",
          calendarEventUrl: null,
          tutor: { id: "tutor-xavier", name: "Xavier", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "michelle-user", name: "Michelle Makarem" },
          readiness: "ready",
          nextAction: "Open session plan",
          currentFocus: "Evidence and conventions.",
          preparation: null,
          latestResult: null,
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    expect(screen.getByTestId("client-credit-balance")).toBeTruthy();
    expect(screen.queryByText(/unlock after a verified Stripe payment/)).toBeNull();
    expect(screen.queryByText(/Pay \$130\/hour/)).toBeNull();
    expect(screen.getByText("Book a prepaid SAT session")).toBeTruthy();
    expect(screen.queryByText(/checked against their live Google Calendar/)).toBeNull();
    expect(screen.queryByText(/Cancel at least 24 hours ahead to restore the credit/)).toBeNull();
    expect(screen.queryByText(/Choose Eunice, Victoria, or Xavier, then/)).toBeNull();
    expect(screen.queryByText(/Hours stay with the tutor you buy them for/)).toBeNull();
    expect(screen.queryByText(/Nika is \$100\/hour/)).toBeNull();
    expect(screen.getByTestId("button-dashboard-change-session-time")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Change time/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /Buy more SAT credits/i }).getAttribute("href")).toBe(
      "/portal/sat",
    );
    expect(screen.queryByRole("link", { name: /Purchase session credits/i })).toBeNull();
    expect(screen.queryByTestId("off-platform-billing-note")).toBeNull();
    expect(screen.queryByText("One plan. Twelve focused meetings.")).toBeNull();
    expect(screen.queryByText("Twelve-session roadmap")).toBeNull();
    expect(screen.queryByText(/twelve focused meetings/i)).toBeNull();
    expect(screen.getByText("Welcome back, Michelle.")).toBeTruthy();
    expect(screen.getByText("Session roadmap")).toBeTruthy();
    expect(screen.getAllByText("Michelle’s SAT Session with Xavier").length).toBeGreaterThan(0);
  });

  test("remaining credit after a restored cancellation makes booking the primary action", () => {
    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "michelle-user",
        displayName: "Michelle Makarem",
        email: "makaremmichelle7@gmail.com",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 1,
        usedHours: 0,
        remainingHours: 1,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
      curriculumSessions: [],
      upcomingSessions: [],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    const credits = screen.getByTestId("client-credit-balance") as HTMLDetailsElement;
    expect(credits.open).toBe(false);
    expect(credits.textContent).toContain("1 hour credits remaining");
    const michelleText = screen.getByTestId("client-dashboard").textContent ?? "";
    expect(michelleText.indexOf("Welcome back, Michelle.")).toBeLessThan(
      michelleText.indexOf("Your sessions will appear here when they are scheduled."),
    );
    expect(michelleText.indexOf("Your sessions will appear here when they are scheduled.")).toBeLessThan(
      michelleText.indexOf("1 hour credits remaining"),
    );
    expect(michelleText.indexOf("1 hour credits remaining")).toBeLessThan(michelleText.indexOf("Billing history"));
    expect(screen.getByTestId("client-dashboard").lastElementChild).toBe(screen.getByTestId("billing-history"));
    expect(screen.getByText("Currently reserved or completed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Book a SAT session" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Buy more SAT credits/i }).getAttribute("href")).toBe(
      "/portal/sat",
    );
    expect(screen.queryByRole("link", { name: /Purchase session credits/i })).toBeNull();
  });

  test("other self-serve students keep the purchased-hours summary and the previous module order", () => {
    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "other-student",
        displayName: "Alex Student",
        email: "alex.student@example.invalid",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 4,
        usedHours: 1,
        remainingHours: 3,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
      curriculumSessions: [],
      upcomingSessions: [],
    } as Dashboard;
    render(<FallWelcomeDashboard />);
    const text = screen.getByTestId("client-dashboard").textContent ?? "";
    expect(text).toContain("SAT session credits · 4 prepaid hours total");
    expect(text.indexOf("SAT session credits · 4 prepaid hours total")).toBeLessThan(text.indexOf("Billing history"));
    expect(text.indexOf("Billing history")).toBeLessThan(
      text.indexOf("Your sessions will appear here when they are scheduled."),
    );
    expect(screen.queryByText("3 hours credits remaining")).toBeNull();
    expect(screen.queryByTestId("billing-history")).toBeTruthy();
  });

  test("Neel names the tutors who still have hours", () => {
    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "6f4c2a80-1b7e-4d3a-9c55-0e8a7b2d4f19",
        displayName: "Neel Dharni",
        email: "neel.dharni@example.invalid",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 3,
        usedHours: 0,
        remainingHours: 3,
        readOnly: false,
        selfServeCollegeConsulting: true,
        selfServeSatBooking: false,
        twelveSessionPlan: false,
        creditsRemainingLabel: "1 Victoria hour and 2 Xavier hours credits remaining",
        collegeConsultingTutors: [
          { tutorKey: "nika", name: "Nika", hourlyRateCents: 10000, prepaidHours: 0, productSlug: "college-consulting-nika-hour", calendarConnected: true },
          { tutorKey: "victoria", name: "Victoria", hourlyRateCents: 13000, prepaidHours: 1, productSlug: "college-consulting-victoria-hour", calendarConnected: false },
          { tutorKey: "xavier", name: "Xavier", hourlyRateCents: 20000, prepaidHours: 2, productSlug: "college-consulting-xavier-hour", calendarConnected: true },
        ],
      },
      curriculumSessions: [],
      upcomingSessions: [],
    } as Dashboard;
    render(<FallWelcomeDashboard />);
    const text = screen.getByTestId("client-dashboard").textContent ?? "";
    expect(text.indexOf("Welcome back, Neel.")).toBeLessThan(
      text.indexOf("Your sessions will appear here when they are scheduled."),
    );
    expect(text.indexOf("Your sessions will appear here when they are scheduled.")).toBeLessThan(
      text.indexOf("1 Victoria hour and 2 Xavier hours credits remaining"),
    );
    expect(screen.getByTestId("client-dashboard").lastElementChild).toBe(screen.getByTestId("billing-history"));
  });

  test("Sophia's portal section order matches Neel's and keeps SAT data", () => {
    const priorityOrder = ["welcome", "upcoming", "credits", "booking", "quizzes", "roadmap", "billing"];
    const sophiaOrder = ["welcome", "upcoming", "credits", "quizzes", "booking", "roadmap", "billing"];

    function landmarkOrder(root: HTMLElement): string[] {
      const roadmap =
        Array.from(root.querySelectorAll("*")).find((node) => node.textContent?.trim() === "Session roadmap") ??
        null;
      const marks: Array<[string, Element | null]> = [
        ["welcome", root.querySelector("h1")],
        ["upcoming", root.querySelector("[data-testid='client-upcoming-meeting']")],
        ["credits", root.querySelector("[data-testid='client-credit-balance']")],
        ["booking", root.querySelector("#booking-schedule")],
        ["quizzes", root.querySelector("[data-testid='client-quizzes']")],
        ["roadmap", roadmap ?? null],
        ["billing", root.querySelector("[data-testid='billing-history']")],
      ];
      return marks
        .filter((entry): entry is [string, Element] => entry[1] != null)
        .sort((left, right) => {
          const position = left[1].compareDocumentPosition(right[1]);
          if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
          if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
          return 0;
        })
        .map(([name]) => name);
    }

    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "bf530aa6-faaa-43df-b3cf-140026f3313e",
        displayName: "Sophia Sleiman",
        email: "sophia.sleiman@example.invalid",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 0,
        usedHours: 0,
        remainingHours: 0,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
        creditsRemainingLabel: "0 credits remaining",
      },
      curriculumSessions: [],
      upcomingSessions: [],
    } as Dashboard;
    const sophia = render(<FallWelcomeDashboard />);
    const sophiaRoot = screen.getByTestId("client-dashboard");
    const sophiaCredits = screen.getByTestId("client-credit-balance") as HTMLDetailsElement;
    expect(sophiaCredits.open).toBe(false);
    expect(sophiaCredits.textContent).toContain("0 credits remaining");
    expect(landmarkOrder(sophiaRoot)).toEqual(sophiaOrder);
    expect(sophiaRoot.lastElementChild).toBe(screen.getByTestId("billing-history"));
    expect((screen.getByTestId("billing-history") as HTMLDetailsElement).open).toBe(false);
    expect(screen.getByRole("link", { name: "Purchase session credits" }).getAttribute("href")).toBe("/portal/sat");
    expect(screen.getByText("Book a prepaid SAT session")).toBeTruthy();
    expect(screen.queryByText("Essay editing with Nika")).toBeNull();
    expect(screen.queryByText("College Consulting")).toBeNull();
    expect(screen.queryByText(/\$100/)).toBeNull();
    expect(screen.queryByRole("link", { name: /Buy College Consulting hours/i })).toBeNull();
    expect(screen.queryByText("Book a College Consulting session")).toBeNull();
    sophia.unmount();

    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "6f4c2a80-1b7e-4d3a-9c55-0e8a7b2d4f19",
        displayName: "Neel Dharni",
        email: "neel.dharni@example.invalid",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 1,
        usedHours: 0,
        remainingHours: 1,
        readOnly: false,
        selfServeCollegeConsulting: true,
        selfServeSatBooking: false,
        twelveSessionPlan: false,
        creditsRemainingLabel: "1 Nika hour credits remaining",
      },
      curriculumSessions: [],
      upcomingSessions: [],
    } as Dashboard;
    const neel = render(<FallWelcomeDashboard />);
    expect(landmarkOrder(screen.getByTestId("client-dashboard"))).toEqual(priorityOrder);
    expect(screen.getAllByText("Book a College Consulting session").length).toBeGreaterThan(0);
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    expect(screen.queryByText("Essay editing with Nika")).toBeNull();
    neel.unmount();

    mocks.dashboard = {
      ...dashboardForRole("student"),
      user: {
        id: "michelle-user",
        displayName: "Michelle Makarem",
        email: "makaremmichelle7@gmail.com",
        role: "student",
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 1,
        usedHours: 0,
        remainingHours: 1,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
        creditsRemainingLabel: "1 hour credits remaining",
      },
      curriculumSessions: [],
      upcomingSessions: [],
    } as Dashboard;
    const michelle = render(<FallWelcomeDashboard />);
    expect(landmarkOrder(screen.getByTestId("client-dashboard"))).toEqual(priorityOrder);
    expect(screen.getByText("Book a prepaid SAT session")).toBeTruthy();
    expect(screen.queryByText("College Consulting")).toBeNull();
    michelle.unmount();

    mocks.dashboard = dashboardForRole("student");
    render(<FallWelcomeDashboard />);
    expect(screen.getByText("Welcome back, Taito.")).toBeTruthy();
    expect(screen.getByText("2027 curriculum")).toBeTruthy();
    expect(screen.queryByTestId("client-credit-balance")).toBeNull();
    expect(screen.queryByTestId("billing-history")).toBeNull();
    expect(document.getElementById("booking-schedule")).toBeNull();
    expect(screen.queryByText("One plan. Twelve focused meetings.")).toBeNull();
  });

  test("client session roadmap hides cancelled meetings", () => {
    mocks.dashboard = {
      ...dashboardForRole("student"),
      credits: {
        purchasedHours: 0,
        usedHours: 0,
        remainingHours: 0,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
      curriculumSessions: [
        {
          id: "session-live",
          courseId: "course-fall",
          dateTime: "2026-09-15T16:00:00.000Z",
          timezone: "America/New_York",
          durationMinutes: 60,
          subject: "SAT",
          title: "Live SAT Session",
          status: "published",
          bookingStatus: "confirmed",
          meetingUrl: null,
          calendarEventUrl: null,
          tutor: { id: "tutor-xavier", name: "Xavier", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Student" },
          readiness: "ready",
          nextAction: "Open session plan",
          currentFocus: "Evidence",
          preparation: null,
          latestResult: null,
        },
        {
          id: "e66d31e8-b953-4a0c-a067-f30f142b4461",
          courseId: "course-fall",
          dateTime: "2026-09-07T20:00:00.000Z",
          timezone: "America/New_York",
          durationMinutes: 60,
          subject: "SAT",
          title: "SAT capability test — Xavier",
          status: "published",
          bookingStatus: "cancelled",
          meetingUrl: null,
          calendarEventUrl: null,
          tutor: { id: "tutor-xavier", name: "Xavier", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Student" },
          readiness: "ready",
          nextAction: "Open session plan",
          currentFocus: "Evidence",
          preparation: null,
          latestResult: null,
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);
    expect(screen.getByText("Session roadmap")).toBeTruthy();
    expect(screen.getAllByText("Live SAT Session").length).toBeGreaterThan(0);
    expect(screen.queryByText("Cancelled SAT Session")).toBeNull();
    expect(screen.queryByText("SAT capability test — Xavier")).toBeNull();
    expect(screen.queryByText(/Sep 7/)).toBeNull();
  });

  test("tutor curriculum view does not show SAT purchase or book CTAs even when self-serve is on", () => {
    mocks.dashboard = {
      ...dashboardForRole("tutor"),
      credits: {
        purchasedHours: 0,
        usedHours: 0,
        remainingHours: 0,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
    };
    render(<FallWelcomeDashboard />);

    expect(screen.queryByTestId("client-credit-balance")).toBeNull();
    expect(screen.queryByTestId("link-portal-sat-pay")).toBeNull();
    expect(screen.queryByRole("link", { name: /Purchase session credits/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Buy more SAT credits/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Purchase SAT hours/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Book a SAT session/i })).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    expect(screen.queryByTestId("off-platform-billing-note")).toBeNull();
    expect(screen.queryByText(/billing is handled off-platform/i)).toBeNull();
    expect(screen.queryByText(/handled offline/i)).toBeNull();
  });

  test("tutor dashboard has no SAT buy or book entry points", () => {
    mocks.dashboard = dashboardForRole("tutor");
    render(<TutorDashboard />);

    expect(screen.queryByRole("link", { name: /Purchase session credits/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Buy more SAT credits/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Purchase SAT/i })).toBeNull();
    expect(screen.queryByRole("link", { name: "Book sessions" })).toBeNull();
    expect(screen.queryByText("Book a prepaid SAT session")).toBeNull();
    expect(screen.getByRole("link", { name: /Open workspace/i }).getAttribute("href")).toMatch(
      /^\/tutor\//,
    );
  });

  test("admin tutor Upcoming sessions omits cancelled meetings", () => {
    const tutorDashboard = dashboardForRole("tutor");
    mocks.dashboard = {
      ...tutorDashboard,
      user: {
        ...tutorDashboard.user,
        id: "admin-user",
        displayName: "Admin Tutor",
        email: "admin@example.invalid",
        role: "administrator",
      },
      upcomingSessions: [
        {
          ...tutorDashboard.upcomingSessions[0],
          id: "session-live",
          title: "Live SAT Session with Eunice",
          bookingStatus: "confirmed",
        },
        {
          ...tutorDashboard.upcomingSessions[0],
          id: "session-cancelled",
          title: "Cancelled SAT Session with Xavier",
          bookingStatus: "cancelled",
          dateTime: "2026-10-03T16:00:00.000Z",
        },
      ],
    } as Dashboard;
    render(<TutorDashboard />);

    expect(screen.getByText("Upcoming sessions")).toBeTruthy();
    expect(screen.getByText("Live SAT Session with Eunice")).toBeTruthy();
    expect(screen.getByText("1 scheduled")).toBeTruthy();
    expect(screen.queryByText("Cancelled SAT Session with Xavier")).toBeNull();
  });

  test("Sophia's unpaid November invoice shows a pay button and a paid one does not", () => {
    const payUrl = "https://wise.com/pay/r/6_JAy6RP712BnEM";
    const sophia = {
      ...dashboardForRole("student"),
      user: {
        id: "bf530aa6-faaa-43df-b3cf-140026f3313e",
        displayName: "Sophia Sleiman",
        email: "sophia.sleiman@example.invalid",
        role: "student" as const,
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 0,
        usedHours: 0,
        remainingHours: 0,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
      openInvoice: {
        id: "sophia-november",
        title: "November 2026 invoice",
        coverage: [
          "5 SAT Math sessions with Xavier on Nov 1, 8, 15, 22, and 29",
          "4 SAT English sessions with Eunice on Nov 4, 11, 18, and 25",
          "Each session is 90 minutes, 10:00–11:30 AM ET",
        ],
        totalCents: 228000,
        dueOn: "2026-11-01",
        status: "sent" as const,
        payUrl,
      },
    } as Dashboard;
    mocks.dashboard = sophia;
    const unpaid = render(<ClientDashboardView dashboard={sophia} />);
    const card = screen.getByTestId("portal-invoice-card");
    expect(card.textContent).toContain("November 2026 invoice");
    expect(card.textContent).toContain("Xavier");
    expect(card.textContent).toContain("Eunice");
    expect(card.textContent).toContain("$2,280.00");
    expect(card.textContent).toContain("November 1, 2026");
    const pay = screen.getByTestId("portal-invoice-pay");
    expect(pay.getAttribute("href")).toBe(payUrl);
    expect(pay.getAttribute("target")).toBe("_blank");
    unpaid.unmount();

    const { openInvoice: _paidAway, ...paidDashboard } = sophia;
    mocks.billingPayments = [
      {
        id: "inv-paid",
        purchasedAt: "2026-11-01T16:00:00.000Z",
        label: "November 2026 invoice",
        service: "SAT",
        tutorName: null,
        hours: null,
        sessionTitle: null,
        sessionStart: null,
        amountCents: 228000,
        status: "paid",
        documentUrl: "https://pay.stripe.com/receipts/sophia-november",
      },
    ];
    render(<ClientDashboardView dashboard={paidDashboard} />);
    expect(screen.queryByTestId("portal-invoice-pay")).toBeNull();
    expect(screen.queryByTestId("portal-invoice-card")).toBeNull();
    const billing = screen.getByTestId("billing-history") as HTMLDetailsElement;
    expect(billing.open).toBe(false);
    expect(billing.textContent).not.toContain(payUrl);
    fireEvent.click(billing.querySelector("summary")!);
    const row = screen.getByTestId("billing-history-inv-paid");
    expect(row.textContent).toContain("November 2026 invoice");
    expect(row.textContent).toContain("paid");
    expect(row.textContent).toContain("$2,280.00");
    const receipt = screen.getByTestId("billing-history-document-inv-paid");
    expect(receipt.getAttribute("href")).toBe("https://pay.stripe.com/receipts/sophia-november");
    expect(receipt.getAttribute("target")).toBe("_blank");
    expect(screen.queryByRole("link", { name: /^Pay$/ })).toBeNull();
  });

  test("another student never sees Sophia's November invoice", () => {
    const michelle = {
      ...dashboardForRole("student"),
      user: {
        id: "michelle-user",
        displayName: "Michelle Makarem",
        email: "michaelmakarem@gmail.com",
        role: "student" as const,
        avatarUrl: null,
      },
      credits: {
        purchasedHours: 0,
        usedHours: 0,
        remainingHours: 0,
        readOnly: false,
        selfServeSatBooking: true,
        twelveSessionPlan: false,
      },
    } as Dashboard;
    render(<ClientDashboardView dashboard={michelle} />);
    expect(screen.queryByTestId("portal-invoice-card")).toBeNull();
    expect(screen.queryByTestId("portal-invoice-pay")).toBeNull();
  });

  test("Taito’s dashboard keeps 2027 quizzes and January practice in front and parks Fall 2026 quizzes", () => {
    const base = dashboardForRole("student");
    mocks.dashboard = {
      ...base,
      assignments: [
        {
          id: "jan-practice",
          title: "January 2027 SAT practice test",
          subject: "SAT",
          status: "published",
          deadline: "2027-01-30T12:00:00.000Z",
          questionCount: 98,
          timeLimitMinutes: 134,
          attemptCount: 0,
          maxAttempts: 1,
          latestScore: null,
          latestAttemptId: null,
          latestAttemptStatus: null,
        },
        {
          id: "fall-diagnostic",
          sessionId: "session-sat",
          title: "Fall 2026 SAT diagnostic",
          subject: "SAT",
          status: "published",
          deadline: "2026-10-01T12:00:00.000Z",
          questionCount: 40,
          timeLimitMinutes: 60,
          attemptCount: 1,
          maxAttempts: 1,
          latestScore: 82,
          latestAttemptId: "attempt-fall",
          latestAttemptStatus: "submitted",
        },
      ],
      curriculumSessions: [
        {
          id: "session-sat",
          courseId: "course-fall",
          dateTime: "2026-10-02T12:00:00.000Z",
          timezone: "Asia/Tokyo",
          durationMinutes: 60,
          subject: "SAT",
          title: "Taito’s SAT Session with Eunice",
          status: "published",
          meetingUrl: "https://meet.google.com/sat-room",
          calendarEventUrl: null,
          tutor: { id: "eunice", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Taito Goto" },
          readiness: "complete",
          nextAction: "Open session plan",
          currentFocus: "SAT reasoning.",
          preparation: null,
          latestResult: { analysis: null },
        },
        {
          id: "term3",
          courseId: "course-2027",
          dateTime: "2027-02-05T12:00:00.000Z",
          timezone: "Asia/Tokyo",
          durationMinutes: 60,
          subject: "SAT",
          title: "Taito’s SAT Session with Eunice · Term 3",
          status: "published",
          meetingUrl: "https://meet.google.com/sat-room",
          calendarEventUrl: null,
          tutor: { id: "eunice", name: "Eunice Chon", specialty: "SAT Tutor", avatarUrl: null },
          student: { id: "student-user", name: "Taito Goto" },
          readiness: "ready",
          nextAction: "Open session plan",
          currentFocus: "SAT reasoning.",
          preparation: null,
          latestResult: null,
        },
      ],
    } as Dashboard;
    render(<FallWelcomeDashboard />);

    const quizzes = screen.getByTestId("client-quizzes");
    expect(within(quizzes).getByTestId("client-quiz-jan-practice").textContent).toContain(
      "January 2027 SAT practice test",
    );
    expect(within(quizzes).queryByTestId("client-quiz-fall-diagnostic")).toBeNull();
    expect(screen.getByText("Taito’s SAT Session with Eunice · Term 3")).toBeTruthy();
    expect(screen.queryByText(/October 2, 2026/)).toBeNull();

    fireEvent.click(screen.getByTestId("taito-fall-2026-quizzes-toggle"));
    expect(within(quizzes).getByTestId("client-quiz-fall-diagnostic").textContent).toContain("82%");
    fireEvent.click(screen.getByTestId("taito-fall-2026-sessions-toggle"));
    expect(screen.getByText(/October 2, 2026/)).toBeTruthy();
  });
});
