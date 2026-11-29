import { useMemo, useState } from "react";
import { Link, useParams, useSearch } from "wouter";
import {
  customFetch,
  getGetAttemptQueryKey,
  getGetAttemptResultQueryKey,
  getListReviewSubmissionsQueryKey,
  type AttemptResult,
  useGetAttempt,
  useGetAttemptResult,
  useUpdateAttemptReview,
} from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, ChevronRight, CircleAlert, Save } from "lucide-react";
import { ClearHomeworkButton } from "@/components/clear-homework-button";
import { TutorAnalysisBrief } from "@/components/tutor-analysis-brief";
import {
  filterWrongAnswersOnly,
  wantsWrongAnswersOnly,
  type AttemptWrongAnswers,
} from "@/lib/wrong-answers";
import {
  quizMathRepairScope,
  repairMichelleQuizQuestionFields,
} from "@/lib/stacked-math-notation";
import { writtenQuestionNote } from "@/lib/written-quiz-feedback";
import { quizShowsFormattedMath } from "@/lib/quiz-math";
import { QuizMathText } from "@/components/quiz-math-text";
import { displayAnswerLabel } from "@/lib/quiz-figure-primary";

function AttemptItemNote({ item }: { item: AttemptResult["items"][number] }) {
  const note = writtenQuestionNote(item);
  return (
    <p className="text-sm leading-relaxed text-muted-foreground" data-testid="written-item-note">
      <span className="font-medium text-foreground">
        {note.source === "explanation" ? "Explanation:" : "Written note:"}
      </span>{" "}
      {note.text}
    </p>
  );
}

function answerText(
  answer: string | null | undefined,
  choices: AttemptResult["items"][number]["choices"],
  formatMath: boolean,
) {
  if (!formatMath) {
    if (!answer) return "Not answered";
    return choices?.find((choice) => choice.id === answer)?.text ?? answer.toUpperCase();
  }
  return displayAnswerLabel(answer, choices);
}

export default function TutorAttempt() {
  const { attemptId } = useParams<{ attemptId: string }>();
  const search = useSearch();
  const queryClient = useQueryClient();
  const attemptQuery = useGetAttempt(attemptId ?? "", {
    query: {
      enabled: Boolean(attemptId),
      queryKey: getGetAttemptQueryKey(attemptId ?? ""),
    },
  });
  const attemptStatus = attemptQuery.data?.status;
  const resultReady =
    Boolean(attemptId) && (attemptStatus === "submitted" || attemptStatus === "expired");
  const { data: result, isLoading, error } = useGetAttemptResult(attemptId ?? "", undefined, {
    query: {
      enabled: resultReady,
      queryKey: getGetAttemptResultQueryKey(attemptId ?? "pending"),
    },
  });
  const wrongAnswersQuery = useQuery({
    queryKey: ["/api/attempts", attemptId, "wrong-answers"],
    enabled: resultReady,
    queryFn: () => customFetch<AttemptWrongAnswers>(`/api/attempts/${attemptId}/wrong-answers`),
  });
  const [notes, setNotes] = useState<string | null>(null);
  const [wrongOnly, setWrongOnly] = useState(() => wantsWrongAnswersOnly(search));
  const updateReview = useUpdateAttemptReview();
  const visibleItems = useMemo(() => {
    if (!result) return [];
    const repairStackedMath = quizMathRepairScope({
      clientName: result.studentName,
      assignmentTitle: result.assignmentTitle,
    });
    const source = (() => {
      if (!wrongOnly) return result.items;
      if (wrongAnswersQuery.data?.items.length) {
        const allowed = new Set(wrongAnswersQuery.data.items.map((item) => item.questionId));
        return result.items.filter((item) => allowed.has(item.questionId));
      }
      return filterWrongAnswersOnly(result.items);
    })();
    return source.map((item) => repairMichelleQuizQuestionFields(item, repairStackedMath));
  }, [result, wrongAnswersQuery.data, wrongOnly]);

  if (attemptQuery.isLoading || (resultReady && isLoading)) {
    return <div className="space-y-6"><Skeleton className="h-10 w-64" /><Skeleton className="h-96 w-full rounded-2xl" /></div>;
  }
  if (attemptQuery.error || !attemptQuery.data) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border bg-card p-8 text-center text-muted-foreground" data-testid="attempt-result-unavailable">
        Results are not ready for this attempt yet.
      </div>
    );
  }
  if (!resultReady) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border bg-card p-8 text-center" data-testid="attempt-not-submitted">
        <h1 className="text-xl font-semibold">This attempt is still in progress</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Results and wrong answers appear after the student submits.
        </p>
      </div>
    );
  }
  if (error || !result) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border bg-card p-8 text-center text-muted-foreground" data-testid="attempt-result-unavailable">
        Results are not ready for this attempt yet.
      </div>
    );
  }
  const tutorNotes = notes ?? result.tutorNotes ?? "";
  const formatMath = quizShowsFormattedMath(result.assignmentTitle);
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-20 animate-in fade-in">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link href="/tutor" className="hover:text-primary">Dashboard</Link><ChevronRight className="h-4 w-4" /><span>Submission review</span>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="text-3xl font-bold">{result.assignmentTitle}</h1><p className="mt-1 text-muted-foreground">{result.studentName} · {result.sessionDateTime ? `Meeting ${format(parseISO(result.sessionDateTime), "MMMM d, yyyy")} · ` : ""}Consolidated result · {result.correctCount} / {result.totalCount} correct</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={result.reviewStatus === "reviewed" ? "default" : "outline"}>{result.reviewStatus ?? "new"}</Badge>
          <Button
            size="sm"
            variant={wrongOnly ? "default" : "outline"}
            data-testid="wrong-answers-only-toggle"
            onClick={() => setWrongOnly((current) => !current)}
          >
            {wrongOnly ? "Showing wrong answers only" : "Wrong answers only"}
          </Button>
          {result.sessionId ? (
            <ClearHomeworkButton
              sessionId={result.sessionId}
              assignmentId={result.assignmentId}
              testId={`clear-homework-attempt-${attemptId}`}
              onCleared={() => {
                queryClient.invalidateQueries({ queryKey: getGetAttemptResultQueryKey(attemptId) });
                queryClient.invalidateQueries({ queryKey: ["/api/attempts", attemptId, "wrong-answers"] });
              }}
            />
          ) : null}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-4">
        <Card><CardContent className="p-5"><div className="text-sm text-muted-foreground">Score</div><div className="text-3xl font-bold">{Math.round(result.score)}%</div></CardContent></Card>
        <Card><CardContent className="p-5"><div className="text-sm text-muted-foreground">Active time</div><div className="text-3xl font-bold">{Math.floor(result.activeSeconds / 60)}m</div></CardContent></Card>
        <Card><CardContent className="p-5"><div className="text-sm text-muted-foreground">Mistakes</div><div className="text-3xl font-bold">{result.items.filter((item) => !item.correct).length}</div></CardContent></Card>
        <Card><CardContent className="p-5"><div className="text-sm text-muted-foreground">Analysis</div><div className="mt-1 font-semibold">{result.analysis.label}</div></CardContent></Card>
      </div>
      <Card className="border-primary/20">
        <CardHeader><CardTitle>Session brief</CardTitle></CardHeader>
        <CardContent>
          <TutorAnalysisBrief
            analysisPreview={result.analysis.feedback}
            sessionOpener={result.analysis.sessionOpener}
            skipRehash={result.analysis.skipRehash}
            sectionBreakdown={result.analysis.sectionBreakdown}
            missClusters={result.analysis.missClusters}
            nextFocus={result.analysis.nextFocus}
          />
        </CardContent>
      </Card>
      <div className="grid gap-6 md:grid-cols-2">
        <Card><CardHeader><CardTitle>Strengths</CardTitle></CardHeader><CardContent><ul className="space-y-2 text-sm">{result.analysis.strengths.map((item) => <li key={item}>✓ {item}</li>)}</ul></CardContent></Card>
        <Card><CardHeader><CardTitle>Recommended next focus</CardTitle></CardHeader><CardContent><ul className="space-y-2 text-sm">{result.analysis.nextFocus.map((item) => <li key={item}>→ {item}</li>)}</ul></CardContent></Card>
      </div>
      <Card className="border-amber-200 dark:border-amber-900"><CardHeader><CardTitle>Mistake patterns</CardTitle></CardHeader><CardContent><ul className="space-y-2 text-sm">{result.analysis.mistakePatterns.map((item) => <li key={item}>• {item}</li>)}</ul></CardContent></Card>
      <Card><CardHeader><CardTitle>Private tutor notes</CardTitle></CardHeader><CardContent className="space-y-3"><Textarea value={tutorNotes} onChange={(event) => setNotes(event.target.value)} placeholder="Record what to revisit in the next session…" className="min-h-28" /><div className="flex flex-wrap gap-2"><Button onClick={() => updateReview.mutate({ attemptId, data: { reviewStatus: "in_review", tutorNotes } }, { onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetAttemptResultQueryKey(attemptId) }); queryClient.invalidateQueries({ queryKey: getListReviewSubmissionsQueryKey() }); } })} disabled={updateReview.isPending}><Save className="mr-2 h-4 w-4" /> Save notes</Button><Button variant="outline" onClick={() => updateReview.mutate({ attemptId, data: { reviewStatus: "reviewed", tutorNotes } }, { onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetAttemptResultQueryKey(attemptId) }); queryClient.invalidateQueries({ queryKey: getListReviewSubmissionsQueryKey() }); } })} disabled={updateReview.isPending}>Mark reviewed</Button></div></CardContent></Card>
      <div>
        <h2 className="mb-3 text-xl font-bold">
          {wrongOnly ? "Wrong answers only" : "Question-by-question review"}
        </h2>
        <p className="mb-3 text-sm text-muted-foreground" data-testid="wrong-answers-only-summary">
          {wrongOnly
            ? `${visibleItems.length} miss${visibleItems.length === 1 ? "" : "es"} from this homework attempt.`
            : `${result.items.filter((item) => !item.correct).length} miss${result.items.filter((item) => !item.correct).length === 1 ? "" : "es"} available to practice.`}
        </p>
        <div className="space-y-3">
          {visibleItems.map((item, index) => (
            <Card key={item.questionId} className={item.correct ? "border-emerald-200" : "border-amber-200"} data-testid={`attempt-item-${item.questionId}`}>
              <CardContent className="space-y-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex gap-3">
                    <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${item.correct ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>{index + 1}</div>
                    <div>
                      <Badge variant="outline">{item.skill}</Badge>
                      <p className="mt-2 font-medium">
                        {formatMath ? <QuizMathText text={item.prompt} /> : item.prompt}
                      </p>
                    </div>
                  </div>
                  {item.correct ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <CircleAlert className="h-5 w-5 text-amber-600" />}
                </div>
                <div className="grid gap-2 text-sm sm:grid-cols-2">
                  <div className="rounded-lg bg-muted/50 p-3"><span className="text-muted-foreground">Student:</span> {formatMath ? <QuizMathText text={answerText(item.finalAnswer, item.choices, true)} /> : answerText(item.finalAnswer, item.choices, false)}</div>
                  <div className="rounded-lg bg-primary/5 p-3"><span className="text-muted-foreground">Correct:</span> {formatMath ? <QuizMathText text={answerText(item.correctAnswer, item.choices, true)} /> : answerText(item.correctAnswer, item.choices, false)}</div>
                </div>
                <AttemptItemNote item={item} />
                {item.prediction && <p className="text-xs text-muted-foreground">Prediction first: {item.prediction}</p>}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}