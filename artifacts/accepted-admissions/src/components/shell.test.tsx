import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ErrorBoundary } from "@/components/error-boundary";

const currentUser = vi.hoisted(() => ({
  data: undefined as
    | {
        role: "student" | "tutor" | "administrator" | "viewer";
        displayName: string;
        title?: string | null;
        avatarUrl: string | null;
      }
    | undefined,
  isLoading: true,
  error: null as unknown,
  refetch: vi.fn(),
}));

const adminOverview = vi.hoisted(() => ({
  data: undefined as
    | {
        guidanceRequests: Array<{ id: string; resolvedAt: string | null }>;
        calendarReconnectAlerts?: Array<{ tutorProfileId: string; name: string }>;
      }
    | undefined,
}));

const dashboard = vi.hoisted(() => ({
  data: undefined as
    | {
        credits: {
          selfServeSatBooking: boolean;
          twelveSessionPlan: boolean;
        };
      }
    | undefined,
  isLoading: false,
}));

vi.mock("@clerk/react", () => ({
  useUser: () => ({ user: { fullName: "Test User", firstName: "Test", imageUrl: "" } }),
  useClerk: () => ({ signOut: vi.fn() }),
}));

vi.mock("wouter", () => ({
  Link: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useLocation: () => ["/", vi.fn()],
}));

vi.mock("@workspace/api-client-react", () => ({
  customFetch: vi.fn(async () => ({ assigned: false, completed: false })),
  getGetCurrentUserQueryKey: () => ["/api/me"],
  getGetDashboardQueryKey: () => ["/api/dashboard"],
  getGetAdminOverviewQueryKey: () => ["/api/admin/overview"],
  useGetCurrentUser: () => currentUser,
  useGetDashboard: () => dashboard,
  useGetAdminOverview: () => adminOverview,
  useUpdateCurrentUser: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
}));

import { Shell } from "./shell";

afterEach(() => {
  cleanup();
  currentUser.data = undefined;
  currentUser.isLoading = true;
  currentUser.error = null;
  dashboard.data = undefined;
  dashboard.isLoading = false;
  adminOverview.data = undefined;
});

function renderShell() {
  return render(
    <ErrorBoundary>
      <Shell>Portal content</Shell>
    </ErrorBoundary>,
  );
}

describe("Shell", () => {
  it("keeps hook order stable while portal access loads after OTP", () => {
    currentUser.isLoading = true;
    currentUser.data = undefined;

    const { rerender } = renderShell();
    expect(screen.getByText("Checking portal access…")).toBeTruthy();

    currentUser.isLoading = false;
    currentUser.data = {
      role: "student",
      displayName: "Test User",
      avatarUrl: null,
    };

    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );

    expect(screen.getByText("Portal content")).toBeTruthy();
    expect(screen.queryByText("Something went wrong")).toBeNull();
    expect(screen.getByRole("navigation", { name: "Portal navigation" })).toBeTruthy();
  });

  it("keeps the open page mounted when a later portal request fails", () => {
    currentUser.isLoading = false;
    currentUser.data = {
      role: "student",
      displayName: "Taito Goto",
      avatarUrl: null,
    };
    const { rerender } = renderShell();
    expect(screen.getByText("Portal content")).toBeTruthy();

    currentUser.error = { status: 401 };
    currentUser.isLoading = true;
    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );

    expect(screen.getByText("Portal content")).toBeTruthy();
    expect(screen.getByTestId("status-auth-reconnecting").textContent).toMatch(/Reconnecting/i);
    expect(screen.queryByText("Portal access unavailable")).toBeNull();
  });

  it("hides Finance from admin nav and offers Book sessions from the client portal", () => {
    currentUser.isLoading = false;
    currentUser.data = {
      role: "administrator",
      displayName: "Sama",
      avatarUrl: null,
    };
    const { rerender } = renderShell();
    expect(screen.queryByRole("link", { name: /Finance/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Connections" }).getAttribute("href")).toBe(
      "/admin/connections",
    );
    expect(screen.getByRole("link", { name: "Curriculum" })).toBeTruthy();

    currentUser.data = {
      role: "student",
      displayName: "Michelle",
      avatarUrl: null,
    };
    dashboard.data = {
      credits: { selfServeSatBooking: true, twelveSessionPlan: false },
    };
    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );
    expect(screen.getByRole("link", { name: "Book sessions" }).getAttribute("href")).toBe(
      "/portal#booking-schedule",
    );
    expect(screen.queryByRole("link", { name: "Connections" })).toBeNull();

    currentUser.data = {
      role: "student",
      displayName: "Taito Goto",
      avatarUrl: null,
    };
    dashboard.data = {
      credits: { selfServeSatBooking: false, twelveSessionPlan: true },
    };
    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );
    expect(screen.queryByRole("link", { name: "Book sessions" })).toBeNull();

    currentUser.data = {
      role: "viewer",
      displayName: "Ryo",
      avatarUrl: null,
    };
    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );
    expect(screen.queryByRole("link", { name: "Book sessions" })).toBeNull();
  });

  it("hides Book sessions and purchase links from tutor chrome", () => {
    currentUser.isLoading = false;
    currentUser.data = {
      role: "tutor",
      displayName: "Xavier Morales",
      avatarUrl: null,
    };
    renderShell();
    expect(screen.getByRole("link", { name: "Dashboard" }).getAttribute("href")).toBe("/tutor");
    expect(screen.getByRole("link", { name: "Curriculum" }).getAttribute("href")).toBe(
      "/tutor/curriculum",
    );
    expect(screen.getByRole("link", { name: "Profile" }).getAttribute("href")).toBe(
      "/tutor/profile",
    );
    expect(screen.queryByRole("link", { name: "Book sessions" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Purchase session credits/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Buy more SAT credits/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /Purchase SAT/i })).toBeNull();
  });

  it("shows the signed-in display name instead of Accepted Admissions User", () => {
    currentUser.isLoading = false;
    currentUser.data = {
      role: "student",
      displayName: "Accepted Admissions user",
      title: null,
      avatarUrl: null,
    };

    renderShell();

    expect(screen.getByTestId("portal-profile-display-name").textContent).toBe("Test User");
    expect(screen.queryByText("Accepted Admissions User")).toBeNull();
    expect(screen.queryByText("Accepted Admissions user")).toBeNull();
  });

  it("shows a persisted title in the header chrome", () => {
    currentUser.isLoading = false;
    currentUser.data = {
      role: "administrator",
      displayName: "Sama Noori",
      title: "Founder",
      avatarUrl: "https://example.com/sama.jpg",
    };

    renderShell();

    expect(screen.getByTestId("portal-profile-display-name").textContent).toBe("Sama Noori");
    expect(screen.getByTestId("portal-profile-title-label").textContent).toBe("Founder");
    expect(screen.getByTestId("portal-profile-menu").querySelector("img")?.getAttribute("src")).toBe(
      "https://example.com/sama.jpg",
    );
  });

  it("shows an unresolved form-submission count only to administrators", () => {
    adminOverview.data = {
      guidanceRequests: [
        { id: "sleiman", resolvedAt: null },
        { id: "handled", resolvedAt: "2026-09-01T00:00:00.000Z" },
      ],
    };
    currentUser.isLoading = false;
    currentUser.data = {
      role: "student",
      displayName: "Sophia Sleiman",
      avatarUrl: null,
    };
    const { rerender } = renderShell();
    expect(screen.queryByTestId("nav-unresolved-form-submissions")).toBeNull();

    currentUser.data = {
      role: "tutor",
      displayName: "Xavier Morales",
      avatarUrl: null,
    };
    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );
    expect(screen.queryByTestId("nav-unresolved-form-submissions")).toBeNull();

    currentUser.data = {
      role: "viewer",
      displayName: "Nabil Sleiman",
      avatarUrl: null,
    };
    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );
    expect(screen.queryByTestId("nav-unresolved-form-submissions")).toBeNull();

    currentUser.data = {
      role: "administrator",
      displayName: "Sama",
      avatarUrl: null,
    };
    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );
    const badge = screen.getByTestId("nav-unresolved-form-submissions");
    expect(badge.getAttribute("href")).toBe("/admin#guidance-request-sleiman");
    expect(badge.getAttribute("aria-label")).toBe("1 unresolved form submission");
    expect(badge.textContent).toBe("1");

    adminOverview.data = {
      guidanceRequests: [
        { id: "sleiman", resolvedAt: null },
        { id: "second", resolvedAt: null },
      ],
    };
    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );
    expect(screen.getByTestId("nav-unresolved-form-submissions").getAttribute("href")).toBe(
      "/admin#guidance-requests",
    );
    expect(screen.getByTestId("nav-unresolved-form-submissions").getAttribute("aria-label")).toBe(
      "2 unresolved form submissions",
    );
  });

  it("shows a calendar reconnect count only to administrators", () => {
    adminOverview.data = {
      guidanceRequests: [],
      calendarReconnectAlerts: [{ tutorProfileId: "eunice", name: "Eunice Chon" }],
    };
    currentUser.isLoading = false;
    currentUser.data = {
      role: "student",
      displayName: "Neel Dharni",
      avatarUrl: null,
    };
    const { rerender } = renderShell();
    expect(screen.queryByTestId("nav-calendar-reconnect")).toBeNull();
    expect(screen.queryByRole("link", { name: "Connections" })).toBeNull();

    currentUser.data = {
      role: "administrator",
      displayName: "Sama",
      avatarUrl: null,
    };
    rerender(
      <ErrorBoundary>
        <Shell>Portal content</Shell>
      </ErrorBoundary>,
    );
    const badge = screen.getByTestId("nav-calendar-reconnect");
    expect(badge.getAttribute("href")).toBe("/admin/connections");
    expect(badge.getAttribute("aria-label")).toBe("1 tutor needs to reconnect Google Calendar");
    expect(badge.textContent).toBe("1");
  });
});
