import { Link, useParams } from "wouter";
import {
  getGetAdaptiveCurriculumQueryKey,
  getGetSessionQueryKey,
  getListSessionArtifactsQueryKey,
  type CurriculumBlock,
  useGetAdaptiveCurriculum,
  useGetCurrentUser,
  useGetSession,
  useListSessionArtifacts,
} from "@workspace/api-client-react";
import { BookOpen, Calendar, CheckCircle2, ChevronRight, Clock, FileText, PenTool, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  displaySessionTitle,
  formatSessionDate,
  formatSessionTimeRange,
  optionalClientTimezone,
  sessionSubjectLabel,
  withDisplayTimezone,
} from "@/lib/session-display";
import { CurriculumBlockView } from "@/components/curriculum-block-view";
import { PreworkDeadlineNote } from "@/components/prework-deadline-note";
import { SessionJoinActions } from "@/components/session-join-actions";
import { SessionLessonDashboard } from "@/components/session-lesson-dashboard";
import { sessionStatusHomework } from "@/lib/assignable-bank-quizzes";
import { clientAdaptiveGuidance } from "@/lib/client-adaptive-guidance";
import { isDeferredUnfinishedPrepBlock, studentFacingCopy } from "@/lib/quiz-content";
import { studentPreworkDeadlineCopy } from "@/lib/student-prework-deadline";
import {
  isPostSessionFollowUpQuiz,
  sessionCalendarDayIsPast,
  studentQuizActionLabel,
} from "@/lib/student-quiz-list";
import {
  inSessionPracticeHref,
  resolveInSessionPracticeLink,
  studentAssignmentActionLabel,
  studentAssignmentHref,
} from "@/lib/student-attempt-ui";
import { isTaitoClientPortal } from "@/lib/taito-term-archive";

function RenderBlock({ block }: { block: CurriculumBlock }) {
  return <CurriculumBlockView block={block} studentFacing />;
}

function assignmentAction(
  status?: string | null,
  duringSession = false,
  pastSessionDay = false,
): string {
  if (pastSessionDay && status !== "submitted" && status !== "expired") return "Review";
  return studentAssignmentActionLabel(status, duringSession);
}

export default function PortalSession() {
  const { courseId = "", sessionId = "" } = useParams<{ courseId: string; sessionId: string }>();
  const { data: currentUser } = useGetCurrentUser();
  const viewer = currentUser?.role === "viewer";
  const clientTimezone =
    currentUser?.role === "student" || currentUser?.role === "viewer"
      ? optionalClientTimezone(currentUser.viewingAs?.timezone ?? currentUser.timezone)
      : undefined;
  const { data: session, isLoading, error } = useGetSession(sessionId, {
    query: { enabled: Boolean(sessionId), queryKey: getGetSessionQueryKey(sessionId) },
  });
  const { data: adaptive, isLoading: adaptiveLoading, isError: adaptiveUnavailable } = useGetAdaptiveCurriculum(sessionId, {
    query: { enabled: Boolean(sessionId), queryKey: getGetAdaptiveCurriculumQueryKey(sessionId) },
  });
  const { data: artifacts = [] } = useListSessionArtifacts(sessionId, {
    query: { enabled: Boolean(sessionId), queryKey: getListSessionArtifactsQueryKey(sessionId) },
  });

  if (isLoading) return <div className="mx-auto max-w-4xl space-y-5"><Skeleton className="h-44 rounded-3xl" /><Skeleton className="h-80 rounded-2xl" /></div>;
  if (error || !session) return <Card className="mx-auto max-w-xl"><CardContent className="p-8 text-center"><h1 className="text-xl font-semibold">Session unavailable</h1><p className="mt-2 text-sm text-muted-foreground">This session is not visible to your account.</p></CardContent></Card>;

  const taitoPortal = isTaitoClientPortal({
    email: currentUser?.viewingAs?.email ?? currentUser?.email,
    viewingAs: currentUser?.viewingAs,
  });
  const displaySession = withDisplayTimezone(session, clientTimezone);
  const pastSessionDay = sessionCalendarDayIsPast(displaySession, new Date(), clientTimezone);
  const beforeAssignments = sessionStatusHomework(
    session.assignments.filter(
      (item) =>
        item.deliveryPhase !== "during_session" && !isPostSessionFollowUpQuiz(item),
    ),
  );
  const followUpAssignments = sessionStatusHomework(
    session.assignments.filter((item) => isPostSessionFollowUpQuiz(item)),
  );
  const duringAssignments = session.assignments.filter((item) => item.deliveryPhase === "during_session");
  const generatedPracticeId = adaptive?.sessionPrep?.duringAssignmentId ?? "";
  const generatedPracticeMode = adaptive?.sessionPrep?.mode;
  const generatedPracticeReady =
    Boolean(generatedPracticeId) &&
    (adaptive?.sessionPrep?.attachedQuestionCount ?? 0) > 0 &&
    (generatedPracticeMode === "mistake_focus" || generatedPracticeMode === "hard_bank");
  const practiceLink = resolveInSessionPracticeLink({
    duringAssignmentId: adaptive?.sessionPrep?.duringAssignmentId,
    attachedQuestionCount: adaptive?.sessionPrep?.attachedQuestionCount,
    assignments: session.assignments,
  });
  const practiceAssignment = practiceLink
    ? duringAssignments.find((item) => item.id === practiceLink.assignmentId)
    : undefined;
  const studentBlocks = session.blocks.filter(
    (item) => item.visibility !== "tutor" && !isDeferredUnfinishedPrepBlock(item),
  );
  const reports = artifacts.filter(
    (item) =>
      item.kind === "report" &&
      typeof item.content === "string" &&
      item.content.trim().length > 0,
  );
  const hasTutorFeedback = Boolean(session.studentNotes?.trim());
  const showAfterSession =
    reports.length > 0 || hasTutorFeedback || followUpAssignments.length > 0;
  const analysis = session.homework?.find((item) => item.analysis)?.analysis;
  const guidance = analysis ? clientAdaptiveGuidance(analysis) : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-16">
      <nav className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" aria-label="Breadcrumb">
        <Link href="/portal/curriculum" className="hover:text-primary">Curriculum</Link><ChevronRight className="h-4 w-4" />
        <Link href={`/portal/courses/${courseId}`} className="hover:text-primary">{taitoPortal ? "Sessions" : "Fall plan"}</Link><ChevronRight className="h-4 w-4" />
        <span className="text-foreground">{formatSessionDate(displaySession)}</span>
      </nav>

      <section className="rounded-3xl bg-brand-ink p-6 text-white shadow-xl sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge className="border-0 bg-white/20 text-white">{sessionSubjectLabel(session.subject)}</Badge>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight">{displaySessionTitle(session.title, session.subject)}</h1>
            <div className="mt-3 flex flex-wrap gap-4 text-sm text-white/75">
              <span className="flex items-center gap-2"><Calendar className="h-4 w-4" />{formatSessionDate(displaySession)}</span>
              <span className="flex items-center gap-2"><Clock className="h-4 w-4" />{formatSessionTimeRange(displaySession)}</span>
            </div>
          </div>
            <SessionJoinActions meetingUrl={session.meetingUrl} calendarEventUrl={session.calendarEventUrl} size="lg" />
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-3" aria-label="Session learning loop">
        <Card className="border-accent/25"><CardContent className="p-5"><p className="flex items-center gap-2 font-semibold"><PenTool className="h-4 w-4 text-accent" />Before</p><p className="mt-2 text-sm text-muted-foreground">Complete the assigned pre-work, then review right and wrong answers with your tutor.</p></CardContent></Card>
        <Card className="border-primary/25"><CardContent className="p-5"><p className="flex items-center gap-2 font-semibold"><BookOpen className="h-4 w-4 text-primary" />During</p><p className="mt-2 text-sm text-muted-foreground">Open a miss or similar problem and work it with your tutor.</p></CardContent></Card>
        <Card><CardContent className="p-5"><p className="flex items-center gap-2 font-semibold"><CheckCircle2 className="h-4 w-4 text-emerald-600" />After</p><p className="mt-2 text-sm text-muted-foreground">Review feedback and the published report.</p></CardContent></Card>
      </div>

      <Card className="border-accent/25">
        <CardHeader><CardTitle className="flex items-center gap-2"><PenTool className="h-5 w-5 text-accent" />Before the session</CardTitle><CardDescription>{sessionSubjectLabel(session.subject)} preparation only.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {beforeAssignments.length ? beforeAssignments.map((assignment) => (
            <div key={assignment.id} className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between" data-testid={`session-homework-${assignment.id}`}>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{studentFacingCopy(assignment.title)}</p>
                  {pastSessionDay ? <Badge variant="outline">Complete</Badge> : null}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{assignment.questionCount} questions · {assignment.timeLimitMinutes} minutes{assignment.latestScore == null ? "" : ` · ${Math.round(assignment.latestScore)}%`}</p>
                <PreworkDeadlineNote
                  label={studentPreworkDeadlineCopy({
                    assignment,
                    session: displaySession,
                    pastSessionDay,
                    clientTimezone,
                  })}
                  testId={`prework-deadline-${assignment.id}`}
                />
              </div>
              <Button asChild disabled={viewer && !assignment.latestAttemptId}><Link href={studentAssignmentHref(assignment.id, assignment.latestAttemptStatus)}>{viewer && !assignment.latestAttemptId && !pastSessionDay ? "Not started" : assignmentAction(assignment.latestAttemptStatus, false, pastSessionDay)}<ArrowIcon /></Link></Button>
            </div>
          )) : <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">No preparation is required for this meeting.</p>}
          {analysis && (
            <div className="grid gap-3 rounded-xl bg-muted/35 p-4 sm:grid-cols-3">
              <div><p className="text-xs font-semibold uppercase text-muted-foreground">Strength</p><p className="mt-1 text-sm">{guidance?.strength ?? "Building a baseline"}</p></div>
              <div data-testid="adaptive-missed-skill"><p className="text-xs font-semibold uppercase text-muted-foreground">Missed skill</p><p className="mt-1 text-sm">{guidance?.missedSkill ?? "No repeated miss"}</p></div>
              <div data-testid="adaptive-next-practice"><p className="text-xs font-semibold uppercase text-muted-foreground">Next practice</p><p className="mt-1 text-sm">{guidance?.nextPractice ?? "Continue the session plan"}</p></div>
              <Badge variant="outline" className="w-fit sm:col-span-3">{analysis.label} · {analysis.source === "provider" ? analysis.provider ?? "AI provider" : "Deterministic fallback"}</Badge>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-primary/25">
        <CardHeader><CardTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5 text-primary" />During the session</CardTitle><CardDescription>Work through misses and similar problems together — teaching practice, not a solo quiz.</CardDescription></CardHeader>
        <CardContent className="space-y-5">
          {adaptive?.sessionPrep?.mode === "not_prepared" ? (
            <p
              className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground"
              data-testid="session-not-prepared"
            >
              This session has not been prepared yet.
            </p>
          ) : null}
          <SessionLessonDashboard sessionId={sessionId} audience="student" />
          {studentBlocks.map((block) => <div key={block.id} className="rounded-xl border p-4"><RenderBlock block={block} /></div>)}
          {generatedPracticeReady && practiceLink ? (
            <div className="flex items-center justify-between gap-3 rounded-3xl bg-brand-ink p-4 text-white" data-testid="in-session-practice-link">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{studentFacingCopy(practiceAssignment?.title ?? "In-session practice")}</p>
                  {pastSessionDay ? <Badge variant="outline" className="border-white/30 text-white">Complete</Badge> : null}
                </div>
                <p className="text-xs text-white/70">
                  {(practiceAssignment?.questionCount ?? adaptive?.sessionPrep?.attachedQuestionCount ?? 0)}{" "}
                  {generatedPracticeMode === "mistake_focus"
                    ? "problems from homework results"
                    : "harder problems for leftover time"}
                </p>
              </div>
              <Button asChild size="sm" variant="secondary">
                <Link href={inSessionPracticeHref(practiceLink.assignmentId, practiceLink.attemptStatus) ?? "#"}>
                  {assignmentAction(practiceLink.attemptStatus, true, pastSessionDay)}
                </Link>
              </Button>
            </div>
          ) : duringAssignments.map((assignment) => <div key={assignment.id} className="flex items-center justify-between gap-3 rounded-3xl bg-brand-ink p-4 text-white" data-testid={`session-homework-${assignment.id}`}><div><div className="flex flex-wrap items-center gap-2"><p className="font-medium">{studentFacingCopy(assignment.title)}</p>{pastSessionDay ? <Badge variant="outline" className="border-white/30 text-white">Complete</Badge> : null}</div><p className="text-xs text-white/70">{assignment.questionCount} problems to work through together</p></div><Button asChild size="sm" variant="secondary"><Link href={studentAssignmentHref(assignment.id, assignment.latestAttemptStatus)}>{assignmentAction(assignment.latestAttemptStatus, true, pastSessionDay)}</Link></Button></div>)}
          {adaptiveLoading && <p className="text-sm text-muted-foreground">Loading the approved adaptive sequence…</p>}
          {adaptiveUnavailable && <p role="status" className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground"><Sparkles className="mr-2 inline h-4 w-4" />Adaptive guidance is unavailable. The published tutor plan remains available.</p>}
          {adaptive && adaptive.publishedBlocks.length === 0 && adaptive.recommendations.length === 0 && <p className="text-xs text-muted-foreground">No adaptive additions have been published for this meeting.</p>}
        </CardContent>
      </Card>

      {showAfterSession && (
      <Card data-testid="after-session-reports">
        <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5 text-emerald-600" />After the session</CardTitle><CardDescription>Feedback and reports appear only after they are published.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {followUpAssignments.map((assignment) => (
            <div key={assignment.id} className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between" data-testid={`session-homework-${assignment.id}`}>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{studentFacingCopy(assignment.title)}</p>
                  <Badge variant="outline">Follow-up</Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{assignment.questionCount} questions · {assignment.timeLimitMinutes} minutes{assignment.latestScore == null ? "" : ` · ${Math.round(assignment.latestScore)}%`}</p>
              </div>
              <Button asChild disabled={viewer && !assignment.latestAttemptId}><Link href={studentAssignmentHref(assignment.id, assignment.latestAttemptStatus)}>{viewer && !assignment.latestAttemptId ? "Not started" : studentQuizActionLabel({ assignment, pastSessionDay: false }, viewer)}<ArrowIcon /></Link></Button>
            </div>
          ))}
          {hasTutorFeedback && <details className="rounded-xl border p-4"><summary className="cursor-pointer font-medium">Tutor feedback</summary><p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{studentFacingCopy(session.studentNotes ?? "")}</p></details>}
          {reports.map((report) => <details key={report.id} className="rounded-xl border p-4" data-testid={`after-session-report-${report.id}`}><summary className="cursor-pointer font-medium">Published session report</summary><p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{studentFacingCopy(report.content)}</p></details>)}
        </CardContent>
      </Card>
      )}
    </div>
  );
}

function ArrowIcon() {
  return <ChevronRight className="ml-2 h-4 w-4" />;
}