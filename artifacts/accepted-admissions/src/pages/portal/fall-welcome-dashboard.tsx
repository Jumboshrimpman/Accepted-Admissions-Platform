import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  customFetch,
  getGetDashboardQueryKey,
  useGetDashboard,
  type AdminClientPreviewBooking,
  type AdminClientPreviewOffer,
  type CurriculumSession,
  type Dashboard,
  type FinancialSummary,
} from "@workspace/api-client-react";
import { ArrowRight, BookOpenCheck, CalendarDays, CheckCircle2, ClipboardList, ExternalLink, Eye, FileText, Sparkles, Target } from "lucide-react";
import { Link, useLocation } from "wouter";
import { Badge } from "@/components/ui/badge";
import { BillingHistorySection } from "@/pages/portal/billing-history";
import { PortalInvoiceCard } from "@/pages/portal/portal-invoice-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { SessionListDisclosure } from "@/components/session-list-disclosure";
import {
  collapsedListedSessions,
  canCancelOrRescheduleSession,
  displaySessionTitle,
  formatSessionDate,
  formatSessionTimeRange,
  isSessionWorkComplete,
  isPastSession,
  optionalClientTimezone,
  sessionSubjectLabel,
  splitSessionsByEnd,
  uniqueListedSessions,
  withDisplayTimezone,
} from "@/lib/session-display";
import {
  collapsedStudentQuizzes,
  isStandaloneStudentTodo,
  sessionCalendarDayIsPast,
  sessionForStudentQuiz,
  studentQuizActionLabel,
  type QuizSessionRef,
} from "@/lib/student-quiz-list";
import { studentPreworkDeadlineCopy } from "@/lib/student-prework-deadline";
import { describeAssignmentCompletion } from "@/lib/assignment-completion";
import { sessionsForDashboardRole } from "@/lib/dashboard-session-scope";
import { BookingCard, ClientPreviewBookingCard } from "@/pages/portal/booking-card";
import {
  bookingSectionStartsCollapsed,
  CollapsibleBookingSection,
} from "@/components/collapsible-booking-section";
import { FinancialCard } from "@/pages/portal/financial-card";
import { PreworkDeadlineNote } from "@/components/prework-deadline-note";
import { SessionJoinActions } from "@/components/session-join-actions";
import { clientAdaptiveGuidance, displaySessionFocus } from "@/lib/client-adaptive-guidance";
import { collapsedCreditsHeader, isPriorityCreditsDashboard } from "@/lib/credits-remaining-label";
import { studentFacingCopy } from "@/lib/quiz-content";
import {
  PORTAL_BEGIN_RESCHEDULE_EVENT,
  PORTAL_BOOKING_SECTION_ID,
  canPurchaseOrBookSatCredits,
  scrollToPortalBooking,
  isOffPlatformProgramClient,
  shouldShowSatPaymentReceipts,
  SOPHIA_SLEIMAN_SAT_USER_ID,
  isSamaPostgradTestEmail,
  showsSelfServeCollegeConsulting,
} from "@/lib/portal-sat";
import { clientSatCreditAction } from "@/lib/portal-sat-payment";
import { isLiveListedSession } from "@/lib/quiz-content";
import { studentAssignmentHref } from "@/lib/student-attempt-ui";
import { adminCurriculumHref } from "@/lib/admin-curriculum-location";
import { ClientIntakeAction } from "@/components/client-intake-modal";
import {
  fall2026ArchiveSummary,
  isTaitoClientPortal,
  splitTaitoPortalMaterials,
  splitTaitoPortalQuizzes,
  splitTaitoPortalSessions,
} from "@/lib/taito-term-archive";

function StudentQuizResolutionButton({
  assignmentId,
  action,
}: {
  assignmentId: string;
  action: "resolve" | "undo";
}) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid={
          action === "resolve" ? `quiz-resolve-${assignmentId}` : `quiz-unresolve-${assignmentId}`
        }
        disabled={pending}
        onClick={() => {
          void (async () => {
            setPending(true);
            setError(null);
            try {
              await customFetch(`/api/assignments/${assignmentId}/resolution`, {
                method: action === "resolve" ? "POST" : "DELETE",
                responseType: "json",
              });
              await queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
            } catch {
              setError("Could not update that quiz. Try again.");
            } finally {
              setPending(false);
            }
          })();
        }}
      >
        {action === "resolve" ? "Resolve" : "Undo"}
      </Button>
      {error ? (
        <p className="text-sm text-destructive" data-testid="quiz-resolve-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function fallbackCurriculumSessions(dashboard: Dashboard): CurriculumSession[] {
  return dashboard.upcomingSessions.map((session) => ({
    ...session,
    readiness: session.status === "completed" ? "complete" : "ready",
    nextAction: "Open session plan",
    currentFocus:
      session.subject.toUpperCase() === "IELTS"
        ? "Build confident English communication."
        : "Strengthen SAT reasoning and precision.",
    preparation: null,
    latestResult: null,
  }));
}

function sessionPlanHref(session: CurriculumSession): string {
  return `/portal/courses/${session.courseId}/sessions/${session.id}`;
}

function primaryHref(session: CurriculumSession): string {
  if (session.preparation) {
    return studentAssignmentHref(session.preparation.id, session.preparation.latestAttemptStatus);
  }
  return sessionPlanHref(session);
}

function materialDownloadName(url: string): string | undefined {
  if (!/\.pdf(?:$|\?)/i.test(url)) return undefined;
  return decodeURIComponent(url.split("/").pop()?.split("?")[0] || "download.pdf");
}

function readinessLabel(session: CurriculumSession): string {
  if (session.readiness === "complete") return "Complete";
  if (session.readiness === "in_progress") {
    return describeAssignmentCompletion({
      attemptStatus: session.preparation?.latestAttemptStatus ?? "active",
    }).label;
  }
  if (session.readiness === "not_started") return "Preparation due";
  if (session.readiness === "unavailable") return "Unavailable";
  return session.latestResult ? "Ready · result available" : "Ready";
}

/** Status for a meeting that has already ended. Prep-due and in-progress labels no longer apply. */
function pastReadinessLabel(session: CurriculumSession): string {
  if (session.readiness === "complete") return "Complete";
  return session.latestResult ? "Ended · result available" : "Ended";
}

export default function FallWelcomeDashboard() {
  const { data: dashboard, isLoading, error } = useGetDashboard();

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl space-y-5">
        <Skeleton className="h-56 rounded-3xl" />
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-[34rem] rounded-2xl" />
      </div>
    );
  }

  if (error || !dashboard) {
    return (
      <Card className="mx-auto max-w-xl border-destructive/20 bg-destructive/5">
        <CardContent className="p-8 text-center">
          <h1 className="text-xl font-semibold">Curriculum is unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">Please try again in a moment.</p>
        </CardContent>
      </Card>
    );
  }

  return <ClientDashboardView dashboard={dashboard} />;
}

export function ClientDashboardView({
  dashboard,
  adminPreview = false,
  previewFinancials,
  previewOffer,
  previewOffers,
  previewBooking,
}: {
  dashboard: Dashboard;
  adminPreview?: boolean;
  previewFinancials?: FinancialSummary;
  previewOffer?: AdminClientPreviewOffer;
  previewOffers?: AdminClientPreviewOffer[];
  previewBooking?: AdminClientPreviewBooking;
}) {
  const viewer = dashboard.user.role === "viewer" || adminPreview;
  const studentSatCommerce =
    canPurchaseOrBookSatCredits(dashboard.user.role) && !adminPreview;
  const [location, setLocation] = useLocation();
  const [showPaymentSuccess, setShowPaymentSuccess] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== `#${PORTAL_BOOKING_SECTION_ID}`) return;
    const timer = window.setTimeout(() => {
      document.getElementById(PORTAL_BOOKING_SECTION_ID)?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 150);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const query = location.includes("?") ? location.slice(location.indexOf("?") + 1) : "";
    const params = new URLSearchParams(query);
    if (params.get("payment") !== "success") return;
    setShowPaymentSuccess(true);
    params.delete("payment");
    const nextQuery = params.toString();
    const pathOnly = location.split("?")[0] || "/portal";
    setLocation(nextQuery ? `${pathOnly}?${nextQuery}` : pathOnly, { replace: true });
    const timer = window.setTimeout(() => {
      scrollToPortalBooking();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [location, setLocation]);

  const offPlatformBilling = isOffPlatformProgramClient(dashboard.credits);
  const collegeConsulting = showsSelfServeCollegeConsulting(dashboard.credits);
  const twelveSessionPlan = dashboard.credits.twelveSessionPlan === true;
  const taitoPortal = isTaitoClientPortal({
    twelveSessionPlan,
    email: dashboard.user.email,
    displayName: dashboard.user.displayName,
    viewingAs: dashboard.user.viewingAs,
  });
  const showSelfServeBooking =
    collegeConsulting ||
    (dashboard.credits.selfServeSatBooking === true && !offPlatformBilling);
  // Viewers never get buy/book chrome. Admin preview of a self-serve client stays read-only.
  const showPurchaseCard = showSelfServeBooking && (studentSatCommerce || adminPreview);
  const mirroredStudent = dashboard.user.viewingAs;
  const clientTimezone = optionalClientTimezone(
    mirroredStudent?.timezone ?? dashboard.user.timezone,
  );
  const now = new Date();
  const firstName = (mirroredStudent?.displayName ?? dashboard.user.displayName)
    .trim()
    .split(/\s+/)[0] || "there";
  const [showAllSessions, setShowAllSessions] = useState(false);
  const [showAllQuizzes, setShowAllQuizzes] = useState(false);
  const [showResolvedQuizzes, setShowResolvedQuizzes] = useState(false);
  const [showArchiveResolvedQuizzes, setShowArchiveResolvedQuizzes] = useState(false);
  const [showFallSessions, setShowFallSessions] = useState(false);
  const [showFallQuizzes, setShowFallQuizzes] = useState(false);
  const [showFallMaterials, setShowFallMaterials] = useState(false);
  const canResolveQuiz = dashboard.user.role === "student" && !adminPreview;
  const datedSessions: QuizSessionRef[] = [
    ...(dashboard.curriculumSessions?.length
      ? dashboard.curriculumSessions
      : fallbackCurriculumSessions(dashboard)),
    ...(dashboard.upcomingSessions ?? []),
  ];
  const quizSplit = taitoPortal
    ? splitTaitoPortalQuizzes(dashboard.assignments, datedSessions, clientTimezone)
    : { current: dashboard.assignments, archive: [] as typeof dashboard.assignments };
  const quizList = collapsedStudentQuizzes(quizSplit.current, datedSessions, {
    expanded: showAllQuizzes,
    now,
    clientTimezone,
  });
  const archiveQuizList = collapsedStudentQuizzes(quizSplit.archive, datedSessions, {
    expanded: true,
    now,
    clientTimezone,
  });
  const scopedSessions = sessionsForDashboardRole(
    dashboard.curriculumSessions?.length
      ? dashboard.curriculumSessions
      : fallbackCurriculumSessions(dashboard),
    dashboard.user.role === "viewer" && mirroredStudent?.id
      ? { id: mirroredStudent.id, role: "student" }
      : dashboard.user,
  );
  const listedSessions = uniqueListedSessions(
    scopedSessions.sort(
      (left, right) => new Date(left.dateTime).getTime() - new Date(right.dateTime).getTime(),
    ),
  );
  const sessionSplit = taitoPortal
    ? splitTaitoPortalSessions(listedSessions, clientTimezone)
    : { current: listedSessions, archive: [] as typeof listedSessions };
  const sessions = sessionSplit.current;
  const archiveSessions = sessionSplit.archive;
  const materialSplit = taitoPortal
    ? splitTaitoPortalMaterials(dashboard.materials ?? [], datedSessions, clientTimezone)
    : { current: dashboard.materials ?? [], archive: [] as NonNullable<typeof dashboard.materials> };
  const sessionList = collapsedListedSessions(sessions, false);
  // The roadmap lists only meetings whose end time is still ahead. Ended
  // meetings move to the collapsed Past sessions list below it.
  const roadmapSplit = splitSessionsByEnd(sessions, now);
  const roadmapCanToggle = roadmapSplit.upcoming.length > 3;
  const roadmapHiddenCount = roadmapCanToggle ? roadmapSplit.upcoming.length - 3 : 0;
  const roadmapSessions =
    roadmapCanToggle && !showAllSessions
      ? roadmapSplit.upcoming.slice(0, 3)
      : roadmapSplit.upcoming;
  const pastRoadmapSessions = roadmapSplit.past;
  const hasUpcomingReservedSession = [
    ...sessionList.upcoming,
    ...(dashboard.upcomingSessions ?? []),
  ].some(
    (session) => isLiveListedSession(session) && canCancelOrRescheduleSession(session),
  );
  const creditAction = clientSatCreditAction({
    remainingHours: dashboard.credits.remainingHours,
    hasUpcomingReservedSession,
  });
  const bookSessionLabel = collegeConsulting
    ? "Book a College Consulting session"
    : "Book a SAT session";
  const buyMoreLabel = collegeConsulting
    ? "Buy College Consulting hours"
    : "Buy more SAT credits";
  const purchaseLabel = collegeConsulting
    ? "Purchase College Consulting hours"
    : "Purchase session credits";
  const calendarDayPast = (session: { dateTime: string | Date; timezone: string }) =>
    sessionCalendarDayIsPast(session, now, clientTimezone);
  const nextSession =
    sessionList.upcoming[0] ??
    sessions.find((session) => session.readiness !== "complete" && !calendarDayPast(session)) ??
    sessions.find((session) => !calendarDayPast(session)) ??
    sessions.at(-1);
  const featuredQuizSettled = nextSession ? calendarDayPast(nextSession) : false;
  const analysis = nextSession?.latestResult?.analysis;
  const guidance = analysis ? clientAdaptiveGuidance(analysis) : null;
  const completed = sessions.filter(isSessionWorkComplete).length;
  const portalUserId = mirroredStudent?.id ?? dashboard.user.id;
  const sophiaPortal = portalUserId === SOPHIA_SLEIMAN_SAT_USER_ID;
  const bookingCollapsed = bookingSectionStartsCollapsed(portalUserId);
  const bookingSectionTitle = collegeConsulting
    ? "Pay and book a College Consulting session"
    : "Pay and book a session with a tutor";
  const priorityDashboard = isPriorityCreditsDashboard({
    userId: portalUserId,
    email: mirroredStudent?.email ?? dashboard.user.email,
    viewingAs: mirroredStudent,
  });
  const creditsSummary = collapsedCreditsHeader({
    priority: priorityDashboard,
    collegeConsulting,
    purchasedHours: dashboard.credits.purchasedHours,
    remainingHours: dashboard.credits.remainingHours,
    creditsRemainingLabel: dashboard.credits.creditsRemainingLabel,
    tutors: dashboard.credits.collegeConsultingTutors,
  });
  const renderRoadmapRow = (
    session: (typeof sessions)[number],
    past = false,
    indexBase: readonly (typeof sessions)[number][] = sessions,
  ) => {
                const index = indexBase.findIndex((candidate) => candidate.id === session.id);
                return (
                <li
                  key={session.id}
                  className={!past && session.id === nextSession?.id ? "bg-primary/[0.035]" : ""}
                  data-testid={past ? `portal-past-session-${session.id}` : undefined}
                >
                  <div className="grid gap-4 px-5 py-4 sm:px-6 lg:grid-cols-[3rem_12rem_1fr_10rem_auto] lg:items-center">
                    <div
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-sm font-semibold"
                      data-testid={`roadmap-session-number-${session.id}`}
                    >
                      {index + 1}
                    </div>
                    <div>
                      <p className="font-semibold">{formatSessionDate(withDisplayTimezone(session, clientTimezone))}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{formatSessionTimeRange(withDisplayTimezone(session, clientTimezone))}</p>
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={sessionSubjectLabel(session.subject) === "English" ? "secondary" : "outline"}>{sessionSubjectLabel(session.subject)}</Badge>
                        <span className="truncate text-sm font-medium">{displaySessionFocus(session.currentFocus, session.latestResult?.analysis, "Open the session to review the focus.")}</span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {session.preparation
                          ? `Before: ${studentFacingCopy(session.preparation.title) || "assigned pre-work"}`
                          : "Before: no required pre-work"} · During: published {sessionSubjectLabel(session.subject)} plan · After: {session.hasReport ? "report ready" : "feedback and report"}
                      </p>
                      <PreworkDeadlineNote
                        label={
                          session.preparation
                            ? studentPreworkDeadlineCopy({
                                assignment: session.preparation,
                                session,
                                pastSessionDay: calendarDayPast(session),
                                clientTimezone,
                              })
                            : null
                        }
                        testId={`roadmap-prework-deadline-${session.id}`}
                      />
                    </div>
                    <div className="flex items-center gap-2 text-sm">
                      {session.readiness === "complete" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : session.readiness === "not_started" ? <Target className="h-4 w-4 text-amber-600" /> : <BookOpenCheck className="h-4 w-4 text-primary" />}
                      <span>{past ? pastReadinessLabel(session) : readinessLabel(session)}</span>
                    </div>
                    {adminPreview ? (
                      <Button disabled variant="ghost" size="sm">Read only</Button>
                    ) : (
                      <div className="flex flex-col items-stretch gap-2 lg:items-end">
                        {past ? null : (
                          <SessionJoinActions
                            meetingUrl={session.meetingUrl}
                            calendarEventUrl={session.calendarEventUrl}
                          />
                        )}
                        <Button asChild variant={!past && session.id === nextSession?.id ? "default" : "ghost"} size="sm">
                          <Link href={`/portal/courses/${session.courseId}/sessions/${session.id}`}>
                            Open <ArrowRight className="ml-2 h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </div>
                    )}
                  </div>
                </li>
                );
  };
  const upcomingMeeting = nextSession ? (
        <Card className="border-primary/25 shadow-sm" data-testid="client-upcoming-meeting">
          <CardContent className="grid gap-5 p-5 sm:p-6 lg:grid-cols-[1.1fr_1fr_auto] lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{sessionSubjectLabel(nextSession.subject)}</Badge>
                <span className="text-sm text-muted-foreground">Next meeting · {formatSessionDate(withDisplayTimezone(nextSession, clientTimezone))}</span>
              </div>
              <h2 className="mt-3 text-2xl font-semibold">{displaySessionTitle(nextSession.title, nextSession.subject)}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{formatSessionTimeRange(withDisplayTimezone(nextSession, clientTimezone))}</p>
            </div>
            <div className="rounded-xl bg-muted/40 p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Current focus</p>
              <p className="mt-2 text-sm font-medium">{displaySessionFocus(nextSession.currentFocus, analysis, "Open the session to review the focus.")}</p>
              <p className="mt-2 text-xs text-muted-foreground" data-testid="featured-prework-summary">
                {nextSession.preparation
                  ? [
                      studentFacingCopy(nextSession.preparation.title),
                      (nextSession.preparation.questionCount ?? 0) > 0
                        ? `${nextSession.preparation.questionCount} questions`
                        : null,
                      featuredQuizSettled ? "Complete" : readinessLabel(nextSession),
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "No required preparation."}
              </p>
              <PreworkDeadlineNote
                label={
                  nextSession.preparation
                    ? studentPreworkDeadlineCopy({
                        assignment: nextSession.preparation,
                        session: nextSession,
                        pastSessionDay: featuredQuizSettled,
                        clientTimezone,
                      })
                    : null
                }
                testId="featured-prework-deadline"
              />
            </div>
            <div className="flex flex-col gap-2">
              {adminPreview ? <Button disabled size="lg">Read only</Button> : <>
                <Button asChild size="lg" className="w-full lg:w-auto">
                  <Link href={featuredQuizSettled ? sessionPlanHref(nextSession) : primaryHref(nextSession)}>
                    {featuredQuizSettled
                      ? "Open session plan"
                      : viewer && nextSession.preparation && !nextSession.latestResult
                        ? "Review preparation"
                        : nextSession.nextAction}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
                <SessionJoinActions
                  meetingUrl={nextSession.meetingUrl}
                  calendarEventUrl={nextSession.calendarEventUrl}
                />
              </>}
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card data-testid="client-upcoming-meeting"><CardContent className="p-8 text-center text-sm text-muted-foreground">{taitoPortal ? "Your 2027 sessions will appear here when they are scheduled." : "Your sessions will appear here when they are scheduled."}</CardContent></Card>
      );

  const creditsSection = showPurchaseCard ? (
        <details className="rounded-2xl border bg-card" data-testid="client-credit-balance">
          <summary className="cursor-pointer px-5 py-4 text-lg font-semibold">
            <span className="inline-flex items-center gap-2">
              <Target className="h-5 w-5 text-primary" />
              {creditsSummary}
            </span>
          </summary>
          <div className="space-y-3 border-t px-5 py-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border p-4">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Purchased</p>
                <p className="mt-1 text-2xl font-semibold">{dashboard.credits.purchasedHours}</p>
              </div>
              <div className="rounded-xl border p-4">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Used</p>
                <p className="mt-1 text-2xl font-semibold">{dashboard.credits.usedHours}</p>
                <p className="mt-1 text-xs text-muted-foreground">Currently reserved or completed</p>
              </div>
              <div className="rounded-xl border p-4">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Remaining</p>
                <p className="mt-1 text-2xl font-semibold">{dashboard.credits.remainingHours}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {creditAction === "reschedule"
                    ? "Reserved on an upcoming session"
                    : "Available to book"}
                </p>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Used + remaining equals purchased. A cancelled session that restored credit returns to remaining, so you can book a new time.
            </p>
            {studentSatCommerce && (
              <div className="mt-4 flex flex-wrap gap-2">
                {creditAction === "book" ? (
                  <>
                    <Button
                      type="button"
                      className="rounded-full"
                      onClick={() =>
                        scrollToPortalBooking()
                      }
                    >
                      {bookSessionLabel}
                    </Button>
                    <Button asChild variant="outline" className="rounded-full">
                      <Link href="/portal/sat" data-testid="link-portal-sat-pay">
                        {buyMoreLabel}
                      </Link>
                    </Button>
                  </>
                ) : creditAction === "reschedule" ? (
                  <>
                    <Button
                      type="button"
                      className="rounded-full"
                      data-testid="button-dashboard-change-session-time"
                      onClick={() => {
                        const upcoming = sessionList.upcoming.find(
                          (session) =>
                            isLiveListedSession(session) && canCancelOrRescheduleSession(session),
                        );
                        if (upcoming) {
                          window.dispatchEvent(
                            new CustomEvent(PORTAL_BEGIN_RESCHEDULE_EVENT, {
                              detail: { sessionId: upcoming.id },
                            }),
                          );
                        }
                        scrollToPortalBooking();
                      }}
                    >
                      Change time
                    </Button>
                    <Button asChild variant="outline" className="rounded-full">
                      <Link href="/portal/sat" data-testid="link-portal-sat-pay">
                        {buyMoreLabel}
                      </Link>
                    </Button>
                  </>
                ) : (
                  <>
                    <Button asChild className="rounded-full">
                      <Link href="/portal/sat" data-testid="link-portal-sat-pay">
                        {purchaseLabel}
                      </Link>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="rounded-full"
                      onClick={() =>
                        scrollToPortalBooking()
                      }
                    >
                      {bookSessionLabel}
                    </Button>
                  </>
                )}
                {isSamaPostgradTestEmail(dashboard.user.email) && !collegeConsulting ? (
                  <Button asChild variant="outline" className="rounded-full">
                    <Link href="/portal/sat?flow=consulting" data-testid="link-portal-consulting-trial">
                      Book College Consulting
                    </Link>
                  </Button>
                ) : null}
              </div>
            )}
          </div>
        </details>
      ) : null;

  const invoiceCard =
    !adminPreview && dashboard.user.role === "student" && dashboard.openInvoice ? (
      <PortalInvoiceCard invoice={dashboard.openInvoice} />
    ) : null;

  const billingSection = !offPlatformBilling && dashboard.user.role !== "viewer" ? (
        <BillingHistorySection clientId={adminPreview ? dashboard.user.id : undefined} />
      ) : null;

  const quizzesSection = (
      <Card data-testid="client-quizzes">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-lg">
            <ClipboardList className="h-5 w-5 text-primary" />
            Quizzes
          </CardTitle>
          <CardDescription>
            {taitoPortal
              ? "2027 practice and diagnostics stay in this list. Fall 2026 quizzes stay reviewable under Fall 2026. Open quizzes come first, soonest due date first. Show more reveals the rest. Resolve hides a quiz from this active list without deleting it."
              : "Assigned practice and diagnostics for this account. Open quizzes come first, soonest due date first, including overdue work. A quiz without its own deadline uses the session start, including follow-up homework. Completed quizzes follow, newest first. Show more reveals the rest. Resolve hides a quiz from this active list without deleting it."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {dashboard.assignments.length > 0 ? (
            <>
              {quizList.visible.map((quiz) => {
                const quizTitle = studentFacingCopy(quiz.assignment.title);
                return (
                <div
                  key={quiz.assignment.id}
                  className="flex flex-col gap-2 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
                  data-testid={`client-quiz-${quiz.assignment.id}`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {quizTitle ? <p className="font-semibold">{quizTitle}</p> : null}
                      {isStandaloneStudentTodo(quiz.assignment) ? (
                        <Badge variant="secondary" data-testid={`client-quiz-todo-${quiz.assignment.id}`}>
                          To-do
                        </Badge>
                      ) : null}
                      <Badge variant="outline">{quiz.status}</Badge>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {quiz.assignment.subject}
                      {(quiz.assignment.questionCount ?? 0) > 0
                        ? ` · ${quiz.assignment.questionCount} questions`
                        : ""}
                    </p>
                    <PreworkDeadlineNote
                      label={studentPreworkDeadlineCopy({
                        assignment: quiz.assignment,
                        session: sessionForStudentQuiz(quiz.assignment, datedSessions),
                        pastSessionDay: quiz.pastSessionDay,
                        clientTimezone,
                      })}
                      testId={`prework-deadline-${quiz.assignment.id}`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canResolveQuiz ? (
                      <StudentQuizResolutionButton assignmentId={quiz.assignment.id} action="resolve" />
                    ) : null}
                    {adminPreview ? (
                      <Button asChild variant="ghost" size="sm">
                        <Link
                          href={adminCurriculumHref({
                            section: "curriculum",
                            tab: "quizzes",
                            quiz: quiz.assignment.id,
                          })}
                        >
                          Review quiz
                          <ArrowRight className="ml-2 h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    ) : (
                      <Button asChild variant="ghost" size="sm">
                        <Link href={studentAssignmentHref(quiz.assignment.id, quiz.assignment.latestAttemptStatus)}>
                          {studentQuizActionLabel(quiz, viewer)}
                          <ArrowRight className="ml-2 h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
                );
              })}
              {quizList.visible.length === 0 ? (
                <p className="py-3 text-sm text-muted-foreground">
                  {taitoPortal ? "No 2027 quizzes are assigned yet." : "No active quizzes."}
                </p>
              ) : null}
              <SessionListDisclosure
                canToggle={quizList.canToggle}
                expanded={showAllQuizzes}
                onToggle={() => setShowAllQuizzes((value) => !value)}
                testId="assignment-notifications-show-more"
              />
              {quizList.resolved.length > 0 ? (
                <div className="border-t pt-3" data-testid="client-resolved-quizzes">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-expanded={showResolvedQuizzes}
                    data-testid="client-resolved-quizzes-toggle"
                    onClick={() => setShowResolvedQuizzes((value) => !value)}
                  >
                    Resolved ({quizList.resolved.length})
                  </Button>
                  {showResolvedQuizzes
                    ? quizList.resolved.map((quiz) => {
                        const quizTitle = studentFacingCopy(quiz.assignment.title);
                        return (
                          <div
                            key={quiz.assignment.id}
                            className="mt-2 flex flex-col gap-2 rounded-xl border border-dashed p-4 sm:flex-row sm:items-center sm:justify-between"
                            data-testid={`client-quiz-${quiz.assignment.id}`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                {quizTitle ? <p className="font-semibold">{quizTitle}</p> : null}
                                <Badge variant="outline" data-testid={`quiz-resolved-mark-${quiz.assignment.id}`}>
                                  {canResolveQuiz ? "Resolved" : "Resolved by the student"}
                                </Badge>
                              </div>
                              <p className="mt-1 text-sm text-muted-foreground">{quiz.assignment.subject}</p>
                            </div>
                            {canResolveQuiz ? (
                              <StudentQuizResolutionButton
                                assignmentId={quiz.assignment.id}
                                action="undo"
                              />
                            ) : null}
                          </div>
                        );
                      })
                    : null}
                </div>
              ) : null}
              {taitoPortal && archiveQuizList.ordered.length + archiveQuizList.resolved.length > 0 ? (
                <div className="border-t pt-3" data-testid="taito-fall-2026-quizzes">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-expanded={showFallQuizzes}
                    data-testid="taito-fall-2026-quizzes-toggle"
                    onClick={() => setShowFallQuizzes((value) => !value)}
                  >
                    {showFallQuizzes
                      ? "Show less"
                      : fall2026ArchiveSummary(
                          archiveQuizList.ordered.length + archiveQuizList.resolved.length,
                          "quizzes",
                        )}
                  </Button>
                  {showFallQuizzes ? (
                    <div className="mt-3 space-y-3">
                      {archiveQuizList.ordered.map((quiz) => {
                        const quizTitle = studentFacingCopy(quiz.assignment.title);
                        return (
                          <div
                            key={quiz.assignment.id}
                            className="flex flex-col gap-2 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
                            data-testid={`client-quiz-${quiz.assignment.id}`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                {quizTitle ? <p className="font-semibold">{quizTitle}</p> : null}
                                <Badge variant="outline">{quiz.status}</Badge>
                              </div>
                              <p className="mt-1 text-sm text-muted-foreground">{quiz.assignment.subject}</p>
                            </div>
                            {adminPreview ? (
                              <Button asChild variant="ghost" size="sm">
                                <Link
                                  href={adminCurriculumHref({
                                    section: "curriculum",
                                    tab: "quizzes",
                                    quiz: quiz.assignment.id,
                                  })}
                                >
                                  Review quiz
                                  <ArrowRight className="ml-2 h-3.5 w-3.5" />
                                </Link>
                              </Button>
                            ) : (
                              <Button asChild variant="ghost" size="sm">
                                <Link href={studentAssignmentHref(quiz.assignment.id, quiz.assignment.latestAttemptStatus)}>
                                  {studentQuizActionLabel(quiz, viewer)}
                                  <ArrowRight className="ml-2 h-3.5 w-3.5" />
                                </Link>
                              </Button>
                            )}
                          </div>
                        );
                      })}
                      {archiveQuizList.resolved.length > 0 ? (
                        <div className="border-t pt-3" data-testid="taito-fall-2026-resolved-quizzes">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-expanded={showArchiveResolvedQuizzes}
                            data-testid="taito-fall-2026-resolved-quizzes-toggle"
                            onClick={() => setShowArchiveResolvedQuizzes((value) => !value)}
                          >
                            Resolved ({archiveQuizList.resolved.length})
                          </Button>
                          {showArchiveResolvedQuizzes
                            ? archiveQuizList.resolved.map((quiz) => (
                                <div
                                  key={quiz.assignment.id}
                                  className="mt-2 rounded-xl border border-dashed p-4"
                                  data-testid={`client-quiz-${quiz.assignment.id}`}
                                >
                                  <p className="font-semibold">{studentFacingCopy(quiz.assignment.title)}</p>
                                </div>
                              ))
                            : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <p className="py-3 text-sm text-muted-foreground">No quizzes are assigned yet.</p>
          )}
        </CardContent>
      </Card>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-14" data-testid="client-dashboard">
      {!adminPreview && dashboard.user.role === "student" ? <ClientIntakeAction /> : null}
      <section
        className="overflow-hidden rounded-3xl bg-brand-ink px-6 py-8 text-white shadow-xl shadow-primary/10 sm:px-9"
        data-testid="portal-curriculum-section"
      >
        <div className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-white/65">
              {taitoPortal ? "2027 curriculum" : "Your curriculum"}
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
              {`Welcome back, ${firstName}.`}
            </h1>
            <p className="mt-3 text-white/75">
              {taitoPortal
                ? "2027 sessions, quizzes, and pre-work stay here. Fall 2026 work remains available under Fall 2026."
                : "Open a meeting to review preparation, join Google Meet, or continue SAT practice."}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
              <p className="text-white/65">Progress</p>
              <p className="mt-1 text-lg font-semibold">
                {completed} of {sessions.length}
              </p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
              <p className="text-white/65">Upcoming</p>
              <p className="mt-1 text-lg font-semibold">
                {sessions.filter((session) => session.readiness !== "complete").length} meeting
                {sessions.filter((session) => session.readiness !== "complete").length === 1 ? "" : "s"}
              </p>
            </div>
          </div>
        </div>
      </section>

      {priorityDashboard ? upcomingMeeting : null}
      {priorityDashboard ? creditsSection : null}
      {sophiaPortal ? quizzesSection : null}

      {viewer && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <Eye className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">
              {adminPreview
                ? "Read-only client preview"
                : mirroredStudent
                  ? `Viewing as ${mirroredStudent.displayName}`
                  : "Parent view"}
            </p>
            <p className="mt-1 text-amber-800">
              {adminPreview
                ? "Open quizzes and session materials to review them. Booking, meetings, and student actions stay disabled."
                : "Parent view is read-only. You can review the plan, preparation, and published results. Only the student can complete work."}
            </p>
          </div>
        </div>
      )}

      {showPaymentSuccess && studentSatCommerce && showSelfServeBooking && (
        <div
          role="status"
          data-testid="payment-success-banner"
          className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <p className="font-semibold">Payment received — credits are ready</p>
            <p className="mt-1 text-emerald-800">
              You have {dashboard.credits.remainingHours} prepaid hour
              {dashboard.credits.remainingHours === 1 ? "" : "s"} available. Choose a tutor and time on the schedule below.
            </p>
            <Button
              className="mt-3 rounded-full"
              size="sm"
              onClick={() =>
                scrollToPortalBooking()
              }
            >
              View booking schedule
            </Button>
          </div>
        </div>
      )}

      {priorityDashboard ? null : creditsSection}

      {priorityDashboard ? null : invoiceCard}
      {priorityDashboard ? null : billingSection}

      {studentSatCommerce && showSelfServeBooking ? (
        <CollapsibleBookingSection collapsed={bookingCollapsed} title={bookingSectionTitle}>
        <BookingCard
          collegeConsulting={collegeConsulting}
          consultingCatalog={
            collegeConsulting && isSamaPostgradTestEmail(dashboard.user.email)
          }
          initialRemainingHours={dashboard.credits.remainingHours}
          initialPurchasedHours={dashboard.credits.purchasedHours}
          fallbackSessions={[
            ...(dashboard.upcomingSessions ?? []),
            ...sessions,
          ]}
        />
        </CollapsibleBookingSection>
      ) : null}
      {adminPreview && showSelfServeBooking && previewBooking ? (
        <CollapsibleBookingSection collapsed={bookingCollapsed} title={bookingSectionTitle}>
        <ClientPreviewBookingCard
          previewBooking={previewBooking}
          clientTimezone={clientTimezone}
          remainingHours={previewFinancials?.remainingHours ?? dashboard.credits.remainingHours}
          hasVerifiedPayment={
            previewFinancials?.payments.some(
              (payment) =>
                Boolean(payment.verifiedAt) ||
                payment.status === "paid" ||
                payment.status === "partially_paid",
            ) ?? false
          }
          offPlatformBilling={offPlatformBilling}
          hasAssignedProgramSessions={
            (dashboard.curriculumSessions?.length ?? 0) > 0 ||
            (dashboard.upcomingSessions?.length ?? 0) > 0
          }
        />
        </CollapsibleBookingSection>
      ) : null}

      {priorityDashboard ? null : upcomingMeeting}

      {nextSession?.latestResult && analysis && (
        <Card className="border-accent/20 bg-accent/[0.03]">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-lg"><Sparkles className="h-5 w-5 text-accent" />Adaptive guidance</CardTitle>
              <Badge variant="outline">{analysis.label} · shared with your tutor</Badge>
            </div>
            <CardDescription>Based only on the latest finalized {sessionSubjectLabel(nextSession.subject)} result.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border bg-background p-4"><p className="text-xs font-semibold uppercase text-muted-foreground">Strength</p><p className="mt-2 text-sm">{studentFacingCopy(guidance?.strength) || "Keep building your baseline."}</p></div>
            <div className="rounded-xl border bg-background p-4" data-testid="adaptive-missed-skill"><p className="text-xs font-semibold uppercase text-muted-foreground">Missed skill</p><p className="mt-2 text-sm">{studentFacingCopy(guidance?.missedSkill) || "No repeated missed skill yet."}</p></div>
            <div className="rounded-xl border bg-background p-4" data-testid="adaptive-next-practice"><p className="text-xs font-semibold uppercase text-muted-foreground">Next practice</p><p className="mt-2 text-sm">{studentFacingCopy(guidance?.nextPractice) || "Continue with the published session plan."}</p></div>
          </CardContent>
        </Card>
      )}

      {sophiaPortal ? null : quizzesSection}


      {(dashboard.materials?.length ?? 0) > 0 ? (
        <Card data-testid="client-materials">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileText className="h-5 w-5 text-primary" />
              Materials
            </CardTitle>
            <CardDescription>
              {taitoPortal
                ? "2027 notes and files stay here. Fall 2026 files remain available under Fall 2026."
                : "Notes and files from your sessions. Download them here, the same files attached to the meeting."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {materialSplit.current.map((material) => (
              <div
                key={material.id}
                className="flex flex-col gap-2 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
                data-testid={`client-material-${material.id}`}
              >
                <div className="min-w-0">
                  <p className="font-semibold">{material.title}</p>
                  {material.description ? (
                    <p className="mt-1 text-sm text-muted-foreground">{material.description}</p>
                  ) : null}
                </div>
                <a
                  href={material.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={materialDownloadName(material.url)}
                  data-testid={`client-material-download-${material.id}`}
                  className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
                >
                  <ExternalLink className="h-4 w-4" />
                  {materialDownloadName(material.url) ? `Download ${material.title}` : "Open resource"}
                </a>
              </div>
            ))}
            {taitoPortal && materialSplit.current.length === 0 ? (
              <p className="py-3 text-sm text-muted-foreground">No 2027 materials yet.</p>
            ) : null}
            {taitoPortal && materialSplit.archive.length > 0 ? (
              <div className="border-t pt-3" data-testid="taito-fall-2026-materials">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-expanded={showFallMaterials}
                  data-testid="taito-fall-2026-materials-toggle"
                  onClick={() => setShowFallMaterials((value) => !value)}
                >
                  {showFallMaterials
                    ? "Show less"
                    : fall2026ArchiveSummary(materialSplit.archive.length, "materials")}
                </Button>
                {showFallMaterials
                  ? materialSplit.archive.map((material) => (
                      <div
                        key={material.id}
                        className="mt-3 flex flex-col gap-2 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
                        data-testid={`client-material-${material.id}`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold">{material.title}</p>
                          {material.description ? (
                            <p className="mt-1 text-sm text-muted-foreground">{material.description}</p>
                          ) : null}
                        </div>
                        <a
                          href={material.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          download={materialDownloadName(material.url)}
                          data-testid={`client-material-download-${material.id}`}
                          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
                        >
                          <ExternalLink className="h-4 w-4" />
                          {materialDownloadName(material.url) ? `Download ${material.title}` : "Open resource"}
                        </a>
                      </div>
                    ))
                  : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card className="overflow-hidden">
        <CardHeader className="border-b px-5 py-5 sm:px-6">
          <CardTitle className="flex items-center gap-2 text-xl"><CalendarDays className="h-5 w-5 text-primary" />Session roadmap</CardTitle>
          <CardDescription>
            {taitoPortal
              ? "2027 meetings are shown first. Open any meeting to see its before, during, and after learning loop. Fall 2026 dates stay under Fall 2026."
              : "The next three upcoming meetings are shown first. Open any meeting to see its before, during, and after learning loop. Past meetings are under Past sessions."}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {roadmapSplit.upcoming.length > 0 ? (
            <ol id="portal-session-roadmap" className="divide-y">
              {roadmapSessions.map((session) => renderRoadmapRow(session))}
            </ol>
          ) : (
            <p className="px-6 py-10 text-center text-sm text-muted-foreground" data-testid="portal-session-roadmap-empty">
              {sessions.length > 0
                ? "No upcoming sessions are scheduled. Past sessions are listed below."
                : taitoPortal
                  ? archiveSessions.length > 0
                    ? "No 2027 sessions are scheduled yet. Fall 2026 sessions are listed below."
                    : "No 2027 sessions are visible for this account."
                  : "No sessions are visible for this account."}
            </p>
          )}
          {roadmapCanToggle ? (
            <div className="border-t px-5 py-4 sm:px-6">
              <SessionListDisclosure
                canToggle={roadmapCanToggle}
                expanded={showAllSessions}
                onToggle={() => setShowAllSessions((value) => !value)}
                collapsedLabel={`See more (${roadmapHiddenCount})`}
                controlsId="portal-session-roadmap"
              />
            </div>
          ) : null}
          {pastRoadmapSessions.length > 0 ? (
            <details className="border-t" data-testid="portal-past-sessions">
              <summary className="cursor-pointer px-5 py-4 text-base font-semibold sm:px-6">
                Past sessions ({pastRoadmapSessions.length})
              </summary>
              <ol id="portal-past-sessions-list" className="divide-y border-t">
                {pastRoadmapSessions.map((session) => renderRoadmapRow(session, true))}
              </ol>
            </details>
          ) : null}
          {taitoPortal && archiveSessions.length > 0 ? (
            <div className="border-t" data-testid="taito-fall-2026-sessions">
              <div className="px-5 py-4 sm:px-6">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-expanded={showFallSessions}
                  data-testid="taito-fall-2026-sessions-toggle"
                  onClick={() => setShowFallSessions((value) => !value)}
                >
                  {showFallSessions
                    ? "Show less"
                    : fall2026ArchiveSummary(archiveSessions.length, "sessions")}
                </Button>
              </div>
              {showFallSessions ? (
                <ol id="taito-fall-2026-sessions-list" className="divide-y border-t">
                  {archiveSessions.map((session) =>
                    renderRoadmapRow(session, isPastSession(session, now), archiveSessions),
                  )}
                </ol>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {adminPreview && previewFinancials && shouldShowSatPaymentReceipts(dashboard.credits) ? (
        <div data-testid="portal-payment-receipts">
          <FinancialCard
            previewData={previewFinancials}
            previewOffer={previewOffer}
            previewOffers={previewOffers}
            adminPreview
            collegeConsulting={collegeConsulting}
            offPlatformBilling={offPlatformBilling}
          />
        </div>
      ) : null}

      {priorityDashboard ? invoiceCard : null}
      {priorityDashboard ? billingSection : null}
    </div>
  );
}
