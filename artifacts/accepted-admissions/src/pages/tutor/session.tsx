import { useEffect, useState } from "react";
import { Link, useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import {
  getGetSessionQueryKey,
  getGetAdaptiveCurriculumQueryKey,
  getGetAssignmentQueryKey,
  customFetch,
  getListSessionArtifactsQueryKey,
  useGetAdaptiveCurriculum,
  useGetAssignment,
  useRefreshAdaptiveCurriculum,
  useUpdateAdaptiveRecommendation,
  useAttachQuestionToAssignment,
  useCreateCurriculumBlock,
  useUpdateCurriculumBlock,
  useGetCurrentUser,
  useGetSession,
  useListSessionArtifacts,
  useUpsertSessionArtifact,
} from "@workspace/api-client-react";
import { ClearHomeworkButton } from "@/components/clear-homework-button";
import { TutorAnalysisBrief } from "@/components/tutor-analysis-brief";
import { sessionStatusHomework } from "@/lib/assignable-bank-quizzes";
import { canShowClearHomework, isBeforeSessionHomework } from "@/lib/clear-homework";
import { isPostSessionFollowUpQuiz } from "@/lib/student-quiz-list";
import { inSessionPracticeHref } from "@/lib/student-attempt-ui";
import { tutorWrongAnswersHref } from "@/lib/wrong-answers";
import {
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  GripVertical,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  UserRound,
} from "lucide-react";
import { MissedOnPreworkList } from "@/components/missed-prework-list";
import { SessionLessonDashboard } from "@/components/session-lesson-dashboard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  displaySessionTitle,
  formatSessionDate,
  formatSessionTimeRange,
  sessionStudentLabel,
  sessionSubjectLabel,
} from "@/lib/session-display";
import { SessionJoinActions } from "@/components/session-join-actions";
import { CurriculumBlockView } from "@/components/curriculum-block-view";
import { TutorSessionQuizEditor } from "@/components/tutor-session-quiz-editor";
import { AdminSessionQuizLinks } from "@/components/admin-session-quiz-links";
import { isReserveQuizTitle } from "@/lib/admin-session-quiz-links";
import {
  SessionSlides,
  SessionTutorMaterials,
  viewerMayDownloadSessionPdfs,
} from "@/components/session-tutor-materials";
import { describeAssignmentCompletion } from "@/lib/assignment-completion";
import { PreworkDeadlineNote } from "@/components/prework-deadline-note";
import { manageSessionLiveQuery, manageSessionRefreshQuery } from "@/lib/manage-session-live-query";
import {
  applyPolledPreworkStatus,
  mergeListedPreworkAttempts,
  tutorPreworkStatus,
  type PolledPreworkStatus,
} from "@/lib/tutor-prework-status";
import { MANUAL_AUTO_PREPARE_ENABLED } from "@/lib/manual-auto-prepare";
import { prepSummaryBeforeMeeting } from "@/lib/quiz-content";
import { studentPreworkDeadlineCopy } from "@/lib/student-prework-deadline";
import {
  recommendedPracticeEmptyCopy,
  tutorNotesForSubmittedResult,
} from "@/lib/session-result-fill";

export default function TutorSession() {
  const params = useParams();
  const sessionId = params.sessionId as string;
  const { data: currentUser } = useGetCurrentUser();
  const queryClient = useQueryClient();
  const { data: session, isLoading, error } = useGetSession(sessionId, {
    query: {
      enabled: Boolean(sessionId),
      queryKey: getGetSessionQueryKey(sessionId),
      ...manageSessionRefreshQuery,
    },
  });
  useQuery({
    queryKey: ["/api/sessions", sessionId, "prework-status"],
    enabled: Boolean(sessionId),
    ...manageSessionLiveQuery,
    queryFn: async () => {
      const status = await customFetch<PolledPreworkStatus>(
        `/api/sessions/${sessionId}/prework-status`,
      );
      queryClient.setQueryData(getGetSessionQueryKey(sessionId), (current) =>
        current ? applyPolledPreworkStatus(current, status) : current,
      );
      return status;
    },
  });
  const { data: artifacts = [] } = useListSessionArtifacts(sessionId, {
    query: {
      enabled: Boolean(sessionId),
      queryKey: getListSessionArtifactsQueryKey(sessionId),
    },
  });
  const listedDuringAssignmentId =
    session?.assignments.find(
      (assignment) =>
        assignment.deliveryPhase === "during_session" &&
        !isReserveQuizTitle(assignment.title),
    )?.id ?? "";
  const visibleHomework = sessionStatusHomework(session?.homework ?? []);
  const liveBeforeAssignments = (session?.assignments ?? []).filter(
    (assignment) =>
      assignment.deliveryPhase === "before_session" &&
      assignment.status !== "archived" &&
      !isPostSessionFollowUpQuiz(assignment),
  );
  const questionedBefore = liveBeforeAssignments.filter(
    (assignment) => (assignment.questionCount ?? 0) > 0,
  );
  const beforeAssignmentId =
    [...(questionedBefore.length > 0 ? questionedBefore : liveBeforeAssignments)].sort(
      (left, right) => (right.questionCount ?? 0) - (left.questionCount ?? 0),
    )[0]?.id ??
    session?.assignments.find((assignment) => assignment.deliveryPhase === "before_session")
      ?.id ??
    "";
  const { data: adaptive } = useGetAdaptiveCurriculum(sessionId, {
    query: {
      enabled: Boolean(sessionId),
      queryKey: getGetAdaptiveCurriculumQueryKey(sessionId),
      ...manageSessionLiveQuery,
    },
  });
  const duringAssignmentId =
    adaptive?.sessionPrep?.duringAssignmentId || listedDuringAssignmentId;
  const practiceMode = adaptive?.sessionPrep?.mode;
  const practiceHref = inSessionPracticeHref(
    (adaptive?.sessionPrep?.attachedQuestionCount ?? 0) > 0 &&
      (practiceMode === "mistake_focus" || practiceMode === "hard_bank")
      ? adaptive?.sessionPrep?.duringAssignmentId
      : null,
  );
  const duringAssignmentQuery = useGetAssignment(duringAssignmentId, {
    query: {
      enabled: Boolean(duringAssignmentId),
      queryKey: getGetAssignmentQueryKey(duringAssignmentId),
    },
  });
  const duringAssignment = duringAssignmentQuery.data;
  const createBlock = useCreateCurriculumBlock();
  const updateBlock = useUpdateCurriculumBlock();
  const saveArtifact = useUpsertSessionArtifact();
  const refreshAdaptive = useRefreshAdaptiveCurriculum();
  const updateRecommendation = useUpdateAdaptiveRecommendation();
  const attachQuestion = useAttachQuestionToAssignment();

  const [addingBlock, setAddingBlock] = useState(false);
  const [newBlockText, setNewBlockText] = useState("");
  const [transcript, setTranscript] = useState("");
  const [report, setReport] = useState("");
  const [tutorNotes, setTutorNotes] = useState("");

  useEffect(() => {
    setTranscript(
      artifacts.find((artifact) => artifact.kind === "transcript")?.content ?? "",
    );
    setReport(
      artifacts.find((artifact) => artifact.kind === "report")?.content ?? "",
    );
    setTutorNotes(
      artifacts.find((artifact) => artifact.kind === "tutor_notes")?.content ?? "",
    );
  }, [artifacts]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-1/4 rounded-lg" />
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !session) return <div>Session not found</div>;

  const preworkAssignments = liveBeforeAssignments.filter(
    (assignment) => !isReserveQuizTitle(assignment.title),
  );
  const prework = tutorPreworkStatus(
    mergeListedPreworkAttempts(preworkAssignments, session.homework ?? []),
    preworkAssignments.map((assignment) => assignment.id),
  );
  const reserveAssignment =
    session.assignments.find(
      (assignment) =>
        assignment.status !== "archived" && isReserveQuizTitle(assignment.title),
    ) ?? null;
  const easternClock = {
    dateTime: session.dateTime,
    timezone: "America/New_York",
    durationMinutes: session.durationMinutes,
  };
  const sessionZone = session.timezone?.trim() || "America/New_York";
  const isAdmin = currentUser?.role === "administrator";
  const submittedPrework =
    prework.kind === "submitted" ||
    (session.homework ?? []).some(
      (item) => item.attemptStatus === "submitted" || item.attemptStatus === "expired",
    );
  const submittedMistakeCount = (session.homework ?? [])
    .filter((item) => item.attemptStatus === "submitted" || item.attemptStatus === "expired")
    .reduce((sum, item) => sum + (item.mistakeCount ?? 0), 0);
  const shownTutorNotes = tutorNotesForSubmittedResult(session.tutorNotes ?? tutorNotes, {
    submitted: submittedPrework,
    mistakeCount: submittedMistakeCount,
  });
  const duringQuestionCount = duringAssignment
    ? duringAssignment.questions.length
    : duringAssignmentQuery.isLoading
      ? (adaptive?.sessionPrep?.attachedQuestionCount ?? 0)
      : 0;

  const shownPrep = adaptive?.sessionPrep
    ? prepSummaryBeforeMeeting({
        mode: adaptive.sessionPrep.mode,
        summary: adaptive.sessionPrep.summary,
        sessionDateTime: session.dateTime,
      })
    : null;

  const refreshArtifacts = () =>
    queryClient.invalidateQueries({
      queryKey: getListSessionArtifactsQueryKey(sessionId),
    });
  const refreshAdaptiveData = () => {
    queryClient.invalidateQueries({
      queryKey: getGetAdaptiveCurriculumQueryKey(sessionId),
    });
    queryClient.invalidateQueries({
      queryKey: getGetSessionQueryKey(sessionId),
    });
    if (duringAssignmentId) {
      queryClient.invalidateQueries({
        queryKey: getGetAssignmentQueryKey(duringAssignmentId),
      });
    }
    if (beforeAssignmentId) {
      queryClient.invalidateQueries({
        queryKey: getGetAssignmentQueryKey(beforeAssignmentId),
      });
    }
  };
  const saveTutorNotes = () =>
    saveArtifact.mutate(
      {
        sessionId,
        data: {
          kind: "tutor_notes",
          content: tutorNotes,
          visibility: "tutor",
          status: "draft",
        },
      },
      { onSuccess: refreshArtifacts },
    );

  const handleAddHeading = () => {
    if (!newBlockText.trim()) return;
    createBlock.mutate(
      {
        sessionId,
        data: {
          kind: "heading",
          visibility: "student",
          config: { text: newBlockText },
          position: session.blocks.length,
        },
      },
      {
        onSuccess: () => {
          setAddingBlock(false);
          setNewBlockText("");
          queryClient.invalidateQueries({
            queryKey: getGetSessionQueryKey(sessionId),
          });
        },
      },
    );
  };

  const preworkTone =
    prework.kind === "submitted"
      ? "border-emerald-300 bg-emerald-50 text-emerald-950"
      : prework.kind === "in_progress"
        ? "border-sky-300 bg-sky-50 text-sky-950"
        : prework.kind === "none"
          ? "border-border bg-muted/40 text-muted-foreground"
          : "border-amber-300 bg-amber-50 text-amber-950";

  return (
    <div className="mx-auto min-w-0 max-w-5xl space-y-6 pb-16 sm:space-y-8">
      <header className="space-y-4" data-testid="manage-session-header">
        <nav className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" aria-label="Breadcrumb">
          <Link href="/tutor" className="hover:text-primary">
            Dashboard
          </Link>
          <ChevronRight className="h-4 w-4 shrink-0" />
          <Link href={`/tutor/courses/${session.courseId}`} className="hover:text-primary">
            Course
          </Link>
          <ChevronRight className="h-4 w-4 shrink-0" />
          <span className="font-medium text-foreground">Manage session</span>
        </nav>
        <div className="rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{sessionSubjectLabel(session.subject)}</Badge>
                <Badge variant="outline" className="capitalize">{session.status}</Badge>
              </div>
              <h1 className="mt-3 break-words text-2xl font-semibold tracking-tight sm:text-3xl">
                {displaySessionTitle(session.title, session.subject)}
              </h1>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap lg:justify-end">
              {MANUAL_AUTO_PREPARE_ENABLED ? (
                <Button
                  variant="secondary"
                  disabled={refreshAdaptive.isPending}
                  onClick={() =>
                    refreshAdaptive.mutate(
                      { sessionId },
                      {
                        onSuccess: () => {
                          queryClient.invalidateQueries({
                            queryKey: getGetAdaptiveCurriculumQueryKey(sessionId),
                          });
                          queryClient.invalidateQueries({
                            queryKey: getGetSessionQueryKey(sessionId),
                          });
                        },
                      },
                    )
                  }
                >
                  <Sparkles className="mr-2 h-4 w-4" />
                  {refreshAdaptive.isPending ? "Preparing…" : "Auto-prepare session"}
                </Button>
              ) : null}
              <SessionJoinActions
                meetingUrl={session.meetingUrl}
                calendarEventUrl={session.calendarEventUrl}
                meetingLabel="Open Meet"
                size="default"
                className="flex flex-col gap-2 sm:flex-row"
              />
            </div>
          </div>
          <dl className="mt-5 grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-xl border bg-background px-4 py-3">
              <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Student</dt>
              <dd className="mt-1 flex items-center gap-2 break-words font-semibold">
                <UserRound className="h-4 w-4 shrink-0 text-primary" />
                {sessionStudentLabel(session)}
              </dd>
            </div>
            <div className="min-w-0 rounded-xl border bg-background px-4 py-3">
              <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Tutor</dt>
              <dd className="mt-1 break-words font-semibold">{session.tutor?.name?.trim() || "Tutor to be confirmed"}</dd>
            </div>
            <div className="min-w-0 rounded-xl border bg-background px-4 py-3 sm:col-span-2">
              <dt className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Date and time (ET)</dt>
              <dd className="mt-1 flex items-start gap-2 text-sm font-medium sm:text-base">
                <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <span className="break-words">
                  {formatSessionDate(easternClock)} · {formatSessionTimeRange(easternClock)}
                  {sessionZone !== "America/New_York" ? (
                    <span className="mt-1 block font-normal text-muted-foreground">
                      Session timezone: {formatSessionTimeRange(session)}
                    </span>
                  ) : null}
                </span>
              </dd>
            </div>
            {!session.meetingUrl ? (
              <div className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground sm:col-span-2">
                No Meet link yet.
              </div>
            ) : null}
          </dl>
        </div>
      </header>

      <SessionSlides blocks={session.blocks} />

      <section className="space-y-4" data-testid="manage-session-prework">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <h2 className="text-lg font-semibold tracking-tight">Pre-work</h2>
        </div>
        <div
          className={`rounded-xl border px-4 py-4 sm:px-5 ${preworkTone}`}
          data-testid="tutor-prework-status"
          data-status={prework.kind}
          role="status"
        >
          <p className="text-lg font-semibold">{prework.label}</p>
          {prework.detail ? <p className="mt-1 text-sm">{prework.detail}</p> : null}
          {prework.kind === "submitted" && prework.attemptId ? (
            <div className="mt-3" data-testid="tutor-prework-results">
              <Button asChild size="sm" variant="secondary">
                <Link href={`/tutor/attempts/${prework.attemptId}`}>View results</Link>
              </Button>
            </div>
          ) : prework.kind === "in_progress" ? (
            <p className="mt-2 text-sm text-muted-foreground" data-testid="tutor-prework-in-progress">
              This attempt is still in progress.
            </p>
          ) : null}
        </div>
        <div className="space-y-4">
            <div className="rounded-xl border bg-background p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">Homework status & results</p>
                <Badge variant="outline">{visibleHomework.length} assignment{visibleHomework.length === 1 ? "" : "s"}</Badge>
              </div>
              {visibleHomework.length > 0 ? (
                <div className="mt-3 space-y-3">
                  {visibleHomework.map((homework) => {
                    const beforeSession = isBeforeSessionHomework(
                      session.assignments,
                      homework.assignmentId,
                    );
                    const deadlineLabel = beforeSession
                      ? studentPreworkDeadlineCopy({
                          assignment: {
                            title: homework.title,
                            deliveryPhase: "before_session",
                            deadline: homework.deadline,
                            latestAttemptStatus: homework.attemptStatus,
                          },
                          session,
                        })
                      : homework.deadline
                        ? `Due ${format(parseISO(homework.deadline), "MMM d, yyyy")}`
                        : "No due date";
                    return (
                    <div key={homework.assignmentId} className="rounded-lg border p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-medium">{homework.title}</p>
                          {isPostSessionFollowUpQuiz(homework) ? (
                            <p className="mt-1 text-xs font-medium text-primary">Follow-up after this session</p>
                          ) : null}
                          {homework.studentResolvedAt ? (
                            <p
                              className="mt-1 text-xs font-medium text-muted-foreground"
                              data-testid={`tutor-homework-resolved-${homework.assignmentId}`}
                            >
                              Resolved by the student
                            </p>
                          ) : null}
                          {deadlineLabel ? (
                            <p
                              className="mt-1 text-xs text-muted-foreground"
                              data-testid={`tutor-homework-deadline-${homework.assignmentId}`}
                            >
                              {deadlineLabel}
                            </p>
                          ) : null}
                        </div>
                        <Badge variant={homework.attemptStatus === "submitted" || homework.attemptStatus === "expired" ? "default" : "secondary"}>
                          {describeAssignmentCompletion({
                            attemptStatus: homework.attemptStatus,
                            score: homework.score,
                            submittedAt: homework.submittedAt,
                            timezone: session.timezone,
                          }).label}
                        </Badge>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-4 text-sm text-muted-foreground">
                        <span>Score: {homework.score === null ? "—" : `${Math.round(homework.score)}%`}</span>
                        <span>Mistakes: {homework.mistakeCount}</span>
                      </div>
                      {homework.analysis && (
                        <div className="mt-3 space-y-2 text-xs">
                          <TutorAnalysisBrief
                            analysisPreview={homework.analysis.feedback}
                            sessionOpener={homework.analysis.sessionOpener}
                            skipRehash={homework.analysis.skipRehash}
                            sectionBreakdown={homework.analysis.sectionBreakdown}
                            missClusters={homework.analysis.missClusters}
                            nextFocus={homework.analysis.nextFocus}
                          />
                          {!homework.analysis.sessionOpener && !homework.analysis.missClusters?.length ? (
                            <div className="grid gap-2 sm:grid-cols-2">
                              <p><span className="font-medium text-emerald-700">Strength:</span> {homework.analysis.strengths[0] ?? "No strength summary yet."}</p>
                              <p><span className="font-medium text-amber-700">Recommended focus:</span> {homework.analysis.nextFocus[0] ?? homework.analysis.weaknesses[0] ?? "Keep practicing."}</p>
                            </div>
                          ) : null}
                          <Badge variant="outline" className="w-fit">
                            {homework.analysis.label} · shared with student
                          </Badge>
                        </div>
                      )}
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {homework.attemptId &&
                        (homework.attemptStatus === "submitted" ||
                          homework.attemptStatus === "expired") && (
                          <>
                            <Link href={`/tutor/attempts/${homework.attemptId}`}>
                              <Button size="sm" variant="outline">
                                Review right / wrong answers
                              </Button>
                            </Link>
                            {(homework.mistakeCount ?? 0) > 0 ? (
                              <Link href={tutorWrongAnswersHref(homework.attemptId)}>
                                <Button size="sm" data-testid={`practice-wrong-answers-${homework.assignmentId}`}>
                                  Practice wrong answers only
                                </Button>
                              </Link>
                            ) : null}
                          </>
                        )}
                        {canShowClearHomework({
                          deliveryPhase: isBeforeSessionHomework(session.assignments, homework.assignmentId)
                            ? "before_session"
                            : "during_session",
                          assignmentStatus: homework.status,
                          attemptId: homework.attemptId,
                        }) ? (
                          <ClearHomeworkButton
                            sessionId={sessionId}
                            assignmentId={homework.assignmentId}
                            deliveryPhase={
                              isBeforeSessionHomework(session.assignments, homework.assignmentId)
                                ? "before_session"
                                : "during_session"
                            }
                            testId={`clear-homework-${homework.assignmentId}`}
                            onCleared={() => {
                              queryClient.invalidateQueries({ queryKey: getGetSessionQueryKey(sessionId) });
                              queryClient.invalidateQueries({
                                queryKey: getGetAdaptiveCurriculumQueryKey(sessionId),
                              });
                            }}
                          />
                        ) : null}
                      </div>
                    </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">No homework is linked to this session yet.</p>
              )}
            </div>
            <div className="rounded-xl border bg-background p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">Recommended practice</p>
                <Badge variant="outline">{adaptive?.recommendations.filter((item) => item.status === "recommended").length ?? 0} suggested</Badge>
              </div>
              <div className="mt-3 space-y-2">
                {adaptive?.recommendations.filter((item) => item.status === "recommended").slice(0, 3).map((item) => (
                  <div key={item.id} className="rounded-lg bg-muted/50 p-3 text-sm">
                    <span className="font-medium">{item.skill}</span>
                    <span className="text-muted-foreground"> · {item.reason}</span>
                  </div>
                ))}
                {!adaptive || adaptive.recommendations.filter((item) => item.status === "recommended").length === 0 ? (
                  <p className="text-sm text-muted-foreground" data-testid="recommended-practice-empty">
                    {recommendedPracticeEmptyCopy({
                      submitted: submittedPrework,
                      mistakeCount: submittedMistakeCount,
                    })}
                  </p>
                ) : null}
                {submittedPrework &&
                submittedMistakeCount === 0 &&
                (adaptive?.recommendations.filter((item) => item.status === "recommended").length ?? 0) === 0 &&
                (adaptive?.hardQuestions.length ?? 0) > 0 ? (
                  <ul className="space-y-2" data-testid="recommended-hard-practice">
                    {adaptive!.hardQuestions.slice(0, 3).map((question) => (
                      <li key={question.id} className="rounded-lg bg-muted/50 p-3 text-sm">
                        <span className="font-medium">{question.skill}</span>
                        <span className="text-muted-foreground"> · {question.prompt}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
          </div>
      </section>

      <SessionTutorMaterials
            sessionId={sessionId}
            timezone={session.timezone}
            assignments={session.assignments}
            homework={visibleHomework}
            beforeAssignmentId={beforeAssignmentId}
            duringAssignmentId={duringAssignmentId}
            duringTitle={duringAssignment?.title}
            duringQuestionCount={duringQuestionCount}
            canDownloadPdfs={viewerMayDownloadSessionPdfs({
              role: currentUser?.role,
              viewerUserId: currentUser?.id,
              sessionTutor: session.tutor,
            })}
          />
          <div className="space-y-4">
            <p className="rounded-xl border bg-muted/30 px-4 py-3 text-sm text-muted-foreground" data-testid="session-authoring-note">
              Edits apply to this session’s copy only. Shared bank items and other sessions stay unchanged.
            </p>
            {adaptive && (adaptive.sessionPrep?.mode === "not_prepared" || !adaptive.sessionPrep) ? (
              <div className="rounded-xl border bg-muted/40 px-4 py-4" data-testid="session-not-prepared">
                <p className="text-sm font-medium">This session has not been prepared yet.</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {MANUAL_AUTO_PREPARE_ENABLED
                    ? "Use Auto-prepare to build the plan. Opening this page does not assign questions."
                    : "Auto-prepare is turned off for now. Opening this page does not assign questions."}
                </p>
              </div>
            ) : adaptive?.sessionPrep ? (
              <div className="rounded-xl border bg-accent/5 px-4 py-4" data-testid="prepared-live-plan">
                {prework.kind !== "none" ? (
                  <p className="text-sm font-semibold" data-testid="prepared-plan-prework-status">
                    {prework.kind === "submitted"
                      ? `Submitted${prework.detail ? ` · ${prework.detail}` : ""}`
                      : prework.label}
                  </p>
                ) : null}
                {adaptive.sessionPrep.needsQuestions ? (
                  <p
                    className="mt-2 text-sm text-muted-foreground"
                    data-testid="session-needs-questions"
                  >
                    {shownPrep?.summary}
                  </p>
                ) : (
                  <p className={`text-sm font-medium ${prework.kind !== "none" ? "mt-2" : ""}`}>
                    {shownPrep?.summary}
                  </p>
                )}
                {adaptive.sessionPrep.attachedQuestionCount > 0 ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {adaptive.sessionPrep.attachedQuestionCount} in-session questions ready
                  </p>
                ) : null}
              </div>
            ) : null}
            {MANUAL_AUTO_PREPARE_ENABLED ? (
              <Button
                size="sm"
                variant="outline"
                disabled={refreshAdaptive.isPending}
                onClick={() =>
                  refreshAdaptive.mutate(
                    { sessionId },
                    { onSuccess: refreshAdaptiveData },
                  )
                }
              >
                <RefreshCw className="mr-2 h-4 w-4" />
                {refreshAdaptive.isPending ? "Refreshing…" : "Refresh from latest result"}
              </Button>
            ) : null}
              <div className="rounded-xl border bg-background p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">Pre-work questions</p>
                    <Badge variant="outline">
                      {adaptive?.homework?.latestAttemptStatus === "submitted" ||
                      adaptive?.homework?.latestAttemptStatus === "expired"
                        ? "Complete"
                        : "Incomplete"}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted-foreground" data-testid="before-session-homework">
                    {adaptive?.homework
                      ? `${adaptive.homework.title} · ${adaptive.homework.questionCount} questions`
                      : "No homework assignment is linked to this session yet."}
                  </p>
                  {adaptive?.homework ? (
                    <PreworkDeadlineNote
                      label={studentPreworkDeadlineCopy({
                        assignment: {
                          title: adaptive.homework.title,
                          deliveryPhase: adaptive.homework.deliveryPhase ?? "before_session",
                          deadline: adaptive.homework.deadline,
                          latestAttemptStatus: adaptive.homework.latestAttemptStatus,
                        },
                        session,
                      })}
                      testId="tutor-prework-deadline"
                    />
                  ) : null}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {adaptive?.homework?.latestAttemptId &&
                    (adaptive.homework.latestAttemptStatus === "submitted" ||
                      adaptive.homework.latestAttemptStatus === "expired") ? (
                      <>
                        <Button asChild size="sm" variant="secondary">
                          <Link href={`/tutor/attempts/${adaptive.homework.latestAttemptId}`}>
                            Open homework / result
                          </Link>
                        </Button>
                        <span data-testid="practice-wrong-answers-before-session">
                          <Button asChild size="sm">
                            <Link href={tutorWrongAnswersHref(adaptive.homework.latestAttemptId)}>
                              Practice wrong answers only
                            </Link>
                          </Button>
                        </span>
                      </>
                    ) : adaptive?.homework ? (
                      <p className="text-sm text-muted-foreground">No submitted attempt yet.</p>
                    ) : null}
                    {adaptive?.homework?.latestAttemptId ? (
                      <ClearHomeworkButton
                        sessionId={sessionId}
                        deliveryPhase="before_session"
                        testId="clear-homework-before-session"
                        onCleared={() => {
                          queryClient.invalidateQueries({ queryKey: getGetSessionQueryKey(sessionId) });
                          queryClient.invalidateQueries({
                            queryKey: getGetAdaptiveCurriculumQueryKey(sessionId),
                          });
                        }}
                      />
                    ) : null}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Incomplete homework can still be worked through during the session.
                  </p>
                  {isAdmin ? (
                    <div className="mt-4">
                      <AdminSessionQuizLinks assignments={session.assignments} />
                    </div>
                  ) : beforeAssignmentId ? (
                    <div className="mt-4">
                      <TutorSessionQuizEditor
                        assignmentId={beforeAssignmentId}
                        heading="Homework questions for this session"
                        sessionTitle={session.title}
                        clientName={sessionStudentLabel(session)}
                        onChanged={refreshAdaptiveData}
                      />
                    </div>
                  ) : null}
                </div>
                <section className="rounded-xl border bg-background p-4" data-testid="manage-session-in-session">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">In-session quiz</h2>
                    <Badge variant="secondary" data-testid="during-session-question-count">
                      {duringQuestionCount} questions
                    </Badge>
                  </div>
                  <p className="break-words text-sm text-muted-foreground">
                    {duringAssignment?.title || "No in-session quiz is attached yet."}
                  </p>
                  {practiceHref ? (
                    <div className="mt-3" data-testid="in-session-practice-link">
                      <Button asChild size="sm">
                        <Link href={practiceHref}>Open in-session practice</Link>
                      </Button>
                    </div>
                  ) : null}
                </section>
                <section className="rounded-xl border bg-background p-4" data-testid="manage-session-reserve">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">Reserve</h2>
                    {reserveAssignment ? (
                      <Badge variant="outline">{reserveAssignment.questionCount ?? 0} questions</Badge>
                    ) : null}
                  </div>
                  {reserveAssignment ? (
                    <>
                      <p className="break-words text-sm text-muted-foreground">{reserveAssignment.title}</p>
                      {isAdmin ? (
                        <div className="mt-4">
                          <AdminSessionQuizLinks
                            assignments={session.assignments}
                            kinds={["reserve"]}
                            testId={null}
                            rowTestIds={false}
                          />
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">No reserve set for this session.</p>
                  )}
                </section>
              </div>

              <SessionLessonDashboard sessionId={sessionId} />

              <MissedOnPreworkList
                mistakes={
                  (adaptive?.mistakes ?? []).length > 0
                    ? (adaptive?.mistakes ?? []).map((item) => ({
                        skill: item.skill,
                        prompt: "prompt" in item ? String((item as { prompt?: string | null }).prompt ?? "") : "",
                      }))
                    : visibleHomework
                        .filter((item) => (item.mistakeCount ?? 0) > 0)
                        .map((item) => ({
                          skill: item.title,
                          prompt: `${item.mistakeCount} incorrect on pre-work`,
                        }))
                }
                reviewHref={adaptive?.homework?.latestAttemptId ? `/tutor/attempts/${adaptive.homework.latestAttemptId}` : visibleHomework.find((item) => item.attemptId)?.attemptId ? `/tutor/attempts/${visibleHomework.find((item) => item.attemptId)!.attemptId}` : null}
                submitted={submittedPrework}
              />

              {adaptive && adaptive.recommendations.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">Recommended original practice</p>
                    <Badge variant="outline">
                      {adaptive.recommendations.filter(
                        (recommendation) => recommendation.status === "recommended",
                      ).length}{" "}
                      awaiting decision
                    </Badge>
                  </div>
                  {adaptive.recommendations.map((recommendation) => (
                    <div key={recommendation.id} className="rounded-xl border bg-background p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="secondary">{recommendation.skill}</Badge>
                            <Badge
                              variant={
                                recommendation.status === "accepted" ? "default" : "outline"
                              }
                            >
                              {recommendation.status}
                            </Badge>
                          </div>
                          <p className="mt-2 text-sm text-muted-foreground">
                            {recommendation.reason}
                          </p>
                        </div>
                        {recommendation.status === "recommended" && (
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              disabled={updateRecommendation.isPending}
                              onClick={() =>
                                updateRecommendation.mutate(
                                  {
                                    recommendationId: recommendation.id,
                                    data: {
                                      status: "accepted",
                                      assignmentId: duringAssignmentId || null,
                                    },
                                  },
                                  { onSuccess: refreshAdaptiveData },
                                )
                              }
                            >
                              Add to session
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={updateRecommendation.isPending}
                              onClick={() =>
                                updateRecommendation.mutate(
                                  {
                                    recommendationId: recommendation.id,
                                    data: { status: "dismissed" },
                                  },
                                  { onSuccess: refreshAdaptiveData },
                                )
                              }
                            >
                              Dismiss
                            </Button>
                          </div>
                        )}
                      </div>
                      {recommendation.question && (
                        <p className="mt-3 rounded-lg bg-muted/40 p-3 text-sm">
                          {recommendation.question.prompt}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {adaptive && adaptive.hardQuestions.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold">Hard-question bank</p>
                    <Badge variant="outline">Available after completed homework</Badge>
                  </div>
                  {adaptive.hardQuestions.map((question) => (
                    <div key={question.id} className="flex items-center justify-between gap-3 rounded-xl border bg-background p-3">
                      <div>
                        <Badge variant="secondary">{question.skill}</Badge>
                        <p className="mt-1 text-sm">{question.prompt}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          !duringAssignmentId ||
                          !duringAssignment ||
                          duringAssignment.questions.some((item) => item.id === question.id)
                        }
                        onClick={() =>
                          duringAssignmentId &&
                          attachQuestion.mutate(
                            {
                              assignmentId: duringAssignmentId,
                              data: {
                                questionId: question.id,
                                position: duringAssignment?.questions.length ?? 0,
                              },
                            },
                            { onSuccess: refreshAdaptiveData },
                          )
                        }
                      >
                        Add hard question
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {duringAssignmentId ? (
                <TutorSessionQuizEditor
                  assignmentId={duringAssignmentId}
                  heading={
                    duringAssignment?.status === "published"
                      ? "Published in-session sequence"
                      : "In-session practice questions"
                  }
                  emptyLabel="Add or accept recommended questions to build the live sequence."
                  sessionTitle={session.title}
                  clientName={sessionStudentLabel(session)}
                  onChanged={refreshAdaptiveData}
                />
              ) : null}

          <details className="rounded-2xl border bg-card p-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold">
              Curriculum blocks
              <Badge variant="outline">{session.blocks.length} blocks</Badge>
            </summary>
            <div className="mt-5 flex items-center justify-between border-b pb-2">
              <div>
                <h2 className="text-xl font-bold">Block editor</h2>
                <p className="mt-1 text-sm text-muted-foreground">Secondary authoring tools for the published live plan.</p>
              </div>
              <Button size="sm" onClick={() => setAddingBlock(true)} disabled={addingBlock}>
                <Plus className="mr-2 h-4 w-4" /> Add block
              </Button>
            </div>
          {session.blocks.map((block) => (
            <Card key={block.id}>
              <CardContent className="flex gap-4 p-4">
                <GripVertical className="mt-1 h-5 w-5 text-muted-foreground/40" />
                <div className="flex-1">
                  <div className="mb-2 flex justify-between">
                    <div className="flex flex-wrap gap-2">
                      <Badge variant="secondary">{block.kind}</Badge>
                      <Badge variant="outline">{block.visibility}</Badge>
                      <Badge variant={block.status === "published" ? "default" : "outline"}>
                        {block.status}
                      </Badge>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={updateBlock.isPending}
                      onClick={() =>
                        updateBlock.mutate(
                          {
                            blockId: block.id,
                            data: {
                              status: block.status === "published" ? "draft" : "published",
                            },
                          },
                          {
                            onSuccess: () =>
                              queryClient.invalidateQueries({
                                queryKey: getGetSessionQueryKey(sessionId),
                              }),
                          },
                        )
                      }
                    >
                      {block.status === "published" ? "Unpublish" : "Publish"}
                    </Button>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {typeof block.config.libraryKind === "string" ||
                    block.config.format === "ielts_speaking" ? (
                      <CurriculumBlockView block={block} />
                    ) : block.kind === "heading" ? (
                      String(block.config.text ?? "")
                    ) : (
                      JSON.stringify(block.config)
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
          {session.blocks.length === 0 && (
            <div className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
              No curriculum blocks yet.
            </div>
          )}
          {addingBlock && (
            <Card className="border-accent">
              <CardContent className="space-y-4 p-4">
                <Textarea
                  value={newBlockText}
                  onChange={(event) => setNewBlockText(event.target.value)}
                  placeholder="Heading text"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setAddingBlock(false)}>
                    Cancel
                  </Button>
                  <Button
                    onClick={handleAddHeading}
                    disabled={!newBlockText.trim() || createBlock.isPending}
                  >
                    <Save className="mr-2 h-4 w-4" /> Save block
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
          </details>

      <section className="space-y-4" data-testid="manage-session-notes">
        <h2 className="text-lg font-semibold tracking-tight">Notes and reports</h2>
        <div className="rounded-xl border bg-background p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">Private tutor guidance</p>
            <Badge variant="outline">Tutor only</Badge>
          </div>
          <p className="mb-3 whitespace-pre-wrap text-sm text-muted-foreground">
            {shownTutorNotes.trim() ? shownTutorNotes : "No tutor notes saved yet."}
          </p>
          <Textarea
            value={tutorNotesForSubmittedResult(tutorNotes, {
              submitted: submittedPrework,
              mistakeCount: submittedMistakeCount,
            })}
            onChange={(event) => setTutorNotes(event.target.value)}
            placeholder="Write prompts, misconceptions to probe, or a plan for working through incomplete homework."
            className="min-h-24"
          />
          <Button
            size="sm"
            className="mt-3"
            disabled={!tutorNotes.trim() || saveArtifact.isPending}
            onClick={saveTutorNotes}
          >
            <Save className="mr-2 h-4 w-4" /> Save private guidance
          </Button>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {(
            [
              ["transcript", "Transcript", transcript, setTranscript],
              ["report", "Post-session report", report, setReport],
            ] as const
          ).map(([kind, title, content, setContent]) => (
            <Card key={kind}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-primary" />
                  {title}
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                  {kind === "report"
                    ? "Save a private draft, or publish it for the student."
                    : "Only tutors and admins can read the transcript."}
                </p>
              </CardHeader>
              <CardContent className="space-y-4">
                <Textarea
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  className="min-h-64"
                  placeholder={`Write the ${title.toLowerCase()}…`}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant={kind === "report" ? "outline" : "default"}
                    disabled={!content.trim() || saveArtifact.isPending}
                    onClick={() =>
                      saveArtifact.mutate(
                        {
                          sessionId,
                          data: {
                            kind,
                            content,
                            visibility: "tutor",
                            status: "draft",
                          },
                        },
                        { onSuccess: refreshArtifacts },
                      )
                    }
                  >
                    <Save className="mr-2 h-4 w-4" />
                    {kind === "transcript"
                      ? "Save private transcript"
                      : "Save private draft"}
                  </Button>
                  {kind === "report" && (
                    <Button
                      disabled={!content.trim() || saveArtifact.isPending}
                      onClick={() =>
                        saveArtifact.mutate(
                          {
                            sessionId,
                            data: {
                              kind: "report",
                              content,
                              visibility: "course",
                              status: "published",
                            },
                          },
                          { onSuccess: refreshArtifacts },
                        )
                      }
                    >
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      Publish to course
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
