import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { endOfDay, format, parseISO, startOfDay } from "date-fns";
import {
  CalendarClock,
  CheckCircle2,
  Clock3,
  Link2,
  Loader2,
  RotateCcw,
  XCircle,
} from "lucide-react";
import {
  getGetBookingAvailabilityQueryKey,
  getGetDashboardQueryKey,
  getGetFinancialsQueryKey,
  getListBookingSessionsQueryKey,
  useCancelBookingSession,
  useCreateBookingSession,
  useGetBookingAvailability,
  useListBookingSessions,
  useGetCurrentUser,
  useListBookingTutors,
  useRescheduleBookingSession,
  type AdminClientPreviewBooking,
  type BookingTutor,
} from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  CONSULTING_TUTOR_PHOTO_CLASS,
  portalBookingTutorPhoto,
  portalTutorFirstName,
} from "@/lib/consulting-tutor-display";
import { Badge } from "@/components/ui/badge";
import { Calendar as AvailabilityCalendar } from "@/components/ui/calendar";
import { SessionJoinActions } from "@/components/session-join-actions";
import { NEEL_DHARNI_USER_ID } from "@/lib/portal-sat";

/** Neel's sessions with Nika. Same room as NEEL_NIKA_MEET_URL on the API. */
const NEEL_NIKA_MEET_URL = "https://meet.google.com/rih-iayt-okb";

/**
 * Michelle Makarem's dedicated room, reused for sessions with Sophia Lamas.
 * Same as SOPHIA_LAMAS_MEET_URL on the API. Never Sleiman's room or the
 * shared Fall room.
 */
const SOPHIA_LAMAS_MEET_URL = "https://meet.google.com/ase-tqtz-ywj";

function isNikaTutorName(name: string | null | undefined): boolean {
  return name?.trim() === "Nika Raiffe";
}

function isSophiaLamasTutorName(name: string | null | undefined): boolean {
  return name?.trim() === "Sophia Lamas";
}

function neelNikaMeetForViewer(
  userId: string | null | undefined,
  tutorName: string | null | undefined,
): string | null {
  if (userId !== NEEL_DHARNI_USER_ID || !isNikaTutorName(tutorName)) return null;
  return NEEL_NIKA_MEET_URL;
}

function sophiaLamasMeetForTutor(tutorName: string | null | undefined): string | null {
  if (!isSophiaLamasTutorName(tutorName)) return null;
  return SOPHIA_LAMAS_MEET_URL;
}
import { isLiveListedSession } from "@/lib/quiz-content";
import { SessionListDisclosure } from "@/components/session-list-disclosure";
import {
  bookingAvailabilityRange,
  bookingSlotDayKey,
  canCancelOrRescheduleSession,
  clientTimezoneCaption,
  collapsedListedSessions,
  formatBookingSlotTime,
  formatSessionDateTime,
  resolveClientDisplayTimezone,
  sessionScheduleChangeMessage,
  uniqueListedSessions,
  withDisplayTimezone,
  type ListedSession,
} from "@/lib/session-display";
import { PORTAL_BEGIN_RESCHEDULE_EVENT, scrollToPortalBooking } from "@/lib/portal-sat";
import { bookingCreditWallState, prepaidHoursBadgeLabel, asCreditHours } from "@/lib/portal-sat-payment";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

type CreditResponse = { remainingHours: number; purchasedHours?: number; usedHours?: number };

function apiPath(path: string): string {
  return `${basePath}${path}`;
}

function errorMessage(error: unknown): string {
  const data = (error as { data?: { error?: string } } | null)?.data;
  return data?.error ?? "The booking could not be completed. Please try again.";
}

function dateFromDayKey(dayKey: string): Date {
  return parseISO(`${dayKey}T12:00:00`);
}

function BookingTutorOption({
  tutor,
  selected,
  onChoose,
}: {
  tutor: {
    id: string;
    name: string;
    title: string;
    photoUrl?: string | null;
    biography?: string | null;
    tagline?: string | null;
    subjects: string[];
    providerStatus?: string | null;
    hourlyRateCents?: number | null;
    bookable?: boolean | null;
    comingSoon?: boolean | null;
    serviceName?: string | null;
  };
  selected: boolean;
  onChoose: (tutorId: string) => void;
}) {
  const [bioOpen, setBioOpen] = useState(false);
  const tagline = tutor.tagline?.trim() ?? "";
  const biography = tutor.biography?.trim() ?? "";
  const displayName = portalTutorFirstName(tutor.name);
  const photoUrl = portalBookingTutorPhoto(tutor.name, tutor.photoUrl);
  return (
    <div
      className={`rounded-2xl border transition-colors ${
        selected
          ? "border-primary bg-primary/5 ring-2 ring-primary/20"
          : "hover:border-primary/40 hover:bg-muted/40"
      }`}
    >
      <button
        type="button"
        onClick={() => onChoose(tutor.id)}
        className="w-full p-4 text-left"
      >
        <div className="flex items-start gap-4">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt=""
              width={112}
              height={112}
              className={CONSULTING_TUTOR_PHOTO_CLASS}
            />
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-muted text-sm font-semibold text-muted-foreground">
              {displayName.slice(0, 1)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold">{displayName}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{tutor.title}</p>
              </div>
              <span
                className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                  tutor.providerStatus === "connected" ? "bg-emerald-500" : "bg-amber-500"
                }`}
                title={
                  tutor.providerStatus === "connected" || tutor.bookable
                    ? "Calendar connected"
                    : "Availability coming soon"
                }
              />
            </div>
            {tagline ? <p className="mt-2 text-sm leading-snug">{tagline}</p> : null}
            {tutor.subjects.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tutor.subjects.map((subject) => (
                  <Badge key={subject} variant="outline" className="rounded-full text-xs">
                    {subject}
                  </Badge>
                ))}
              </div>
            )}
            <p className="mt-2 text-xs text-muted-foreground" data-testid={`booking-tutor-status-${tutor.id}`}>
              {clientTutorBookingStatus(tutor)}
            </p>
          </div>
        </div>
      </button>
      {biography ? (
        <div className="px-4 pb-4">
          <button
            type="button"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
            aria-expanded={bioOpen}
            data-testid={`booking-tutor-bio-${tutor.id}`}
            onClick={() => setBioOpen((open) => !open)}
          >
            {bioOpen ? "Hide bio" : "Read bio"}
          </button>
          {bioOpen ? (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{biography}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function asListedBookingSession(session: ListedSession, collegeConsulting = false) {
  const bookingStatus =
    session.bookingStatus === "rescheduled"
      ? "rescheduled"
      : session.bookingStatus === "cancelled"
        ? "cancelled"
        : "confirmed";
  return {
    id: session.id,
    courseId: session.courseId ?? "",
    tutorProfileId: session.tutorProfileId ?? session.tutor?.id ?? null,
    tutorName: session.tutorName ?? session.tutor?.name ?? null,
    dateTime:
      typeof session.dateTime === "string"
        ? session.dateTime
        : new Date(session.dateTime).toISOString(),
    timezone: session.timezone,
    subject: session.subject ?? (collegeConsulting ? "College Consulting" : "SAT"),
    title: session.title ?? (collegeConsulting ? "College Consulting session" : "SAT session"),
    durationMinutes: session.durationMinutes ?? 60,
    bookingStatus,
    meetingUrl: session.meetingUrl ?? null,
    calendarEventUrl: session.calendarEventUrl ?? null,
  };
}

export function clientTutorBookingStatus(tutor: {
  comingSoon?: boolean | null;
  bookable?: boolean | null;
  providerStatus?: string | null;
}): string {
  if (tutor.comingSoon) return "Coming soon";
  if (tutor.bookable) return "Available to book";
  if (tutor.providerStatus === "connected") return "No open times yet";
  return "Availability coming soon";
}

export function clientAvailabilityPanelStatus(input: {
  tutor?: {
    bookable?: boolean | null;
    providerStatus?: string | null;
    calendarStatus?: string | null;
  } | null;
  availabilityProviderStatus?: string | null;
  slotCount: number;
}): string | null {
  const tutorConnected =
    input.tutor?.providerStatus === "connected" ||
    input.tutor?.calendarStatus === "connected" ||
    input.tutor?.bookable === true;
  if (tutorConnected) {
    return input.slotCount > 0 ? null : "No open times yet";
  }
  if (input.availabilityProviderStatus === "connected" && input.slotCount > 0) return null;
  return "Availability coming soon";
}

export function uniquePortalBookingTutors<T extends {
  id: string;
  name: string;
  providerStatus?: string | null;
  calendarStatus?: string | null;
}>(tutors: T[]): T[] {
  const winners = new Map<string, T>();
  for (const tutor of tutors) {
    const key = tutor.name.trim().toLowerCase();
    const current = winners.get(key);
    if (!current) {
      winners.set(key, tutor);
      continue;
    }
    const currentConnected =
      current.providerStatus === "connected" || current.calendarStatus === "connected";
    const candidateConnected =
      tutor.providerStatus === "connected" || tutor.calendarStatus === "connected";
    if (candidateConnected && !currentConnected) winners.set(key, tutor);
  }
  const winnerIds = new Set([...winners.values()].map((tutor) => tutor.id));
  return tutors.filter((tutor) => winnerIds.has(tutor.id));
}

export function resolveBookableTutorId(
  session: { tutorProfileId?: string | null; tutorName?: string | null },
  tutors: { id: string; name: string }[],
): string | null {
  if (
    session.tutorProfileId &&
    (tutors.length === 0 || tutors.some((tutor) => tutor.id === session.tutorProfileId))
  ) {
    return session.tutorProfileId;
  }
  const needle = session.tutorName?.trim().toLowerCase();
  if (needle) {
    const exact = tutors.find((tutor) => tutor.name.trim().toLowerCase() === needle);
    if (exact) return exact.id;
    const first = needle.split(/\s+/)[0] ?? "";
    if (first.length > 1) {
      const byFirst = tutors.filter(
        (tutor) => (tutor.name.trim().toLowerCase().split(/\s+/)[0] ?? "") === first,
      );
      if (byFirst.length === 1) return byFirst[0]!.id;
    }
  }
  return tutors.length === 1 ? tutors[0]!.id : null;
}

export function BookingCard({
  initialRemainingHours,
  initialPurchasedHours,
  fallbackSessions,
  collegeConsulting: collegeConsultingAccount = false,
  consultingCatalog = false,
  hideTitle = false,
  hideBookedSessions = false,
  variant = "full",
}: {
  initialRemainingHours?: number | null;
  initialPurchasedHours?: number | null;
  fallbackSessions?: ListedSession[] | null;
  collegeConsulting?: boolean;
  /** Load the College Consulting tutor list. Used by Sama's consulting trial page. */
  consultingCatalog?: boolean;
  hideTitle?: boolean;
  hideBookedSessions?: boolean;
  variant?: "full" | "sessions";
} = {}) {
  const queryClient = useQueryClient();
  const { data: currentUser } = useGetCurrentUser();
  const displayTimezone = resolveClientDisplayTimezone(currentUser?.timezone);
  const [selectedTutorId, setSelectedTutorId] = useState("");
  const [selectedDuration, setSelectedDuration] = useState<60 | 90 | 120 | null>(null);
  const [selectedSlot, setSelectedSlot] = useState("");
  const [selectedDateKey, setSelectedDateKey] = useState("");
  const [reschedulingSessionId, setReschedulingSessionId] = useState<string | null>(null);
  const [remainingHours, setRemainingHours] = useState<number | null>(() =>
    asCreditHours(initialRemainingHours),
  );
  const [purchasedHours, setPurchasedHours] = useState(
    () => asCreditHours(initialPurchasedHours) ?? 0,
  );
  const creditsLoadedRef = useRef(false);
  const [creditError, setCreditError] = useState("");
  const [message, setMessage] = useState("");
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [showAllBooked, setShowAllBooked] = useState(false);

  const tutorsQuery = useListBookingTutors();
  const sessionsQuery = useListBookingSessions();
  const [consultingTutors, setConsultingTutors] = useState<BookingTutor[] | null>(null);
  const [consultingTutorsFailed, setConsultingTutorsFailed] = useState(false);
  useEffect(() => {
    if (!consultingCatalog) {
      setConsultingTutors(null);
      setConsultingTutorsFailed(false);
      return;
    }
    let cancelled = false;
    setConsultingTutors(null);
    setConsultingTutorsFailed(false);
    fetch(apiPath("/api/booking/tutors?service=college-consulting"))
      .then(async (response) => {
        if (!response.ok) throw new Error("tutors");
        return response.json() as Promise<unknown>;
      })
      .then((rows) => {
        if (cancelled) return;
        if (!Array.isArray(rows)) throw new Error("tutors");
        setConsultingTutors(rows as BookingTutor[]);
      })
      .catch(() => {
        if (!cancelled) setConsultingTutorsFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [consultingCatalog]);
  const tutors = uniquePortalBookingTutors(
    consultingCatalog ? (consultingTutors ?? []) : (tutorsQuery.data ?? []),
  );
  const tutorsLoading = consultingCatalog
    ? consultingTutors === null && !consultingTutorsFailed
    : tutorsQuery.isLoading;
  const queriedSessions = uniqueListedSessions(
    (sessionsQuery.data ?? []).filter(isLiveListedSession),
  );
  const fallbackListed = uniqueListedSessions(
    (fallbackSessions ?? [])
      .filter(isLiveListedSession)
      .map((session) => asListedBookingSession(session, collegeConsultingAccount)),
  );
  const sessions = uniqueListedSessions([
    ...queriedSessions,
    ...fallbackListed.filter(
      (session) => !queriedSessions.some((candidate) => candidate.id === session.id),
    ),
  ]);
  const bookedSessionList = collapsedListedSessions(sessions, showAllBooked);
  const activeSession = sessions.find((session) => session.id === reschedulingSessionId);
  const selectedTutor =
    tutors.find((tutor) => tutor.id === selectedTutorId) ??
    (activeSession?.tutorProfileId === selectedTutorId
      ? {
          id: selectedTutorId,
          name: activeSession.tutorName ?? "Your tutor",
          title: "Existing session tutor",
          photoUrl: null,
          biography: null,
          subjects: [] as string[],
          calendarStatus: "connected",
          providerStatus: "connected" as const,
          prepaidHours: undefined,
          hourlyRateCents: null,
          bookable: true,
          comingSoon: false,
          serviceName: null,
          tagline: null,
        }
      : undefined);
  const durationMinutes = reschedulingSessionId
    ? Number(activeSession?.durationMinutes) || 60
    : selectedDuration ?? 60;
  const durationChosen = Boolean(reschedulingSessionId) || selectedDuration !== null;
  const range = useMemo(
    () =>
      bookingAvailabilityRange({
        rescheduleDateTime: activeSession?.dateTime ?? null,
      }),
    [activeSession?.dateTime],
  );
  const availabilityQuery = useGetBookingAvailability(
    {
      tutorProfileId: selectedTutorId,
      from: range.from,
      to: range.to,
      durationMinutes,
      sessionId: activeSession?.id,
    },
    {
      query: {
        enabled:
          Boolean(selectedTutorId) &&
          selectedTutor?.comingSoon !== true &&
          durationChosen,
        staleTime: 30_000,
        queryKey: getGetBookingAvailabilityQueryKey({
          tutorProfileId: selectedTutorId,
          from: range.from,
          to: range.to,
          durationMinutes,
          sessionId: activeSession?.id,
        }),
      },
    },
  );
  const createBooking = useCreateBookingSession();
  const cancelBooking = useCancelBookingSession();
  const rescheduleBooking = useRescheduleBookingSession();

  const refreshCredits = () => {
    const creditsPath = consultingCatalog
      ? "/api/credits?service=college-consulting"
      : "/api/credits";
    fetch(apiPath(creditsPath))
      .then((response) => {
        if (!response.ok) throw new Error("Credits unavailable");
        return response.json() as Promise<CreditResponse>;
      })
      .then((data) => {
        const remaining = asCreditHours(data.remainingHours);
        if (remaining === null) throw new Error("Credits unavailable");
        creditsLoadedRef.current = true;
        setRemainingHours(remaining);
        const purchased = asCreditHours(data.purchasedHours);
        if (purchased !== null) setPurchasedHours(purchased);
        setCreditError("");
      })
      .catch(() => setCreditError("Credit balance is temporarily unavailable."));
  };

  useEffect(() => {
    refreshCredits();
  }, [consultingCatalog]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paymentId = params.get("bookPayment");
    if (params.get("payment") === "canceled" && paymentId) {
      fetch(apiPath("/api/booking/slot-holds/release"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paymentId }),
      }).finally(() => {
        params.delete("bookPayment");
        params.delete("payment");
        const query = params.toString();
        window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
      });
      return;
    }
    if (params.get("payment") !== "success" || !paymentId) return;
    let cancelled = false;
    setCheckoutBusy(true);
    fetch(apiPath("/api/booking/sessions/from-payment"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ paymentId }),
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { error?: string; title?: string };
        if (cancelled) return;
        if (response.ok) {
          invalidateBookingData();
          refreshCredits();
          setMessage(
            body.title
              ? `Confirmed: ${body.title}.`
              : "Your session is reserved.",
          );
        } else {
          setMessage(body.error ?? "Checkout finished, but that time could not be reserved.");
        }
        params.delete("bookPayment");
        params.delete("payment");
        const query = params.toString();
        window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
      })
      .catch(() => {
        if (!cancelled) setMessage("Checkout finished, but that time could not be reserved.");
      })
      .finally(() => {
        if (!cancelled) setCheckoutBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (creditsLoadedRef.current) return;
    const remaining = asCreditHours(initialRemainingHours);
    const purchased = asCreditHours(initialPurchasedHours);
    if (remaining !== null) setRemainingHours(remaining);
    if (purchased !== null) setPurchasedHours(purchased);
  }, [initialRemainingHours, initialPurchasedHours]);

  const invalidateBookingData = () => {
    queryClient.invalidateQueries({ queryKey: getListBookingSessionsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetBookingAvailabilityQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetFinancialsQueryKey() });
    refreshCredits();
  };

  const chooseTutor = (tutorId: string) => {
    setSelectedTutorId(tutorId);
    setSelectedDuration(null);
    setSelectedSlot("");
    setSelectedDateKey("");
    setMessage("");
  };

  const beginReschedule = (sessionId: string, tutorId?: string | null) => {
    const session = sessions.find((item) => item.id === sessionId);
    const blocked = session ? sessionScheduleChangeMessage("reschedule", session) : null;
    if (blocked) {
      setMessage(blocked);
      return;
    }
    const resolvedTutorId = resolveBookableTutorId(
      {
        tutorProfileId: tutorId ?? session?.tutorProfileId,
        tutorName: session?.tutorName,
      },
      tutors,
    );
    if (!resolvedTutorId) {
      setMessage("This session has no bookable tutor calendar, so the time cannot be changed here.");
      return;
    }
    setReschedulingSessionId(sessionId);
    chooseTutor(resolvedTutorId);
    setMessage("Choose a new time. Your prepaid hour stays reserved while you reschedule.");
  };

  useEffect(() => {
    const handler = (event: Event) => {
      const sessionId = (event as CustomEvent<{ sessionId?: string }>).detail?.sessionId;
      if (!sessionId) return;
      beginReschedule(sessionId);
    };
    window.addEventListener(PORTAL_BEGIN_RESCHEDULE_EVENT, handler);
    return () => window.removeEventListener(PORTAL_BEGIN_RESCHEDULE_EVENT, handler);
  });

  const submitBooking = () => {
    if (!selectedSlot) return;
    setMessage("");
    if (reschedulingSessionId) {
      rescheduleBooking.mutate(
        { sessionId: reschedulingSessionId, data: { startTime: selectedSlot } },
        {
          onSuccess: () => {
            invalidateBookingData();
            setReschedulingSessionId(null);
            setSelectedSlot("");
            setMessage("Your session was rescheduled.");
          },
          onError: (error) => setMessage(errorMessage(error)),
        },
      );
      return;
    }
    if (!selectedDuration) return;
    createBooking.mutate(
      {
        data: {
          tutorProfileId: selectedTutorId,
          startTime: selectedSlot,
          durationMinutes: selectedDuration,
          ...(collegeConsultingAccount ? { subject: "College Consulting" } : {}),
        } as {
          tutorProfileId: string;
          startTime: string;
          durationMinutes: 60 | 90 | 120;
          subject?: string;
        },
      },
      {
        onSuccess: (session) => {
          invalidateBookingData();
          setSelectedSlot("");
          const joinAt =
            neelNikaMeetForViewer(currentUser?.id, selectedTutor?.name) ??
            sophiaLamasMeetForTutor(selectedTutor?.name) ??
            session.meetingUrl ??
            NEEL_NIKA_MEET_URL;
          setMessage(
            joinAt
              ? `Confirmed: ${session.title}. Join at ${joinAt}. Your tutor and an administrator have been notified.`
              : `Confirmed: ${session.title}. Your tutor and an administrator have been notified.`,
          );
        },
        onError: (error) => setMessage(errorMessage(error)),
      },
    );
  };

  const startDirectCheckout = () => {
    if (!selectedTutorId || !selectedSlot) return;
    setMessage("");
    setCheckoutBusy(true);
    fetch(apiPath("/api/payments/checkout"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tutorProfileId: selectedTutorId,
        durationMinutes,
        startTime: selectedSlot,
        ...(collegeConsultingAccount ? { subject: "College Consulting" } : {}),
      }),
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!response.ok || !body.url) {
          setCheckoutBusy(false);
          setMessage(body.error ?? "Checkout could not be started.");
          return;
        }
        window.location.assign(body.url);
      })
      .catch(() => {
        setCheckoutBusy(false);
        setMessage("Checkout could not be started.");
      });
  };

  const cancel = (sessionId: string) => {
    const session = sessions.find((item) => item.id === sessionId);
    const blocked = session ? sessionScheduleChangeMessage("cancel", session) : null;
    if (blocked) {
      setMessage(blocked);
      return;
    }
    cancelBooking.mutate(
      { sessionId, data: { reason: "Cancelled by student" } },
      {
        onSuccess: (session) => {
          invalidateBookingData();
          setMessage(
            session.creditRestored
              ? "Session cancelled. Your prepaid credit was restored because you cancelled at least 24 hours in advance."
              : "Session cancelled. Because this was within 24 hours of the meeting, the prepaid credit was not restored.",
          );
        },
        onError: (error) => setMessage(errorMessage(error)),
      },
    );
  };

  const collegeConsulting =
    collegeConsultingAccount || tutors.some((tutor) => tutor.serviceName === "College Consulting");
  const scopedHours = selectedTutor?.prepaidHours;
  const tutorScopedCredits = typeof scopedHours === "number";
  const selectedTutorHours = tutorScopedCredits ? scopedHours : remainingHours;
  const busy = createBooking.isPending || cancelBooking.isPending || rescheduleBooking.isPending || checkoutBusy;
  const upcomingReserved = bookedSessionList.upcoming.filter(
    (session) =>
      canCancelOrRescheduleSession(session) &&
      (!tutorScopedCredits || session.tutorProfileId === selectedTutor?.id),
  );
  const creditWall = bookingCreditWallState({
    remainingHours: selectedTutorHours,
    purchasedHours,
    hasLiveBookedSession: upcomingReserved.length > 0,
    rescheduling: Boolean(reschedulingSessionId),
  });
  const requiredHours = durationMinutes / 60;
  const hasHoursForLength =
    Boolean(reschedulingSessionId) ||
    selectedTutorHours === null ||
    selectedTutorHours + 0.001 >= requiredHours;
  const canConfirmSelectedSlot = hasHoursForLength;
  const availableSlots = availabilityQuery.data?.slots ?? [];
  const availableDateKeys = useMemo(
    () => new Set(availableSlots.map((slot) => bookingSlotDayKey(slot, displayTimezone))),
    [availableSlots, displayTimezone],
  );
  const selectedDateSlots = availableSlots.filter(
    (slot) => bookingSlotDayKey(slot, displayTimezone) === selectedDateKey,
  );
  const selectedDate = selectedDateKey ? dateFromDayKey(selectedDateKey) : undefined;
  const rangeStart = startOfDay(dateFromDayKey(bookingSlotDayKey(range.from, displayTimezone)));
  const rangeEnd = endOfDay(dateFromDayKey(bookingSlotDayKey(range.to, displayTimezone)));

  useEffect(() => {
    if (!selectedDateKey || !availableDateKeys.has(selectedDateKey)) {
      const firstAvailableSlot = availableSlots[0];
      setSelectedDateKey(
        firstAvailableSlot ? bookingSlotDayKey(firstAvailableSlot, displayTimezone) : "",
      );
    }
  }, [availableDateKeys, availableSlots, selectedDateKey, displayTimezone]);

  const bookedSessionsBlock = (
        <div className={variant === "sessions" ? "space-y-3" : "border-t pt-5"}>
          {variant === "sessions" ? null : <h3 className="font-semibold">Your booked sessions</h3>}
          {sessionsQuery.isLoading ? (
            <p className="mt-3 text-sm text-muted-foreground">Loading sessions…</p>
          ) : sessions.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground" data-testid="booking-empty-sessions">
              {remainingHours !== null && remainingHours > 0
                ? "No session is on the calendar yet. Use your remaining credit to book above. You can change the date and time here after a session is reserved."
                : "No prepaid sessions reserved yet."}
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {bookedSessionList.visible
                .map((session) => (
                  <div key={session.id} className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between" data-testid={`portal-sat-upcoming-${session.id}`}>
                    <div>
                      <p className="font-medium">{session.title}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {formatSessionDateTime(withDisplayTimezone(session, displayTimezone))}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {session.bookingStatus === "rescheduled" ? "Rescheduled" : "Confirmed"}
                        {session.tutorName ? ` · ${session.tutorName}` : ""}
                      </p>
                      {neelNikaMeetForViewer(currentUser?.id, session.tutorName) ||
                      sophiaLamasMeetForTutor(session.tutorName) ? (
                        <p
                          className="mt-1 break-all text-xs text-muted-foreground"
                          data-testid={`session-meet-url-${session.id}`}
                        >
                          {neelNikaMeetForViewer(currentUser?.id, session.tutorName) ??
                            SOPHIA_LAMAS_MEET_URL}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                       <SessionJoinActions
                         meetingUrl={
                           neelNikaMeetForViewer(currentUser?.id, session.tutorName) ??
                           sophiaLamasMeetForTutor(session.tutorName) ??
                           session.meetingUrl
                         }
                         calendarEventUrl={session.calendarEventUrl}
                         meetingLabel="Meet"
                         calendarLabel="Calendar"
                       />
                      {canCancelOrRescheduleSession(session) ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            className="rounded-full"
                            onClick={() => {
                              if (variant === "sessions") {
                                window.dispatchEvent(
                                  new CustomEvent(PORTAL_BEGIN_RESCHEDULE_EVENT, {
                                    detail: { sessionId: session.id },
                                  }),
                                );
                                scrollToPortalBooking();
                                return;
                              }
                              beginReschedule(session.id, session.tutorProfileId);
                            }}
                            disabled={busy}
                            data-testid={
                              variant === "sessions"
                                ? `button-portal-sat-change-time-${session.id}`
                                : `button-change-session-time-${session.id}`
                            }
                          >
                            <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Change time
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="rounded-full text-destructive hover:text-destructive"
                            onClick={() => cancel(session.id)}
                            disabled={busy}
                          >
                            <XCircle className="mr-1.5 h-3.5 w-3.5" /> Cancel
                          </Button>
                        </>
                      ) : (
                        <p className="self-center text-xs text-muted-foreground">
                          Past sessions cannot be cancelled or rescheduled.
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              <SessionListDisclosure
                canToggle={bookedSessionList.canToggle}
                expanded={showAllBooked}
                onToggle={() => setShowAllBooked((value) => !value)}
              />
            </div>
          )}
          {sessionsQuery.data?.some((session) => !isLiveListedSession(session)) && (
            <p className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Cancellations at least 24 hours ahead restore the prepaid credit.
            </p>
          )}
        </div>
  );

  if (variant === "sessions") {
    return bookedSessionsBlock;
  }

  return (
    <Card id="booking-schedule" className="border-primary/15 shadow-lg shadow-primary/5 scroll-mt-24">
      {hideTitle ? null : (
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
              <CardTitle className="flex items-center gap-2 text-xl">
                <CalendarClock className="h-5 w-5 text-primary" />
                {collegeConsulting ? "Book a College Consulting session" : "Book a prepaid SAT session"}
              </CardTitle>
          </div>
          <Badge variant="secondary" className="w-fit rounded-full px-3 py-1">
            {prepaidHoursBadgeLabel(selectedTutorHours, purchasedHours, upcomingReserved.length > 0)}
          </Badge>
        </div>
      </CardHeader>
      )}
      <CardContent className="space-y-6">
        {creditError && <p className="text-sm text-muted-foreground">{creditError}</p>}
        {tutorsLoading ? (
          <p className="text-sm text-muted-foreground">Loading eligible tutors…</p>
        ) : tutors.length === 0 ? (
          <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
            No booking calendars are available right now. Please check again soon.
          </div>
        ) : (
          <>
            <div className="grid gap-3">
              {tutors.map((tutor) => (
                <BookingTutorOption
                  key={tutor.id}
                  tutor={tutor}
                  selected={selectedTutorId === tutor.id}
                  onChoose={chooseTutor}
                />
              ))}
            </div>

            {selectedTutor?.comingSoon ? (
              <div
                className="rounded-2xl border border-dashed bg-muted/40 p-4"
                data-testid="booking-tutor-coming-soon"
              >
                <p className="font-semibold">Coming soon</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {portalTutorFirstName(selectedTutor.name)} is on your roster.
                </p>
              </div>
            ) : null}

            {selectedTutor && !selectedTutor.comingSoon && !reschedulingSessionId && (
              <div className="space-y-2">
                <p className="text-sm font-medium">How long would you like to book?</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Session length">
                {(
                  [
                    { minutes: 60 as const, label: "1 hour" },
                    { minutes: 90 as const, label: "1.5 hours" },
                    { minutes: 120 as const, label: "2 hours" },
                  ]
                ).map((length) => (
                  <button
                    key={length.minutes}
                    type="button"
                    aria-pressed={selectedDuration === length.minutes}
                    onClick={() => {
                      setSelectedDuration(length.minutes);
                      setSelectedSlot("");
                    }}
                    className={`rounded-full border px-4 py-2 text-sm font-medium transition-colors ${
                      selectedDuration === length.minutes
                        ? "border-primary bg-primary text-primary-foreground"
                        : "hover:border-primary/40 hover:bg-muted/40"
                    }`}
                  >
                    {length.label}
                  </button>
                ))}
              </div>
              </div>
            )}

            {selectedTutor && !selectedTutor.comingSoon && durationChosen && (
              <div className="rounded-2xl bg-muted/40 p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold">
                     {reschedulingSessionId ? `Choose a new time with ${portalTutorFirstName(selectedTutor.name)}` : `Available times with ${portalTutorFirstName(selectedTutor.name)}`}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Showing times through {format(rangeEnd, "MMM d")} in {clientTimezoneCaption(displayTimezone)}.
                    </p>
                  </div>
                  {(() => {
                    const panelStatus = clientAvailabilityPanelStatus({
                      tutor: selectedTutor,
                      availabilityProviderStatus: availabilityQuery.data?.providerStatus,
                      slotCount: availableSlots.length,
                    });
                    if (!panelStatus || availabilityQuery.isLoading) return null;
                    return (
                      <span
                        className="text-xs font-medium text-muted-foreground"
                        data-testid="booking-availability-status"
                      >
                        {panelStatus}
                      </span>
                    );
                  })()}
                </div>
                {availabilityQuery.isLoading ? (
                  <p className="mt-4 text-sm text-muted-foreground">Checking live availability…</p>
                ) : availableSlots.length === 0 ? (
                   <p className="mt-4 text-sm text-muted-foreground" data-testid="booking-availability-empty">
                     {clientAvailabilityPanelStatus({
                       tutor: selectedTutor,
                       availabilityProviderStatus: availabilityQuery.data?.providerStatus,
                       slotCount: 0,
                     }) ?? `${portalTutorFirstName(selectedTutor.name)} has no open times in this window. Please check again soon.`}
                   </p>
                ) : (
                  <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(18rem,0.9fr)_minmax(16rem,1fr)]">
                    <div
                      className="min-w-0 overflow-visible rounded-xl border bg-background p-3"
                      data-testid="booking-calendar"
                    >
                      <AvailabilityCalendar
                        mode="single"
                        selected={selectedDate}
                        onSelect={(date) => {
                          setSelectedDateKey(date ? format(date, "yyyy-MM-dd") : "");
                          setSelectedSlot("");
                        }}
                        defaultMonth={rangeStart}
                        fromDate={rangeStart}
                        toDate={rangeEnd}
                        disabled={(date) =>
                          date < rangeStart ||
                          date > rangeEnd ||
                          !availableDateKeys.has(format(date, "yyyy-MM-dd"))
                        }
                        className="mx-auto h-auto w-full min-w-0 overflow-visible"
                      />
                      <p
                        className="relative z-0 mt-3 px-1 pb-1 text-center text-xs leading-5 text-muted-foreground"
                        data-testid="booking-calendar-hint"
                      >
                        Dates with open times are available to select.
                      </p>
                    </div>
                    <div className="rounded-xl border bg-background p-4">
                      <div className="flex items-center gap-2">
                        <Clock3 className="h-4 w-4 text-primary" />
                        <p className="font-semibold">
                          {selectedDate ? format(selectedDate, "EEEE, MMM d") : "Choose a date"}
                        </p>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Available times are shown in your local timezone ({clientTimezoneCaption(displayTimezone)}).
                      </p>
                      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                        {selectedDateSlots.map((slot) => (
                          <button
                            key={slot}
                            type="button"
                            onClick={() => setSelectedSlot(slot)}
                            className={`rounded-xl border px-3 py-3 text-left text-sm transition-colors ${
                              selectedSlot === slot
                                ? "border-primary bg-primary text-primary-foreground"
                                : "bg-background hover:border-primary/50"
                            }`}
                          >
                            <span className="font-medium">{formatBookingSlotTime(slot, displayTimezone)}</span>
                            <span className="mt-1 block text-xs opacity-70">{durationMinutes}-minute session</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {creditWall === "available" && (
                  <div
                    className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"
                    data-testid="booking-credit-available"
                  >
                    <p>
                      You have {selectedTutorHours} prepaid hour{selectedTutorHours === 1 ? "" : "s"} ready to book.
                      Pick a time above. After you reserve, you can change the date and time here until the session starts.
                    </p>
                  </div>
                )}
                {creditWall === "unpaid" && !selectedSlot && (
                  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                    <p>
                      {typeof selectedTutor?.prepaidHours === "number"
                        ? `You need prepaid hours with ${portalTutorFirstName(selectedTutor?.name ?? "this tutor")} before reserving. Choose an open time to pay for that session.`
                        : "You need prepaid hours before reserving. Choose an open time to pay for that tutor and length."}
                    </p>
                  </div>
                )}
                {creditWall === "reserved" && (
                  <div
                    className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950"
                    data-testid="booking-credit-reserved"
                  >
                    <p>
                      Your prepaid hour is already reserved on the booked session below. Change the date or time there if the session has not started. Buy more hours only if you want an additional session.
                    </p>
                    {upcomingReserved[0] ? (
                      <Button
                        type="button"
                        className="mt-3 rounded-full"
                        size="sm"
                        data-testid="button-change-reserved-session-time"
                        onClick={() =>
                          beginReschedule(
                            upcomingReserved[0]!.id,
                            upcomingReserved[0]!.tutorProfileId,
                          )
                        }
                        disabled={busy}
                      >
                        <RotateCcw className="mr-1.5 h-3.5 w-3.5" /> Change time
                      </Button>
                    ) : null}
                  </div>
                )}
                {creditWall === "spent" && !selectedSlot && (
                  <div
                    className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
                    data-testid="booking-credit-spent"
                  >
                    <p>
                      You do not have a remaining prepaid hour, and there is no upcoming session to reschedule.
                      Choose an open time to pay for that session.
                    </p>
                  </div>
                )}
                {selectedSlot && canConfirmSelectedSlot && (
                  <Button className="mt-4 rounded-full" onClick={submitBooking} disabled={busy}>
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {reschedulingSessionId ? "Confirm new time" : "Reserve this session"}
                  </Button>
                )}
                {selectedSlot && !canConfirmSelectedSlot && (
                  <div
                    className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"
                    data-testid="booking-direct-checkout"
                  >
                    <p>
                      Checkout is only for this {requiredHours}-hour session with{" "}
                      {portalTutorFirstName(selectedTutor?.name ?? "this tutor")}. You will not go back to the full price list.
                    </p>
                    <Button
                      type="button"
                      className="mt-3 rounded-full"
                      size="sm"
                      data-testid="button-booking-direct-checkout"
                      onClick={startDirectCheckout}
                      disabled={busy}
                    >
                      {checkoutBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Continue to checkout
                    </Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {message && <p className="rounded-xl bg-primary/5 p-3 text-sm text-foreground" role="status">{message}</p>}

        {hideBookedSessions ? null : bookedSessionsBlock}
      </CardContent>
    </Card>
  );
}

export function ClientPreviewBookingCard({
  previewBooking,
  remainingHours,
  hasVerifiedPayment,
  offPlatformBilling = false,
  hasAssignedProgramSessions = false,
  clientTimezone,
}: {
  previewBooking: AdminClientPreviewBooking;
  remainingHours: number;
  hasVerifiedPayment: boolean;
  offPlatformBilling?: boolean;
  hasAssignedProgramSessions?: boolean;
  clientTimezone?: string | null;
}) {
  const [selectedDateKey, setSelectedDateKey] = useState("");
  const [showAllBooked, setShowAllBooked] = useState(false);
  const availability = previewBooking.availability;
  const availableSlots = availability?.slots ?? [];
  const displayTimezone = resolveClientDisplayTimezone(clientTimezone);
  const availableDateKeys = useMemo(
    () => new Set(availableSlots.map((slot) => bookingSlotDayKey(slot, displayTimezone))),
    [availableSlots, displayTimezone],
  );
  const selectedDateSlots = availableSlots.filter(
    (slot) => bookingSlotDayKey(slot, displayTimezone) === selectedDateKey,
  );
  const selectedDate = selectedDateKey ? dateFromDayKey(selectedDateKey) : undefined;
  const rangeStart = startOfDay(new Date());
  const rangeEnd = endOfDay(new Date(Date.now() + 14 * 24 * 60 * 60 * 1000));

  useEffect(() => {
    if (!selectedDateKey || !availableDateKeys.has(selectedDateKey)) {
      const firstAvailableSlot = availableSlots[0];
      setSelectedDateKey(
        firstAvailableSlot ? bookingSlotDayKey(firstAvailableSlot, displayTimezone) : "",
      );
    }
  }, [availableDateKeys, availableSlots, selectedDateKey, displayTimezone]);

  const previewSessions = uniqueListedSessions(
    previewBooking.sessions.filter(isLiveListedSession),
  ).sort((left, right) => new Date(left.dateTime).getTime() - new Date(right.dateTime).getTime());
  const bookedSessionList = collapsedListedSessions(previewSessions, showAllBooked, new Date(), 1);
  const hasBookedSession = previewSessions.length > 0;
  const hidePurchaseAndCalendarWarnings =
    offPlatformBilling || hasBookedSession || hasAssignedProgramSessions;
  const bookingState = hidePurchaseAndCalendarWarnings
    ? null
    : remainingHours > 0
      ? "ready"
      : hasVerifiedPayment
        ? "no_credit"
        : null;

  return (
    <Card className="border-primary/15 shadow-lg shadow-primary/5">
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-xl">
              <CalendarClock className="h-5 w-5 text-primary" />
              Prepaid booking experience
            </CardTitle>
            <CardDescription className="mt-2">
              A client-safe view of the 60-minute booking journey. No changes can be made from this preview.
            </CardDescription>
          </div>
          <Badge variant="secondary" className="w-fit rounded-full px-3 py-1">
            {remainingHours} prepaid hour{remainingHours === 1 ? "" : "s"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {bookingState ? (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">
            {bookingState === "no_credit"
              ? "No prepaid hour is currently available"
              : "Payment verified — ready to book"}
          </p>
          <p className="mt-1 text-amber-800">
            {bookingState === "no_credit"
              ? "The current payment and credit records do not leave an hour available for a new booking."
              : "The student can choose one available 60-minute time in the client portal."}
          </p>
        </div>
        ) : null}

        {hidePurchaseAndCalendarWarnings ? (
          <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            Meetings for this program are already scheduled. Join Google Meet from the curriculum dates below.
          </p>
        ) : previewBooking.calendarStatus === "unavailable" ? (
          <div className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
            <p>No booking calendar is available right now.</p>
            <Button disabled variant="outline" className="mt-4 rounded-full">
              Booking disabled in preview
            </Button>
          </div>
        ) : previewBooking.calendarStatus === "disconnected" ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <div className="flex items-start gap-2">
              <Link2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {availability?.tutor.name
                  ? `${availability.tutor.name}’s Google Calendar is disconnected, so no times can be displayed.`
                  : "This tutor’s Google Calendar is disconnected, so no times can be displayed."}
              </span>
            </div>
            <Button disabled variant="outline" className="mt-4 rounded-full">
              Booking disabled in preview
            </Button>
          </div>
        ) : availableSlots.length === 0 ? (
          <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            {availability?.tutor.name ?? "This tutor"} has no open 60-minute times in the next 14 days.
          </p>
        ) : (
          <div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">Available times with {availability?.tutor.name}</p>
                <p className="text-sm text-muted-foreground">
                  Showing the next 14 days in {clientTimezoneCaption(displayTimezone)}.
                </p>
              </div>
              <Badge variant="outline">Calendar connected</Badge>
            </div>
            <div className="mt-4 grid items-start gap-5 lg:grid-cols-[minmax(18rem,0.9fr)_minmax(16rem,1fr)]">
              <div
                className="min-w-0 overflow-visible rounded-xl border bg-background p-3"
                data-testid="booking-calendar"
              >
                <AvailabilityCalendar
                  mode="single"
                  selected={selectedDate}
                  onSelect={(date) => setSelectedDateKey(date ? format(date, "yyyy-MM-dd") : "")}
                  defaultMonth={rangeStart}
                  fromDate={rangeStart}
                  toDate={rangeEnd}
                  disabled={(date) =>
                    date < rangeStart ||
                    date > rangeEnd ||
                    !availableDateKeys.has(format(date, "yyyy-MM-dd"))
                  }
                  className="mx-auto h-auto w-full min-w-0 overflow-visible"
                />
                <p
                  className="relative z-0 mt-3 px-1 pb-1 text-center text-xs leading-5 text-muted-foreground"
                  data-testid="booking-calendar-hint"
                >
                  Dates with open times are available to select.
                </p>
              </div>
              <div className="rounded-xl border bg-background p-4">
                <div className="flex items-center gap-2">
                  <Clock3 className="h-4 w-4 text-primary" />
                  <p className="font-semibold">
                    {selectedDate ? format(selectedDate, "EEEE, MMM d") : "Choose a date"}
                  </p>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Available times are shown in the client&apos;s timezone ({clientTimezoneCaption(displayTimezone)}).
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                  {selectedDateSlots.map((slot) => (
                    <div key={slot} className="rounded-xl border bg-muted/20 px-3 py-3 text-sm">
                      <span className="font-medium">{formatBookingSlotTime(slot, displayTimezone)}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">60-minute session</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <Button disabled variant="outline" className="mt-4 rounded-full">
              Booking disabled in preview
            </Button>
          </div>
        )}

        <div className="border-t pt-5">
          <h3 className="font-semibold">Booked sessions</h3>
          {previewSessions.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">No prepaid sessions reserved yet.</p>
          ) : (
            <div className="mt-3 space-y-3">
              {bookedSessionList.visible.map((session) => (
                <div key={session.id} className="rounded-xl border p-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <p className="font-medium">{session.title}</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {formatSessionDateTime(withDisplayTimezone(session, displayTimezone))}
                      </p>
                    </div>
                    <Badge variant={session.bookingStatus === "cancelled" ? "outline" : "secondary"}>
                      {session.bookingStatus === "rescheduled" ? "Rescheduled" : session.bookingStatus === "cancelled" ? "Cancelled" : "Confirmed"}
                    </Badge>
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {session.durationMinutes}-minute session · Changes are disabled in administrator preview.
                  </p>
                </div>
              ))}
              <SessionListDisclosure
                canToggle={bookedSessionList.canToggle}
                expanded={showAllBooked}
                onToggle={() => setShowAllBooked((value) => !value)}
                testId="prepaid-booked-sessions-show-more"
              />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}