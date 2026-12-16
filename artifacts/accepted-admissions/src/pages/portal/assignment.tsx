import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearch } from "wouter";
import {
  getGetAssignmentQueryKey,
  getGetAttemptQueryKey,
  getGetAttemptResultQueryKey,
  getGetDashboardQueryKey,
  getGetSessionQueryKey,
  useGetAssignment,
  useGetAttempt,
  useGetAttemptResult,
  useGetCurrentUser,
  useGetSession,
  usePauseAttempt,
  useResumeAttempt,
  useSaveAttemptResponse,
  useStartAttempt,
  useSubmitAttempt,
  customFetch,
  type AssignmentQuestion,
  type AttemptResponse,
  type AttemptResult,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { PreworkDeadlineNote } from "@/components/prework-deadline-note";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { QuizContent } from "@/components/quiz-content";
import { QuizMathText } from "@/components/quiz-math-text";
import { formatQuizClock, SOFT_TIMER_NOTE, tickQuizSeconds } from "@/lib/quiz-soft-timer";
import {
  BookOpen,
  BookmarkPlus,
  Brain,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Pause,
  Play,
  Timer,
} from "lucide-react";
import { isUnfinishedHomeworkClientCopy, studentFacingCopy } from "@/lib/quiz-content";
import { optionalClientTimezone } from "@/lib/session-display";
import { studentPreworkDeadlineCopy } from "@/lib/student-prework-deadline";
import { sessionCalendarDayIsPast } from "@/lib/student-quiz-list";
import {
  COLLABORATIVE_PRACTICE_COPY,
  EMPTY_SUBMIT_MESSAGE,
  isAttemptUuid,
  isBrokenEmptyClientAttempt,
  IN_SESSION_PARTIAL_SUBMIT_COPY,
  IN_SESSION_PER_QUESTION_FEEDBACK_COPY,
  IN_SESSION_PRACTICE_CHECK_COPY,
  answeredQuestionCount,
  allowsInSessionPerQuestionFeedback,
  canSubmitStudentAttempt,
  formatUnansweredQuestionList,
  isAnsweredValue,
  markedQuestionNumbers,
  questionNavAriaLabel,
  referenceSheetImageUrl,
  unansweredQuestionNumbers,
  isCollaborativeSessionPractice,
  isInSessionHomeworkCompletion,
  inactiveAttemptSaveRecovery,
  recoveredStatusAfterServerChange,
  isQuestionFeedbackRevealed,
  RESPONSES_ONLY_WHILE_ACTIVE,
  shouldAutoSubmitOnExpiry,
  shouldRequestAttemptResult,
  studentSeesFinishedResult,
  studentSeesPredictionStep,
  normalizeQuestionIndex,
  QUIZ_PAUSE_EXIT_LABEL,
  quizResponsesForPause,
  quizTimerLeaveAction,
  wantsResumeAttempt,
} from "@/lib/student-attempt-ui";
import { FREE_RESPONSE_FORMAT_HINT, quizShowsFormattedMath } from "@/lib/quiz-math";
import {
  displayAnswerLabel,
  formatStudentChoiceText,
  formatStudentStemText,
  figurePrimaryChoices,
  hasCompleteLetterChoiceText,
  hasCompleteWrittenLetterChoices,
  isFigurePrimaryQuestion,
  isStudentAnswerableQuizQuestion,
  isStudentReadableChoiceText,
  isIeltsListeningQuizItem,
  shouldHideMismatchedQuizFigures,
  shouldHideQuizOcrStem,
  isAuthoredGridInQuestion,
  shouldShowQuizChoices,
} from "@/lib/quiz-figure-primary";
import { quizAudioFromText, splitQuizRichText } from "@/lib/quiz-rich-text";
import {
  quizMathRepairScope,
  repairMichelleQuizMathText,
  repairMichelleQuizQuestionFields,
} from "@/lib/stacked-math-notation";
import { splitWrittenFeedback, writtenQuestionNote } from "@/lib/written-quiz-feedback";

/**
 * One listening recording for the current question. Rendered at a stable spot and keyed by
 * src, so moving between questions of the same part keeps the audio playing.
 */
function ListeningAudioPlayer({
  src,
  label,
  tone = "default",
}: {
  src: string;
  label: string;
  tone?: "default" | "ink";
}) {
  return (
    <div
      className={`rounded-xl border p-4 ${tone === "ink" ? "border-white/25 bg-white/10 text-white" : "bg-muted/30"}`}
      data-testid="listening-audio"
    >
      <p className="text-sm font-semibold">{label}</p>
      <p className={`mt-1 text-xs ${tone === "ink" ? "text-white/70" : "text-muted-foreground"}`}>
        In the real test you hear each recording once. For exam practice, press play once and answer as you
        listen. The recording keeps playing while you move between its questions.
      </p>
      <audio controls preload="metadata" src={src} className="mt-3 w-full">
        Your browser cannot play this recording.
      </audio>
    </div>
  );
}

const QUIZ_FIGURE_CLASS =
  "my-3 h-auto max-h-[min(44rem,85vh)] w-auto max-w-full object-contain rounded-md bg-white";

function QuizZoomImage({
  src,
  alt,
  className,
  sticky = false,
}: {
  src: string;
  alt: string;
  className?: string;
  sticky?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`${sticky ? "sticky top-2 z-20 bg-background " : ""}block max-w-full cursor-zoom-in p-0 text-left`}
        onClick={() => setOpen(true)}
        aria-label={`Enlarge figure: ${alt}`}
        data-testid={sticky ? "quiz-figure-sticky" : "quiz-figure-zoom"}
      >
        <img src={src} alt={alt} className={className ?? QUIZ_FIGURE_CLASS} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[92vh] max-w-[min(96vw,72rem)] overflow-auto p-3 sm:p-4"
          data-testid="quiz-figure-zoom-dialog"
        >
          <DialogTitle className="sr-only">{alt}</DialogTitle>
          <img src={src} alt={alt} className="mx-auto h-auto max-h-[85vh] w-full object-contain bg-white" />
        </DialogContent>
      </Dialog>
    </>
  );
}

function firstQuizFigure(text: string | null | undefined): { src: string; alt: string } | null {
  const image = splitQuizRichText(text).find((part) => part.type === "image");
  return image && image.type === "image" ? { src: image.src, alt: image.alt } : null;
}

/** "Part 2 recording" → "part-2". Listening sections are keyed by this, not by the audio URL alone. */
function listeningSectionKey(label: string | null | undefined): string | null {
  const match = /\bpart\s*(\d+)\b/i.exec(label ?? "");
  return match ? `part-${match[1]}` : null;
}

/**
 * Map for a Part 2 question that has no figure of its own. Derived from the
 * current assignment's questions in that same section, so a different quiz
 * cannot keep the previous map.
 */
function carriedPart2Figure(
  questions: readonly AssignmentQuestion[],
  question: AssignmentQuestion,
): { src: string; alt: string } | null {
  const audio = quizAudioFromText(question.stimulus) ?? quizAudioFromText(question.prompt);
  const section = listeningSectionKey(audio?.label);
  if (!audio || section !== "part-2") return null;
  if (firstQuizFigure(question.stimulus) ?? firstQuizFigure(question.prompt)) return null;
  for (const item of questions) {
    if (item.id === question.id) continue;
    const itemAudio = quizAudioFromText(item.stimulus) ?? quizAudioFromText(item.prompt);
    if (listeningSectionKey(itemAudio?.label) !== section) continue;
    const figure = firstQuizFigure(item.stimulus) ?? firstQuizFigure(item.prompt);
    if (figure) return figure;
  }
  return null;
}

function QuizRichText({
  text,
  className,
  imageClassName,
  hideGarbledText,
  hideImages,
  hideAudio,
  formatMath = false,
  pinFigures = false,
  zoomFigures = false,
}: {
  text: string | null | undefined;
  className?: string;
  imageClassName?: string;
  hideGarbledText?: boolean;
  hideImages?: boolean;
  hideAudio?: boolean;
  formatMath?: boolean;
  /** Keep a listening map on screen while the student scrolls to the questions. */
  pinFigures?: boolean;
  /** Click-to-zoom is only for IELTS Listening figures. SAT images stay plain. */
  zoomFigures?: boolean;
}) {
  if (!text) return null;
  const parts = splitQuizRichText(formatStudentStemText(text), { hideGarbledText, hideImages, hideAudio });
  if (parts.length === 0) return null;
  return (
    <div
      className={`min-w-0 max-w-full ${pinFigures ? "overflow-visible" : "overflow-x-auto overflow-y-visible"} ${className ?? ""}`}
      data-testid="quiz-rich-text"
    >
      {parts.map((part, index) =>
        part.type === "audio" ? (
          <div key={`${part.src}-${index}`} className="my-3" data-testid="quiz-audio">
            <p className="text-sm font-medium">{part.label}</p>
            <audio controls preload="none" src={part.src} className="mt-2 w-full" />
          </div>
        ) : part.type === "image" ? (
          zoomFigures ? (
            <QuizZoomImage
              key={`${part.src}-${index}`}
              src={part.src}
              alt={part.alt}
              sticky={pinFigures}
              className={imageClassName ?? QUIZ_FIGURE_CLASS}
            />
          ) : (
            <img
              key={`${part.src}-${index}`}
              src={part.src}
              alt={part.alt}
              className={imageClassName ?? QUIZ_FIGURE_CLASS}
            />
          )
        ) : part.type === "table" ? (
          <div key={`table-${index}`} className="my-3 max-w-full overflow-x-auto" data-testid="quiz-data-table">
            <table className="min-w-[12rem] border-collapse text-sm">
              <thead>
                <tr>
                  {part.headers.map((header) => (
                    <th key={header} className="border border-border bg-muted/50 px-3 py-2 text-left font-medium">
                      {formatMath ? <QuizMathText text={header} cell /> : header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {part.rows.map((row, rowIndex) => (
                  <tr key={`row-${rowIndex}`}>
                    {row.map((cell, cellIndex) => (
                      <td key={`${rowIndex}-${cellIndex}`} className="border border-border px-3 py-2">
                        {formatMath ? <QuizMathText text={cell} cell /> : cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : part.preformatted ? (
          <pre
            key={`text-${index}`}
            className="min-w-0 overflow-x-auto whitespace-pre-wrap break-words leading-relaxed"
          >
            {formatMath ? <QuizMathText text={part.value} /> : part.value}
          </pre>
        ) : (
          <p key={`text-${index}`} className="max-w-full whitespace-pre-wrap break-words leading-relaxed">
            {formatMath ? <QuizMathText text={part.value} /> : part.value}
          </p>
        ),
      )}
    </div>
  );
}

const IELTS_WRITTEN_ANSWER_HINT =
  "Follow the word limit in the instructions. Spelling counts; capital letters do not. For a letter answer, type just the letter.";

function formatTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, "0")}`;
}

function answerText(
  answer: string | null | undefined,
  choices: Array<{ id: string; label: string; text: string }> | undefined,
) {
  return displayAnswerLabel(answer, choices);
}

function WrittenFeedbackLetter({ feedback, label }: { feedback: string; label: string }) {
  const { intro, mistakePatterns } = splitWrittenFeedback(feedback);
  return (
    <div className="rounded-xl border bg-muted/30 p-4" data-testid="written-feedback">
      <div className="mb-2 flex items-center gap-2 font-semibold">
        <Brain className="h-4 w-4 text-accent" /> Feedback
      </div>
      {intro.length > 0 ? (
        <div className="space-y-3 text-sm leading-relaxed text-foreground">
          {intro.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
        </div>
      ) : null}
      {mistakePatterns.length > 0 ? (
        <div className="mt-4 space-y-3" data-testid="mistake-patterns">
          <h3 className="text-sm font-semibold">Mistake patterns</h3>
          <div className="space-y-3 text-sm leading-relaxed text-foreground">
            {mistakePatterns.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>
        </div>
      ) : null}
      <Badge variant="outline" className="mt-3">
        {label} · shared with your tutor
      </Badge>
    </div>
  );
}

function ResultView({ result }: { result: AttemptResult }) {
  const repairStackedMath = quizMathRepairScope({
    clientName: result.studentName,
    assignmentTitle: result.assignmentTitle,
  });
  const reviewItems = result.items.map((item) =>
    repairMichelleQuizQuestionFields(item, repairStackedMath),
  );
  const correctPercent = result.totalCount
    ? Math.round((result.correctCount / result.totalCount) * 100)
    : 0;
  const estimated = result.estimatedSatScore;
  const nonSatQuiz = /ielts|\benglish\b/i.test(result.assignmentTitle);
  const showEstimated =
    !nonSatQuiz &&
    (result.homeworkKind === "diagnostic" || result.scoreReporting === "estimated_diagnostic") &&
    estimated?.rangeLow != null &&
    estimated.rangeHigh != null;
  const formatMath = quizShowsFormattedMath(result.assignmentTitle);
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-20 animate-in fade-in">
      <Link href="/portal" className="text-sm text-muted-foreground hover:text-primary">
        ← Back to Dashboard
      </Link>
      <Card className="overflow-hidden border-primary/20 shadow-lg">
        <div className="bg-brand-ink p-8 text-white">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <Badge className="mb-3 border-0 bg-white/20 text-white">
                {result.status === "expired" ? "Time expired" : "Submitted"}
              </Badge>
              <h1 className="text-3xl font-bold">
                {nonSatQuiz
                  ? "English result"
                  : result.homeworkKind === "diagnostic"
                    ? "Diagnostic result"
                    : result.homeworkKind === "routine"
                      ? "Pre-work result"
                      : "Your SAT result"}
              </h1>
              <p className="mt-2 text-white/80">
                {result.correctCount} of {result.totalCount} correct · {formatTime(result.activeSeconds)}{" "}
                active
              </p>
              {showEstimated ? (
                <p className="mt-2 text-sm text-white/70">
                  {estimated?.methodology ??
                    "Any projected SAT band is estimated. This is not an official College Board adaptive digital score."}
                </p>
              ) : result.homeworkKind === "routine" ? (
                <p className="mt-2 text-sm text-white/70">
                  Accuracy only — this pre-work set is not an official SAT score.
                </p>
              ) : null}
            </div>
            <div className="rounded-2xl bg-white/15 px-6 py-4 text-center">
              {showEstimated && estimated?.rangeLow != null && estimated.rangeHigh != null ? (
                <>
                  <div className="text-4xl font-bold">
                    {estimated.rangeLow}–{estimated.rangeHigh}
                  </div>
                  <div className="text-sm text-white/75">estimated SAT range</div>
                  <div className="mt-1 text-xs text-white/60">
                    mid ~{estimated.total}
                    {estimated.readingWriting != null ? ` · R&W ~${estimated.readingWriting}` : ""}
                    {estimated.math != null ? ` · Math ~${estimated.math}` : ""}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-5xl font-bold">{Math.round(result.score)}%</div>
                  <div className="text-sm text-white/75">
                    {result.homeworkKind ? "accuracy" : "overall score"}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        <CardContent className="space-y-6 p-6">
          {showEstimated && estimated?.label ? (
            <p className="text-sm text-muted-foreground">{estimated.label}</p>
          ) : null}
          <WrittenFeedbackLetter feedback={result.studentFeedback} label={result.analysis.label} />
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="bg-emerald-50/50 dark:bg-emerald-950/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Strengths</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {result.analysis.strengths.map((item) => (
                    <li key={item}>✓ {item}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
            <Card className="bg-amber-50/50 dark:bg-amber-950/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Next focus</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm">
                  {result.analysis.nextFocus.map((item) => (
                    <li key={item}>→ {item}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
          <div>
            <h2 className="mb-3 text-xl font-bold">Skill breakdown</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {result.breakdown.map((skill) => (
                <div key={skill.skill} className="rounded-xl border p-4">
                  <div className="font-medium">{skill.skill}</div>
                  <div className="mt-1 text-2xl font-bold">{Math.round(skill.accuracy ?? 0)}%</div>
                  <div className="text-xs text-muted-foreground">
                    {skill.correct} / {skill.total} correct
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h2 className="mb-3 text-xl font-bold">Question review</h2>
            <div className="space-y-3">
              {reviewItems.map((item, index) => (
                <Card key={item.questionId} className={item.correct ? "border-emerald-200" : "border-amber-200"}>
                  <CardContent className="space-y-3 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex gap-3">
                        <div
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${item.correct ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}
                        >
                          {index + 1}
                        </div>
                        <div>
                          <Badge variant="outline">{item.skill}</Badge>
                          {item.stimulus ? (
                            <QuizRichText
                              text={item.stimulus}
                              className="mt-2 text-sm text-muted-foreground"
                              hideGarbledText={item.presentation === "figure_primary"}
                              hideImages={shouldHideMismatchedQuizFigures({
                                presentation: item.presentation,
                                prompt: item.prompt,
                                stimulus: item.stimulus,
                                choices: item.choices,
                                questionType: item.questionType ?? "multiple_choice",
                                curated: item.curated,
                                subject: item.subject,
                                domain: item.domain,
                                skill: item.skill,
                                assignmentTitle: result.assignmentTitle,
                              })}
                              zoomFigures={isIeltsListeningQuizItem({
                                subject: item.subject,
                                domain: item.domain,
                                skill: item.skill,
                                assignmentTitle: result.assignmentTitle,
                              })}
                              formatMath={formatMath}
                            />
                          ) : null}
                          {item.presentation === "figure_primary" && !item.prompt ? null : (
                            <QuizRichText
                              text={item.prompt}
                              className="mt-2 font-medium"
                              hideGarbledText={item.presentation === "figure_primary"}
                              formatMath={formatMath}
                            />
                          )}
                        </div>
                      </div>
                      {item.correct ? (
                        <CheckCircle className="h-5 w-5 text-emerald-600" />
                      ) : (
                        <CircleAlert className="h-5 w-5 text-amber-600" />
                      )}
                    </div>
                    <div className="grid gap-2 text-sm sm:grid-cols-2">
                      <div className="rounded-lg bg-muted/50 p-3">
                        <span className="text-muted-foreground">Your answer:</span>{" "}
                        {formatMath ? (
                          <QuizMathText text={answerText(item.finalAnswer, item.choices)} />
                        ) : (
                          answerText(item.finalAnswer, item.choices)
                        )}
                      </div>
                      <div className="rounded-lg bg-primary/5 p-3">
                        <span className="text-muted-foreground">Correct answer:</span>{" "}
                        {formatMath ? (
                          <QuizMathText text={answerText(item.correctAnswer, item.choices)} />
                        ) : (
                          answerText(item.correctAnswer, item.choices)
                        )}
                      </div>
                    </div>
                    <QuestionWrittenNote item={item} formatMath={formatMath} />
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {correctPercent}% of questions were correct. Your tutor can use this result to plan the next
            session.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function QuestionWrittenNote({
  item,
  formatMath = false,
}: {
  formatMath?: boolean;
  item: {
    correct: boolean;
    skill?: string | null;
    domain?: string | null;
    subject?: string | null;
    prompt?: string | null;
    explanation?: string | null;
    finalAnswer?: string | null;
  };
}) {
  const note = writtenQuestionNote(item);
  return (
    <div className="text-sm leading-relaxed text-foreground" data-testid="written-item-note">
      <span className="font-medium">{note.source === "explanation" ? "Why:" : "Note:"}</span>{" "}
      {note.source === "explanation" ? (
        formatMath ? (
          <QuizMathText text={note.text} className="mt-1 inline-block" />
        ) : (
          <QuizContent text={note.text} className="mt-1 inline-block" />
        )
      ) : (
        note.text
      )}
    </div>
  );
}

function InSessionQuestionFeedback({
  correct,
  studentAnswer,
  correctAnswer,
  explanation,
  choices,
  skill,
  prompt,
  tone = "default",
  formatMath = false,
}: {
  correct?: boolean | null;
  studentAnswer?: string | null;
  correctAnswer?: string | null;
  explanation?: string | null;
  choices?: Array<{ id: string; label: string; text: string }>;
  skill?: string | null;
  prompt?: string | null;
  tone?: "default" | "ink";
  formatMath?: boolean;
}) {
  const ink = tone === "ink";
  const note = writtenQuestionNote({
    correct: correct === true,
    skill,
    prompt,
    explanation,
    finalAnswer: studentAnswer,
  });
  return (
    <div
      className={`mt-4 space-y-3 rounded-xl p-4 ${
        ink
          ? correct
            ? "bg-emerald-500/20 text-white"
            : "bg-amber-400/20 text-white"
          : correct
            ? "border border-emerald-200 bg-emerald-50/80"
            : "border border-amber-200 bg-amber-50/80"
      }`}
      data-testid="question-feedback"
    >
      <div className="flex items-center gap-2 font-semibold">
        {correct ? (
          <CheckCircle className={`h-5 w-5 ${ink ? "text-emerald-200" : "text-emerald-600"}`} />
        ) : (
          <CircleAlert className={`h-5 w-5 ${ink ? "text-amber-200" : "text-amber-600"}`} />
        )}
        {correct ? "Correct" : "Incorrect"}
      </div>
      <div className={`grid gap-2 text-sm ${ink ? "text-white/90" : ""} sm:grid-cols-2`}>
        <div className={ink ? "rounded-lg bg-white/10 p-3" : "rounded-lg bg-background/70 p-3"}>
          <span className={ink ? "text-white/70" : "text-muted-foreground"}>Your answer:</span>{" "}
          {formatMath ? (
            <QuizMathText text={answerText(studentAnswer, choices)} />
          ) : (
            answerText(studentAnswer, choices)
          )}
        </div>
        <div className={ink ? "rounded-lg bg-white/10 p-3" : "rounded-lg bg-background/70 p-3"}>
          <span className={ink ? "text-white/70" : "text-muted-foreground"}>Correct answer:</span>{" "}
          {formatMath ? (
            <QuizMathText text={answerText(correctAnswer, choices)} />
          ) : (
            answerText(correctAnswer, choices)
          )}
        </div>
      </div>
      <p
        className={`text-sm leading-relaxed ${ink ? "text-white/85" : "text-foreground"}`}
        data-testid="written-item-note"
      >
        <span className={ink ? "font-medium text-white" : "font-medium"}>{note.source === "explanation" ? "Why:" : "Note:"}</span>{" "}
        {note.source === "explanation" && formatMath ? <QuizMathText text={note.text} /> : note.text}
      </p>
    </div>
  );
}

function choiceImageSrc(value: string | null | undefined): string | null {
  const src = value?.trim() ?? "";
  if (src.startsWith("/media/") || /^https:\/\//i.test(src)) return src;
  return null;
}

function AnswerChoices({
  question,
  selected,
  eliminatedChoiceIds,
  disabled,
  onSelect,
  onToggleEliminate,
  tone = "default",
  formatMath = false,
}: {
  question: AssignmentQuestion;
  selected?: string;
  eliminatedChoiceIds?: string[];
  disabled?: boolean;
  onSelect: (value: string) => void;
  onToggleEliminate?: (choiceId: string) => void;
  tone?: "default" | "ink";
  formatMath?: boolean;
}) {
  const ink = tone === "ink";
  const curated = question.curated === true;
  const figurePrimary = isFigurePrimaryQuestion(question);
  const rawChoices = figurePrimary ? figurePrimaryChoices(question) : question.choices;
  const choices = (rawChoices ?? [])
    .map((choice) => ({ ...choice, text: formatStudentChoiceText(choice.text) }))
    .filter((choice) => {
      if (choiceImageSrc(choice.image)) return true;
      return curated ? Boolean(choice.text.trim()) : isStudentReadableChoiceText(choice.text);
    });
  if (isAuthoredGridInQuestion(question)) {
    const ieltsWritten = /\bielts\b/i.test(question.subject ?? "");
    return (
      <label className={`block space-y-2 ${ink ? "text-white" : ""}`} data-testid="grid-in-answer">
        <span className="text-lg font-semibold">{ink ? "Enter the answer together" : "Your answer"}</span>
        <input
          type="text"
          value={selected ?? ""}
          disabled={disabled}
          placeholder={ieltsWritten ? "Type your answer" : "Type a number or expression"}
          onChange={(event) => onSelect(event.target.value)}
          className={`h-12 w-full rounded-xl border px-4 text-base ${
            ink
              ? "border-white/30 bg-white/10 text-white placeholder:text-white/50"
              : "border-border bg-background"
          }`}
        />
        <span className={`text-sm ${ink ? "text-white/70" : "text-muted-foreground"}`} data-testid="grid-in-format-hint">
          {ieltsWritten ? IELTS_WRITTEN_ANSWER_HINT : FREE_RESPONSE_FORMAT_HINT}
        </span>
      </label>
    );
  }
  const showChoices = curated
    ? hasCompleteWrittenLetterChoices(choices)
    : shouldShowQuizChoices({ ...question, choices }) && hasCompleteLetterChoiceText(choices);
  if (showChoices) {
    return (
      <div className="min-w-0 max-w-full space-y-3 overflow-visible" data-testid="answer-choices">
        <h3 className={`text-lg font-semibold ${ink ? "text-white" : ""}`}>
          {ink ? "Choose together" : "Select your answer"}
        </h3>
        {choices.map((choice) => {
          const isSelected = selected === choice.id;
          const eliminated = (eliminatedChoiceIds ?? []).includes(choice.id);
          const image = choiceImageSrc(choice.image);
          return (
            <div key={choice.id} className="flex min-w-0 items-stretch gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={() => onSelect(choice.id)}
                data-testid="quiz-answer-choice"
                data-eliminated={eliminated ? "true" : "false"}
                className={`flex w-full min-w-0 max-w-full items-start gap-4 overflow-visible rounded-xl border-2 p-4 text-left transition-all ${
                  ink
                    ? isSelected
                      ? "border-white bg-white/15 text-white shadow-sm"
                      : "border-white/25 text-white hover:border-white/60 hover:bg-white/10"
                    : isSelected
                      ? "border-primary bg-primary/5 shadow-sm"
                      : "border-border hover:border-primary/40 hover:bg-muted/50"
                } ${eliminated ? "opacity-60" : ""} ${disabled ? "cursor-default" : ""}`}
              >
                <div
                  className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-medium ${
                    ink
                      ? isSelected
                        ? "bg-white text-foreground"
                        : "bg-white/15 text-white"
                      : isSelected
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                  }`}
                >
                  {choice.label}
                  {eliminated ? (
                    <span className="absolute inset-0 flex items-center justify-center text-lg leading-none" aria-hidden>
                      /
                    </span>
                  ) : null}
                </div>
                <div className={`min-w-0 max-w-full flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${eliminated ? "line-through" : ""}`}>
                  {image || !choice.text.trim() ? null : formatMath ? <QuizMathText text={choice.text} /> : choice.text}
                  {image ? (
                    <img
                      src={image}
                      alt={`Choice ${choice.label}`}
                      data-testid={`choice-image-${choice.id}`}
                      className={`h-auto max-h-56 w-auto max-w-full rounded-md bg-white object-contain ${eliminated ? "opacity-40" : ""}`}
                    />
                  ) : null}
                </div>
              </button>
              {onToggleEliminate && !disabled ? (
                <button
                  type="button"
                  className={`flex w-11 shrink-0 items-center justify-center rounded-xl border text-sm font-semibold ${
                    eliminated ? "border-foreground/40 line-through text-muted-foreground" : "border-border text-muted-foreground hover:border-foreground/40"
                  }`}
                  aria-pressed={eliminated}
                  aria-label={eliminated ? `Restore choice ${choice.label}` : `Eliminate choice ${choice.label}`}
                  data-testid={`eliminate-choice-${choice.id}`}
                  onClick={() => onToggleEliminate(choice.id)}
                >
                  {choice.label}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }
  return null;
}

function UnansweredSubmitConfirm({
  open,
  numbers,
  markedNumbers = [],
  onOpenChange,
  onGoToQuestion,
  onConfirm,
}: {
  open: boolean;
  numbers: number[];
  markedNumbers?: number[];
  onOpenChange: (open: boolean) => void;
  onGoToQuestion: (index: number) => void;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent data-testid="unanswered-submit-confirm">
        <AlertDialogHeader>
          <AlertDialogTitle>Unanswered questions</AlertDialogTitle>
          <AlertDialogDescription>
            You have not answered {formatUnansweredQuestionList(numbers)}. Submit anyway, or go back and finish them first.
            {markedNumbers.length > 0 ? ` Marked for review: ${markedNumbers.join(", ")}.` : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex flex-wrap gap-2">
          {numbers.map((number) => (
            <Button
              key={number}
              type="button"
              size="sm"
              variant="outline"
              data-testid={`go-to-unanswered-${number}`}
              onClick={() => onGoToQuestion(number - 1)}
            >
              Go to question {number}
            </Button>
          ))}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="cancel-unanswered-submit">Go back</AlertDialogCancel>
          <AlertDialogAction
            data-testid="confirm-submit-unanswered"
            onClick={(event) => {
              event.preventDefault();
              onConfirm();
            }}
          >
            Submit anyway
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function PortalAssignment() {
  const { assignmentId } = useParams<{ assignmentId: string }>();
  const search = useSearch();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { data: currentUser } = useGetCurrentUser();
  const viewer = currentUser?.role === "viewer";
  const { data: assignment, isLoading: loadingAssignment, isError: assignmentError } = useGetAssignment(assignmentId, {
    query: { enabled: Boolean(assignmentId), queryKey: getGetAssignmentQueryKey(assignmentId) },
  });
  const clientTimezone = optionalClientTimezone(
    currentUser?.viewingAs?.timezone ?? currentUser?.timezone,
  );
  const preworkSessionId =
    assignment?.deliveryPhase === "during_session" ? "" : (assignment?.sessionId ?? "");
  const linkedSessionQuery = useGetSession(preworkSessionId, {
    query: {
      enabled: preworkSessionId.length > 0,
      queryKey: getGetSessionQueryKey(preworkSessionId || "none"),
    },
  });
  const deadlineReady = preworkSessionId.length === 0 || linkedSessionQuery.isFetched;
  const preworkDeadline =
    assignment && deadlineReady
      ? studentPreworkDeadlineCopy({
          assignment,
          session: linkedSessionQuery.data,
          pastSessionDay: linkedSessionQuery.data
            ? sessionCalendarDayIsPast(linkedSessionQuery.data, new Date(), clientTimezone)
            : false,
          clientTimezone,
        })
      : null;
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const {
    data: attempt,
    isLoading: loadingAttempt,
    refetch: refetchAttempt,
  } = useGetAttempt(attemptId ?? "", {
    query: {
      enabled: Boolean(attemptId),
      queryKey: getGetAttemptQueryKey(attemptId ?? ""),
      refetchInterval: 5000,
    },
  });
  const [recoveredStatus, setRecoveredStatus] = useState<string | null>(null);
  const resultAttemptId = isAttemptUuid(attemptId) ? attemptId : "";
  // The second argument is the wrongAnswersOnly query. Hook options, including
  // enabled, are the third argument. Passing them second fetches /attempts/result
  // with the id missing whenever attemptId is still empty.
  const attemptStatus = recoveredStatus ?? attempt?.status;
  const resultQuery = useGetAttemptResult(resultAttemptId, undefined, {
    query: {
      enabled: shouldRequestAttemptResult(attemptId, attemptStatus),
      queryKey: getGetAttemptResultQueryKey(resultAttemptId || "pending"),
    },
  });
  const startAttempt = useStartAttempt();
  const pauseAttempt = usePauseAttempt();
  const resumeAttempt = useResumeAttempt();
  const submitAttempt = useSubmitAttempt();
  const saveResponse = useSaveAttemptResponse();
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [localResponses, setLocalResponses] = useState<
    Record<
      string,
      {
        prediction?: string;
        finalAnswer?: string;
        locked?: boolean;
        flagged?: boolean;
        eliminatedChoiceIds?: string[];
        revealed?: boolean;
        correct?: boolean | null;
        correctAnswer?: string | null;
        explanation?: string | null;
      }
    >
  >({});
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [unansweredSubmitOpen, setUnansweredSubmitOpen] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<"incorrect" | "bug" | "other">("bug");
  const [reportNote, setReportNote] = useState("");
  const [reportError, setReportError] = useState<{ questionId: string; message: string } | null>(null);
  const [reportPending, setReportPending] = useState(false);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [reportedQuestionIds, setReportedQuestionIds] = useState<Set<string>>(new Set());
  const expirySubmitted = useRef(false);
  const restoredAttemptId = useRef<string | null>(null);
  const autoResumed = useRef(false);
  const reopenedEmptyAttempt = useRef(false);
  const intentionalExitRef = useRef(false);
  const autoPausedRef = useRef(false);
  const [autoPaused, setAutoPaused] = useState(false);
  const [surfacePaused, setSurfacePaused] = useState(false);
  const resumeInPlaceRef = useRef<() => void>(() => {});
  const recoverInactiveSaveRef = useRef<(message: string | undefined) => void>(() => {});
  const refetchAttemptRef = useRef(refetchAttempt);
  refetchAttemptRef.current = refetchAttempt;
  const leaveRef = useRef({
    status: undefined as string | undefined,
    viewer: false,
    attemptId: null as string | null,
    currentQuestionIndex: 0,
    responses: {} as typeof localResponses,
  });
  const serverStatusRef = useRef<string | null | undefined>(attempt?.status);
  useEffect(() => {
    const previous = serverStatusRef.current;
    const next = attempt?.status;
    serverStatusRef.current = next;
    const recovered = recoveredStatusAfterServerChange({
      recoveredStatus,
      previousServerStatus: previous,
      serverStatus: next,
    });
    if (recovered === recoveredStatus) return;
    setRecoveredStatus(null);
    setSurfacePaused(false);
    setAutoPaused(false);
    autoPausedRef.current = false;
    leaveRef.current.status = "active";
  }, [attempt?.status, recoveredStatus]);
  const inSessionHomework = isInSessionHomeworkCompletion({
    deliveryPhase: assignment?.deliveryPhase,
    title: assignment?.title,
  });
  const collaborative = isCollaborativeSessionPractice(
    assignment?.deliveryPhase,
    assignment?.title,
  );
  const untimedInSession = assignment?.deliveryPhase === "during_session";
  const softTimeLimit = !untimedInSession && (assignment?.softTimeLimit === true || attempt?.softTimeLimit === true);
  const perQuestionFeedback = allowsInSessionPerQuestionFeedback({
    deliveryPhase: assignment?.deliveryPhase,
  });

  useEffect(() => {
    if (!attemptId && assignment?.latestAttemptId) setAttemptId(assignment.latestAttemptId);
  }, [assignment?.latestAttemptId, attemptId]);

  const repairStackedMath = quizMathRepairScope({
    clientEmail: currentUser?.email,
    clientName: currentUser?.displayName,
    assignmentTitle: assignment?.title,
  });
  const questions = (assignment?.questions ?? [])
    .filter(isStudentAnswerableQuizQuestion)
    .map((question) => repairMichelleQuizQuestionFields(question, repairStackedMath));
  const questionCount = questions.length;
  if (attempt?.id && questionCount > 0 && restoredAttemptId.current !== attempt.id) {
    restoredAttemptId.current = attempt.id;
    const restoredIndex = normalizeQuestionIndex(attempt.currentQuestionIndex, questionCount);
    if (restoredIndex !== currentQuestionIndex) {
      setCurrentQuestionIndex(restoredIndex);
    }
  }

  useEffect(() => {
    if (autoResumed.current || viewer || !attemptId || attempt?.status !== "paused") return;
    if (!wantsResumeAttempt(search)) return;
    autoResumed.current = true;
    resumeAttempt.mutate(
      { attemptId },
      { onSuccess: (data) => queryClient.setQueryData(getGetAttemptQueryKey(attemptId), data) },
    );
  }, [attempt?.status, attemptId, queryClient, resumeAttempt, search, viewer]);

  const brokenEmptyAttempt = isBrokenEmptyClientAttempt({
    status: attempt?.status,
    hasResult: Boolean(resultQuery.data),
    responses: attempt?.responses,
  });
  useEffect(() => {
    if (reopenedEmptyAttempt.current || viewer || !assignmentId || !brokenEmptyAttempt) return;
    if (questionCount < 1) return;
    reopenedEmptyAttempt.current = true;
    startAttempt.mutate(
      { assignmentId },
      {
        onSuccess: (data) => {
          setAttemptId(data.id);
          queryClient.setQueryData(getGetAttemptQueryKey(data.id), data);
        },
      },
    );
  }, [assignmentId, brokenEmptyAttempt, questionCount, queryClient, startAttempt, viewer]);

  useEffect(() => {
    if (!attempt) return;
    setRemainingSeconds(attempt.remainingSeconds);
    const responseMap: Record<
      string,
      {
        prediction?: string;
        finalAnswer?: string;
        locked?: boolean;
        flagged?: boolean;
        eliminatedChoiceIds?: string[];
        revealed?: boolean;
        correct?: boolean | null;
        correctAnswer?: string | null;
        explanation?: string | null;
      }
    > = {};
    for (const response of attempt.responses) {
      const revealed =
        allowsInSessionPerQuestionFeedback({ deliveryPhase: assignment?.deliveryPhase }) &&
        isQuestionFeedbackRevealed(response);
      responseMap[response.questionId] = {
        prediction: response.prediction ?? "",
        finalAnswer: response.finalAnswer ?? "",
        locked: response.predictionLocked,
        flagged: response.flagged,
        eliminatedChoiceIds: response.eliminatedChoiceIds ?? [],
        revealed,
        correct: revealed ? response.correct : null,
        correctAnswer: revealed ? response.correctAnswer : null,
        explanation: revealed ? response.explanation : null,
      };
    }
    setLocalResponses(responseMap);
  }, [assignment?.deliveryPhase, attempt]);

  useEffect(() => {
    if (untimedInSession || autoPaused || attemptStatus !== "active") return;
    const interval = window.setInterval(
      () => setRemainingSeconds((seconds) => tickQuizSeconds(seconds, softTimeLimit)),
      1000,
    );
    return () => window.clearInterval(interval);
  }, [attemptStatus, autoPaused, softTimeLimit, untimedInSession]);

  useEffect(() => {
    leaveRef.current.status = attempt?.status;
  }, [attempt?.status]);

  leaveRef.current.viewer = viewer;
  leaveRef.current.attemptId = attemptId;
  leaveRef.current.currentQuestionIndex = currentQuestionIndex;
  leaveRef.current.responses = localResponses;

  const pauseMutateRef = useRef(pauseAttempt.mutate);
  const resumeMutateRef = useRef(resumeAttempt.mutate);
  const queryClientRef = useRef(queryClient);
  pauseMutateRef.current = pauseAttempt.mutate;
  resumeMutateRef.current = resumeAttempt.mutate;
  queryClientRef.current = queryClient;
  recoverInactiveSaveRef.current = (message) => {
    if (message !== RESPONSES_ONLY_WHILE_ACTIVE) return;
    const id = leaveRef.current.attemptId;
    if (!id) return;
    void (async () => {
      await queryClientRef.current.invalidateQueries({ queryKey: getGetAttemptQueryKey(id) });
      const refreshed = await refetchAttemptRef.current();
      const status = refreshed.data?.status ?? null;
      const action = inactiveAttemptSaveRecovery({
        errorMessage: message,
        autoPaused: autoPausedRef.current,
        visible: document.visibilityState === "visible",
        attemptStatus: status,
      });
      if (action === "use-active" || status === "active") {
        setRecoveredStatus(null);
        setSurfacePaused(false);
        setAutoPaused(false);
        autoPausedRef.current = false;
        leaveRef.current.status = "active";
        return;
      }
      if (action === "resume") {
        setRecoveredStatus(null);
        resumeInPlaceRef.current();
        return;
      }
      if (status === "paused" || status === "submitted" || status === "expired") {
        setRecoveredStatus(status);
      }
      if (action === "show-paused") {
        leaveRef.current.status = "paused";
        setSurfacePaused(true);
        return;
      }
      if (action === "stay-paused") {
        leaveRef.current.status = "paused";
        return;
      }
      setSurfacePaused(false);
    })();
  };

  useEffect(() => {
    const snapshot = () => ({
      viewer: leaveRef.current.viewer,
      status: leaveRef.current.status,
      intentionalExit: intentionalExitRef.current,
      autoPaused: autoPausedRef.current,
    });
    const sendKeepalivePause = () => {
      if (import.meta.env.MODE === "test") return;
      const id = leaveRef.current.attemptId;
      if (!id) return;
      const payload = JSON.stringify({
        currentQuestionIndex: leaveRef.current.currentQuestionIndex,
        responses: quizResponsesForPause(leaveRef.current.responses),
      });
      const url = `/api/attempts/${encodeURIComponent(id)}/pause`;
      try {
        if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
          const blob = new Blob([payload], { type: "application/json" });
          if (navigator.sendBeacon(url, blob)) return;
        }
      } catch {
        // fetch keepalive below still tries to persist the pause
      }
      void fetch(url, {
        method: "POST",
        body: payload,
        keepalive: true,
        credentials: "include",
        headers: { "content-type": "application/json" },
      }).catch(() => undefined);
    };
    const pauseInPlace = () => {
      const id = leaveRef.current.attemptId;
      if (!id) return;
      autoPausedRef.current = true;
      leaveRef.current.status = "paused";
      setAutoPaused(true);
      pauseMutateRef.current(
        {
          attemptId: id,
          data: {
            currentQuestionIndex: leaveRef.current.currentQuestionIndex,
            responses: quizResponsesForPause(leaveRef.current.responses),
          },
        },
        {
          onSuccess: (data) => {
            if (!autoPausedRef.current) return;
            leaveRef.current.status = data.status;
            queryClientRef.current.setQueryData(getGetAttemptQueryKey(id), data);
          },
        },
      );
    };
    const resumeInPlace = () => {
      const id = leaveRef.current.attemptId;
      if (!id) return;
      autoPausedRef.current = false;
      setRecoveredStatus(null);
      setAutoPaused(false);
      resumeMutateRef.current(
        { attemptId: id },
        {
          onSuccess: (data) => {
            leaveRef.current.status = data.status;
            setSurfacePaused(false);
            queryClientRef.current.setQueryData(getGetAttemptQueryKey(id), data);
          },
        },
      );
    };
    resumeInPlaceRef.current = resumeInPlace;
    const onVisibility = () => {
      const action = quizTimerLeaveAction({
        ...snapshot(),
        event: document.visibilityState === "hidden" ? "hidden" : "visible",
      });
      if (action === "pause") pauseInPlace();
      else if (action === "resume") resumeInPlace();
    };
    const onPageHide = () => {
      const action = quizTimerLeaveAction({ ...snapshot(), event: "pagehide" });
      if (action !== "pause") return;
      intentionalExitRef.current = true;
      leaveRef.current.status = "paused";
      sendKeepalivePause();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      const action = quizTimerLeaveAction({ ...snapshot(), event: "unmount" });
      if (action !== "pause") return;
      intentionalExitRef.current = true;
      leaveRef.current.status = "paused";
      sendKeepalivePause();
    };
  }, []);

  const answeredCount = answeredQuestionCount(localResponses);
  const submitGuard = canSubmitStudentAttempt({
    viewer,
    answeredCount,
    pending: submitAttempt.isPending,
  });

  const submit = useCallback(() => {
    if (!attemptId || expirySubmitted.current) return;
    const guard = canSubmitStudentAttempt({
      viewer,
      answeredCount: answeredQuestionCount(localResponses),
      pending: submitAttempt.isPending,
    });
    if (!guard.ok) {
      if (guard.reason === "empty") setSubmitError(EMPTY_SUBMIT_MESSAGE);
      return;
    }
    expirySubmitted.current = true;
    submitAttempt.mutate(
      { attemptId, data: { confirm: true } },
      {
        onSuccess: () => {
          setSubmitError(null);
          queryClient.invalidateQueries({ queryKey: getGetAttemptQueryKey(attemptId) });
          queryClient.invalidateQueries({ queryKey: getGetAssignmentQueryKey(assignmentId) });
          queryClient.invalidateQueries({ queryKey: getGetAttemptResultQueryKey(attemptId) });
        },
        onError: (error) => {
          expirySubmitted.current = false;
          const message = (error as { data?: { error?: string } } | null)?.data?.error;
          if (message === RESPONSES_ONLY_WHILE_ACTIVE) {
            recoverInactiveSaveRef.current(message);
            return;
          }
          setSubmitError(message || EMPTY_SUBMIT_MESSAGE);
        },
      },
    );
  }, [attemptId, assignmentId, localResponses, queryClient, submitAttempt, viewer]);

  useEffect(() => {
    if (untimedInSession || softTimeLimit) return;
    if (attempt?.status === "active" && remainingSeconds <= 0 && shouldAutoSubmitOnExpiry(answeredCount)) {
      submit();
    }
  }, [answeredCount, attempt?.status, remainingSeconds, softTimeLimit, submit, untimedInSession]);

  const applySavedFeedback = (questionId: string, saved: AttemptResponse) => {
    const revealed = isQuestionFeedbackRevealed(saved);
    setLocalResponses((responses) => ({
      ...responses,
      [questionId]: {
        ...responses[questionId],
        finalAnswer: saved.finalAnswer ?? responses[questionId]?.finalAnswer,
        flagged: saved.flagged,
        eliminatedChoiceIds: saved.eliminatedChoiceIds ?? responses[questionId]?.eliminatedChoiceIds ?? [],
        revealed,
        correct: revealed ? saved.correct : null,
        correctAnswer: revealed ? saved.correctAnswer : null,
        explanation: revealed ? saved.explanation : null,
      },
    }));
  };

  const updateResponse = (
    questionId: string,
    updates: {
      prediction?: string;
      finalAnswer?: string;
      locked?: boolean;
      flagged?: boolean;
      eliminatedChoiceIds?: string[];
    },
    options?: { checkAnswer?: boolean },
  ) => {
    const current = localResponses[questionId] ?? {};
    if (isQuestionFeedbackRevealed(current) && updates.finalAnswer !== undefined) {
      return;
    }
    const next = { ...current, ...updates };
    setLocalResponses((responses) => ({ ...responses, [questionId]: next }));
    setSubmitError(null);
    setCheckError(null);
    if (!attemptId || viewer) return;
    saveResponse.mutate(
      {
        attemptId,
        data: {
          questionId,
          prediction: null,
          lockPrediction: false,
          finalAnswer: next.finalAnswer ?? null,
          flagged: next.flagged,
          eliminatedChoiceIds: next.eliminatedChoiceIds ?? [],
          timeSpentSeconds: 0,
          checkAnswer: options?.checkAnswer,
          currentQuestionIndex,
        },
      },
      {
        onSuccess: (saved) => {
          applySavedFeedback(questionId, saved);
          queryClient.invalidateQueries({ queryKey: getGetAttemptQueryKey(attemptId) });
        },
        onError: (error) => {
          const message = (error as { data?: { error?: string } } | null)?.data?.error;
          if (message === RESPONSES_ONLY_WHILE_ACTIVE) {
            recoverInactiveSaveRef.current(message);
            return;
          }
          if (options?.checkAnswer) {
            setCheckError(message || "Could not check this answer.");
          }
        },
      },
    );
  };

  const checkCurrentAnswer = (questionId: string) => {
    const current = localResponses[questionId] ?? {};
    if (!isAnsweredValue(current.finalAnswer) || isQuestionFeedbackRevealed(current)) return;
    updateResponse(questionId, { finalAnswer: current.finalAnswer }, { checkAnswer: true });
  };

  const persistQuestionIndex = (index: number) => {
    const question = questions[index];
    if (!attemptId || viewer || !question || attempt?.status !== "active") return;
    const current = localResponses[question.id] ?? {};
    saveResponse.mutate(
      {
        attemptId,
        data: {
          questionId: question.id,
          prediction: null,
          lockPrediction: false,
          finalAnswer: current.finalAnswer ?? null,
          flagged: current.flagged,
          eliminatedChoiceIds: current.eliminatedChoiceIds ?? [],
          timeSpentSeconds: 0,
          currentQuestionIndex: index,
        },
      },
      {
        onError: (error) => {
          const message = (error as { data?: { error?: string } } | null)?.data?.error;
          recoverInactiveSaveRef.current(message);
        },
      },
    );
  };

  const goToQuestion = (index: number) => {
    const next = normalizeQuestionIndex(index, questions.length);
    if (next !== currentQuestionIndex) {
      setReportOpen(false);
      setReportNote("");
      setReportError(null);
    }
    setCurrentQuestionIndex(next);
    persistQuestionIndex(next);
  };

  const unansweredNumbers = unansweredQuestionNumbers(questions, localResponses);
  const requestSubmit = () => {
    if (!attemptId || expirySubmitted.current) return;
    const guard = canSubmitStudentAttempt({
      viewer,
      answeredCount: answeredQuestionCount(localResponses),
      pending: submitAttempt.isPending,
    });
    if (!guard.ok) {
      if (guard.reason === "empty") setSubmitError(EMPTY_SUBMIT_MESSAGE);
      return;
    }
    if (unansweredNumbers.length > 0) {
      setUnansweredSubmitOpen(true);
      return;
    }
    submit();
  };

  const refreshSavedQuizLists = () => {
    if (assignmentId) {
      queryClient.invalidateQueries({ queryKey: getGetAssignmentQueryKey(assignmentId) });
    }
    queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
    if (assignment?.sessionId) {
      queryClient.invalidateQueries({ queryKey: getGetSessionQueryKey(assignment.sessionId) });
    }
  };

  const pauseCurrentAttempt = () => {
    if (!attemptId || viewer || attempt?.status !== "active") return;
    intentionalExitRef.current = true;
    pauseAttempt.mutate(
      {
        attemptId,
        data: {
          currentQuestionIndex,
          responses: quizResponsesForPause(localResponses),
        },
      },
      {
        onSuccess: (data) => {
          leaveRef.current.status = data.status;
          refreshSavedQuizLists();
          queryClient.setQueryData(getGetAttemptQueryKey(attemptId), data);
          setLocation("/portal");
        },
      },
    );
  };

  const saveCurrentQuestionForLater = (questionId: string) => {
    const current = localResponses[questionId] ?? {};
    updateResponse(questionId, { flagged: !current.flagged });
  };

  if (loadingAssignment) {
    return (
      <div className="p-8">
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (assignmentError || !assignment) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-10">
        <Link href="/portal" className="text-sm text-muted-foreground hover:text-primary">
          ← Back to Dashboard
        </Link>
        <h2 className="text-2xl font-bold">Quiz could not be opened</h2>
        <p className="text-muted-foreground" data-testid="assignment-open-error">
          This quiz is unavailable or failed to load. Go back and try again — an empty error page
          is not a saved attempt.
        </p>
      </div>
    );
  }
  const referenceUrl = referenceSheetImageUrl(assignment.referenceSheet);
  const markForReview = assignment.markForReview === true;
  const eliminateChoices = assignment.eliminateChoices === true;
  const markedNumbers = markForReview ? markedQuestionNumbers(questions, localResponses) : [];
  const referenceSheet = referenceUrl ? (
    <Sheet open={referenceOpen} onOpenChange={setReferenceOpen}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="quiz-reference-sheet">
        <SheetHeader>
          <SheetTitle>SAT Math reference</SheetTitle>
        </SheetHeader>
        <img src={referenceUrl} alt="SAT math reference sheet" className="mt-4 h-auto w-full bg-white" />
      </SheetContent>
    </Sheet>
  ) : null;

  if (!attemptId) {
    return (
      <div className="mx-auto max-w-3xl space-y-8 py-8">
        <Link href="/portal" className="text-sm text-muted-foreground hover:text-primary">
          ← Back to Dashboard
        </Link>
        <Card className={collaborative ? "overflow-hidden border-0 shadow-lg" : "border-primary/20 shadow-lg"}>
          {collaborative ? (
            <CardHeader className="bg-brand-ink pb-6 text-white">
              <Badge className="mb-3 w-fit border-0 bg-white/20 text-white">Session practice</Badge>
              <CardTitle className="text-3xl">{studentFacingCopy(assignment.title)}</CardTitle>
              <p className="mt-3 text-sm text-white/75">{COLLABORATIVE_PRACTICE_COPY}</p>
            </CardHeader>
          ) : (
            <CardHeader className="border-b bg-primary/5 pb-6">
              <Badge variant="outline" className="mb-3 w-fit">
                {assignment.subject}
              </Badge>
              <CardTitle className="text-3xl">{studentFacingCopy(assignment.title)}</CardTitle>
              <div className="mt-3 flex gap-4 text-sm text-muted-foreground">
                {untimedInSession ? null : (
                  <span>
                    <Timer className="mr-1 inline h-4 w-4" />
                    {assignment.timeLimitMinutes} min
                  </span>
                )}
                <span>{assignment.questionCount} questions</span>
              </div>
              <PreworkDeadlineNote
                label={preworkDeadline}
                testId={`prework-deadline-${assignment.id}`}
              />
            </CardHeader>
          )}
          <CardContent className="space-y-4 p-6">
            {isUnfinishedHomeworkClientCopy(assignment.instructions) ||
            !studentFacingCopy(assignment.instructions) ? null : (
              <p className="text-muted-foreground">{studentFacingCopy(assignment.instructions)}</p>
            )}
            {assignment.instructionsFootnote ? (
              <p className="text-xs text-muted-foreground" data-testid="quiz-instructions-footnote">
                {assignment.instructionsFootnote}
              </p>
            ) : null}
            {referenceUrl ? (
              <Button type="button" variant="outline" data-testid="quiz-reference" onClick={() => setReferenceOpen(true)}>
                <BookOpen className="mr-2 h-4 w-4" /> Reference
              </Button>
            ) : null}
            {collaborative ? (
              <p className="text-sm text-muted-foreground">
                {IN_SESSION_PRACTICE_CHECK_COPY} There is no prediction step and no empty auto-submit.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {inSessionHomework
                  ? `${IN_SESSION_PARTIAL_SUBMIT_COPY} ${IN_SESSION_PER_QUESTION_FEEDBACK_COPY}`
                  : markForReview
                  ? "Your timer is tracked on the server and pauses when you leave. Answers autosave as you work. Pause / Save & exit stores this attempt and returns you to the dashboard. Mark for review flags a question so you can jump back to it without leaving the quiz. Your score stays hidden until you submit the whole quiz."
                  : "Your timer is tracked on the server and pauses when you leave. Answers autosave as you work. Pause / Save & exit stores this attempt and returns you to the dashboard. Save for later marks this question so you can jump back to it without leaving the quiz. Submit is a separate action and stays blocked until at least one question is answered."}
              </p>
            )}
          </CardContent>
          {referenceSheet}
          <CardContent className="bg-muted/30">
            <Button
              size="lg"
              className="w-full rounded-full"
              onClick={() =>
                startAttempt.mutate(
                  { assignmentId },
                  {
                    onSuccess: (data) => {
                      setAttemptId(data.id);
                      queryClient.setQueryData(getGetAttemptQueryKey(data.id), data);
                    },
                  },
                )
              }
              disabled={viewer || startAttempt.isPending}
            >
              {viewer
                ? "Viewer mode — read only"
                : startAttempt.isPending
                  ? "Starting…"
                  : collaborative
                    ? "Open practice together"
                    : "Start quiz"}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }
  if (loadingAttempt || !attempt) {
    return (
      <div className="p-8">
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (attemptStatus === "submitted" || attemptStatus === "expired") {
    const finished = studentSeesFinishedResult({
      status: attemptStatus,
      hasResult: Boolean(resultQuery.data),
      resultError: resultQuery.isError,
    });
    const reopenIntoQuiz = !finished && brokenEmptyAttempt && questionCount > 0;
    if (!reopenIntoQuiz && !finished && (resultQuery.isError || !resultQuery.isLoading)) {
      return (
        <div className="mx-auto max-w-3xl space-y-4 py-10">
          <h2 className="text-2xl font-bold">Attempt not submitted</h2>
          <p className="text-muted-foreground">{EMPTY_SUBMIT_MESSAGE}</p>
          {viewer ? (
            <p className="text-sm text-muted-foreground">Viewer mode is read only.</p>
          ) : (
            <Button
              size="lg"
              className="rounded-full"
              data-testid="restart-empty-attempt"
              onClick={() =>
                startAttempt.mutate(
                  { assignmentId },
                  {
                    onSuccess: (data) => {
                      setAttemptId(data.id);
                      queryClient.setQueryData(getGetAttemptQueryKey(data.id), data);
                    },
                  },
                )
              }
              disabled={startAttempt.isPending}
            >
              {startAttempt.isPending ? "Starting…" : "Start again"}
            </Button>
          )}
        </div>
      );
    }
    if (!reopenIntoQuiz) {
      if (resultQuery.isLoading || !resultQuery.data) {
        return (
          <div className="p-8">
            <Skeleton className="h-96 w-full rounded-2xl" />
          </div>
        );
      }
      return <ResultView result={resultQuery.data} />;
    }
  }
  const formatMath = quizShowsFormattedMath(assignment.title);
  if ((attemptStatus === "paused" || surfacePaused) && !autoPaused) {
    return (
      <div
        className="mx-auto flex min-h-[60vh] max-w-3xl flex-col items-center justify-center space-y-5 px-4 text-center"
        data-testid="quiz-paused"
      >
        <div className="flex h-24 w-24 items-center justify-center rounded-full bg-muted">
          <Pause className="h-10 w-10 text-muted-foreground" />
        </div>
        <h2 className="text-3xl font-bold">Attempt paused</h2>
        <p className="max-w-md text-lg text-muted-foreground">
          Your answers and place in the quiz are saved. This attempt is still in progress and has
          not been submitted.
          {untimedInSession
            ? " Resume brings you back to this question."
            : ` Time remaining: ${formatTime(remainingSeconds)}. Resume brings you back to this question.`}
        </p>
        {viewer ? (
          <p className="text-sm text-muted-foreground">Viewer mode is read only.</p>
        ) : (
          <div className="flex w-full max-w-sm flex-col gap-3">
            <Button
              type="button"
              size="lg"
              className="h-12 w-full rounded-full"
              data-testid="resume-quiz"
              onClick={() =>
                resumeAttempt.mutate(
                  { attemptId },
                  {
                    onSuccess: (data) => {
                      leaveRef.current.status = data.status;
                      autoPausedRef.current = false;
                      setRecoveredStatus(null);
                      setSurfacePaused(false);
                      queryClient.setQueryData(getGetAttemptQueryKey(attemptId), data);
                    },
                  },
                )
              }
              disabled={resumeAttempt.isPending}
            >
              <Play className="mr-2 h-5 w-5" /> Resume
            </Button>
          </div>
        )}
      </div>
    );
  }
  if (questions.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 py-10" data-testid="quiz-no-answerable-questions">
        <h2 className="text-2xl font-bold">No answerable questions</h2>
        <p className="text-muted-foreground">
          This quiz has no complete A–D multiple-choice items, so it cannot be taken here.
          Ask your tutor to replace the broken items.
        </p>
      </div>
    );
  }
  const question = questions[currentQuestionIndex];
  if (!question) return null;
  const response = localResponses[question.id] ?? {};
  const showPrediction = studentSeesPredictionStep(question.predictionFirst);
  const listeningAudio = quizAudioFromText(question.stimulus) ?? quizAudioFromText(question.prompt);
  const part2Listening = listeningSectionKey(listeningAudio?.label) === "part-2";
  const carriedPart2Map = carriedPart2Figure(questions, question);
  const listeningItem = isIeltsListeningQuizItem({ ...question, assignmentTitle: assignment.title });
  const hideQuestionStem = shouldHideQuizOcrStem({ ...question, assignmentTitle: assignment.title });
  const hideQuestionFigures = shouldHideMismatchedQuizFigures({
    ...question,
    assignmentTitle: assignment.title,
  });
  const recordedHere = Boolean(response.finalAnswer?.trim());
  const revealedHere = isQuestionFeedbackRevealed(response);

  if (collaborative) {
    return (
      <div className="mx-auto max-w-6xl space-y-5 pb-16">
        <p className="text-sm text-muted-foreground">
          {IN_SESSION_PRACTICE_CHECK_COPY} This is not a timed quiz.
        </p>
        <div className="flex flex-wrap gap-2" data-testid="practice-problem-picker">
          {questions.map((item, index) => {
            const recorded = Boolean(localResponses[item.id]?.finalAnswer?.trim());
            const checked = isQuestionFeedbackRevealed(localResponses[item.id]);
            return (
              <Button
                key={item.id}
                size="sm"
                variant={index === currentQuestionIndex ? "default" : "outline"}
                data-testid={`question-nav-${item.id}`}
                aria-label={questionNavAriaLabel({ index, answered: recorded, checked })}
                onClick={() => goToQuestion(index)}
              >
                {index + 1}
                {checked ? " · checked" : recorded ? " · recorded" : " · unanswered"}
              </Button>
            );
          })}
        </div>
        <section
          className="rounded-3xl bg-brand-ink p-6 text-white shadow-xl sm:p-8"
          data-testid="session-practice-board"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-white/70">
            Tutor + student practice
          </p>
          <p className="mt-2 text-sm text-white/80">{COLLABORATIVE_PRACTICE_COPY}</p>
          {question.skill ? (
            <Badge className="mt-4 border-0 bg-white/20 text-white">{question.skill}</Badge>
          ) : null}
          {listeningAudio ? (
            <div className="mt-5">
              <ListeningAudioPlayer key={listeningAudio.src} src={listeningAudio.src} label={listeningAudio.label} tone="ink" />
            </div>
          ) : null}
          {carriedPart2Map ? (
            <QuizZoomImage
              src={carriedPart2Map.src}
              alt={carriedPart2Map.alt}
              sticky
              className="h-auto max-h-[min(28rem,70vh)] w-auto max-w-full rounded-md bg-white"
            />
          ) : null}
          {question.stimulus ? (
            <QuizRichText
              text={question.stimulus}
              hideAudio
              className="mt-5 text-white/90"
              imageClassName="my-3 h-auto max-h-[min(28rem,70vh)] w-auto max-w-full rounded-md bg-white"
              hideGarbledText={hideQuestionStem}
              hideImages={hideQuestionFigures}
              formatMath={formatMath}
              pinFigures={part2Listening}
              zoomFigures={listeningItem}
            />
          ) : null}
          {hideQuestionStem || (isFigurePrimaryQuestion(question) && !question.prompt) ? null : (
            <QuizRichText
              text={question.prompt}
              hideAudio
              className="mt-5 text-xl font-medium leading-relaxed"
              hideGarbledText={hideQuestionStem}
              formatMath={formatMath}
              pinFigures={part2Listening}
              zoomFigures={listeningItem}
            />
          )}
          <div className="mt-6">
            {showPrediction ? (
              <p data-testid="prediction-step">Prediction first</p>
            ) : (
              <AnswerChoices
                question={question}
                selected={response.finalAnswer}
                disabled={viewer || revealedHere}
                tone="ink"
                formatMath={formatMath}
                onSelect={(value) => updateResponse(question.id, { finalAnswer: value })}
              />
            )}
          </div>
          {perQuestionFeedback && !revealedHere ? (
            <Button
              className="mt-4 rounded-full bg-white text-foreground hover:bg-white/90"
              data-testid="check-answer"
              disabled={viewer || !recordedHere || saveResponse.isPending}
              onClick={() => checkCurrentAnswer(question.id)}
            >
              {saveResponse.isPending ? "Checking…" : "Check answer"}
            </Button>
          ) : null}
          {perQuestionFeedback && revealedHere ? (
            <InSessionQuestionFeedback
              correct={response.correct}
              studentAnswer={response.finalAnswer}
              correctAnswer={response.correctAnswer}
              explanation={repairMichelleQuizMathText(response.explanation, repairStackedMath)}
              choices={question.choices}
              skill={question.skill}
              prompt={question.prompt}
              tone="ink"
              formatMath={formatMath}
            />
          ) : recordedHere ? (
            <p className="mt-4 text-sm text-white/75">Recorded. Check the answer, or open another problem.</p>
          ) : (
            <p className="mt-4 text-sm text-white/70">Choose an answer together, then check it.</p>
          )}
        </section>
        {checkError ? (
          <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="check-answer-error">
            {checkError}
          </p>
        ) : null}
        {submitError || (!submitGuard.ok && submitGuard.reason === "empty") ? (
          <p
            role="alert"
            className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"
            data-testid="empty-submit-error"
          >
            {submitError || EMPTY_SUBMIT_MESSAGE}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="ghost"
            onClick={() => goToQuestion(currentQuestionIndex - 1)}
            disabled={currentQuestionIndex === 0}
          >
            <ChevronLeft className="mr-1 h-4 w-4" /> Previous problem
          </Button>
          <Button
            variant="outline"
            onClick={requestSubmit}
            disabled={!submitGuard.ok}
            data-testid="finish-practice"
          >
            {submitAttempt.isPending
              ? "Saving…"
              : viewer
                ? "Viewer mode"
                : "Finish practice"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => goToQuestion(currentQuestionIndex + 1)}
            disabled={currentQuestionIndex >= questions.length - 1}
          >
            Next problem <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
        {markedNumbers.length > 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="marked-for-review-summary">
            Marked for review: {markedNumbers.join(", ")}
          </p>
        ) : null}
        {assignment.instructionsFootnote ? (
          <p className="text-xs text-muted-foreground" data-testid="quiz-instructions-footnote">
            {assignment.instructionsFootnote}
          </p>
        ) : null}
        {referenceSheet}
        <UnansweredSubmitConfirm
          open={unansweredSubmitOpen}
          numbers={unansweredNumbers}
          markedNumbers={markedNumbers}
          onOpenChange={setUnansweredSubmitOpen}
          onGoToQuestion={(index) => {
            setUnansweredSubmitOpen(false);
            goToQuestion(index);
          }}
          onConfirm={() => {
            setUnansweredSubmitOpen(false);
            submit();
          }}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-24">
      <div className="sticky top-16 z-30 flex flex-wrap items-center justify-between gap-3 border-b bg-background/95 py-4 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <span className="text-lg font-semibold">
            Question {currentQuestionIndex + 1} of {questions.length}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {untimedInSession ? null : (
            <div className="flex flex-col items-end gap-1">
              <div
                className={`rounded-md px-3 py-1 font-mono text-lg font-bold ${
                  formatQuizClock(remainingSeconds).overtime
                    ? "bg-amber-100 text-amber-950"
                    : remainingSeconds <= 60
                      ? "bg-destructive text-destructive-foreground"
                      : "bg-muted"
                }`}
                data-testid="quiz-timer"
              >
                <Timer className="mr-1 inline h-4 w-4" />
                {formatQuizClock(remainingSeconds).text}
              </div>
              {softTimeLimit ? (
                <p className="max-w-xs text-right text-xs text-muted-foreground" data-testid="quiz-soft-time-note">
                  {SOFT_TIMER_NOTE}
                </p>
              ) : null}
            </div>
          )}
          {!viewer && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11"
                data-testid="pause-save-exit"
                onClick={pauseCurrentAttempt}
                disabled={pauseAttempt.isPending}
              >
                <Pause className="mr-2 h-4 w-4" /> {QUIZ_PAUSE_EXIT_LABEL}
              </Button>
              {referenceUrl ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11"
                  data-testid="quiz-reference"
                  onClick={() => setReferenceOpen(true)}
                >
                  <BookOpen className="mr-2 h-4 w-4" /> Reference
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11"
                data-testid="save-for-later"
                aria-pressed={Boolean(response.flagged)}
                onClick={() => saveCurrentQuestionForLater(question.id)}
              >
                <BookmarkPlus className="mr-2 h-4 w-4" />
                {markForReview
                  ? response.flagged
                    ? "Marked for review"
                    : "Mark for review"
                  : response.flagged
                    ? "Saved for later"
                    : "Save for later"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11"
                data-testid="report-question"
                onClick={() => {
                  setReportOpen((open) => !open);
                  setReportError(null);
                }}
                disabled={reportPending || reportedQuestionIds.has(question.id)}
              >
                <CircleAlert className="mr-2 h-4 w-4" />
                {reportedQuestionIds.has(question.id) ? "Reported" : "Report question"}
              </Button>
            </>
          )}
        </div>
      </div>
      {reportOpen && !viewer && attemptId ? (
        <form
          className="space-y-3 rounded-xl border bg-muted/20 p-4"
          data-testid="report-question-form"
          onSubmit={async (event) => {
            event.preventDefault();
            setReportPending(true);
            setReportError(null);
            const reportedQuestionId = question.id;
            try {
              await customFetch(`/api/attempts/${attemptId}/question-reports`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  questionId: reportedQuestionId,
                  reason: reportReason,
                  note: reportNote.trim() || undefined,
                }),
              });
              setReportedQuestionIds((current) => new Set(current).add(reportedQuestionId));
              setReportOpen(false);
              setReportNote("");
            } catch (error) {
              setReportError({
                questionId: reportedQuestionId,
                message: error instanceof Error ? error.message : "Could not report this question.",
              });
            } finally {
              setReportPending(false);
            }
          }}
        >
          <p className="text-sm font-medium">
            Report this question as incorrect or a bug. You can continue the quiz after sending it.
            Reported questions aren’t scored.
          </p>
          <label className="block text-sm">
            <span className="text-muted-foreground">Reason</span>
            <select
              className="mt-1 h-10 w-full rounded-md border bg-background px-3 text-sm"
              value={reportReason}
              onChange={(event) => setReportReason(event.target.value as "incorrect" | "bug" | "other")}
            >
              <option value="incorrect">Answer or wording looks incorrect</option>
              <option value="bug">Broken display / missing figure</option>
              <option value="other">Something else</option>
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-muted-foreground">Optional note</span>
            <textarea
              className="mt-1 min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={reportNote}
              onChange={(event) => setReportNote(event.target.value)}
              placeholder="What looks wrong?"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={reportPending}>
              {reportPending ? "Sending…" : "Send report"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setReportOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <div className="flex flex-wrap gap-2" data-testid="question-review-nav">
        {questions.map((item, index) => {
          const savedForLater = Boolean(localResponses[item.id]?.flagged);
          const answered = Boolean(localResponses[item.id]?.finalAnswer?.trim());
          return (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={index === currentQuestionIndex ? "default" : "outline"}
              data-testid={`question-nav-${item.id}`}
              aria-pressed={savedForLater}
              aria-label={questionNavAriaLabel({ index, answered, savedForLater, markForReview })}
              onClick={() => goToQuestion(index)}
            >
              {index + 1}
              {savedForLater ? <BookmarkPlus className="h-3 w-3" aria-hidden /> : null}
              {!answered ? <CircleAlert className="h-3 w-3" aria-hidden /> : null}
            </Button>
          );
        })}
      </div>
      {markedNumbers.length > 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="marked-for-review-summary">
          Marked for review: {markedNumbers.join(", ")}
        </p>
      ) : null}
      {assignment.instructionsFootnote ? (
        <p className="text-xs text-muted-foreground" data-testid="quiz-instructions-footnote">
          {assignment.instructionsFootnote}
        </p>
      ) : null}
      {reportedQuestionIds.has(question.id) ? (
        <p className="text-sm text-muted-foreground" data-testid="report-question-status">
          Reported. You can keep going — this question isn’t scored.
        </p>
      ) : reportError?.questionId === question.id ? (
        <p className="text-sm text-muted-foreground" role="alert" data-testid="report-question-status">
          {reportError.message}
        </p>
      ) : null}
      <div
        className="min-w-0 space-y-6 overflow-visible pt-4"
        data-testid={isFigurePrimaryQuestion(question) ? "figure-primary-question" : "quiz-question-stem"}
      >
        {listeningAudio ? (
          <ListeningAudioPlayer key={listeningAudio.src} src={listeningAudio.src} label={listeningAudio.label} />
        ) : null}
        {carriedPart2Map ? (
          <QuizZoomImage src={carriedPart2Map.src} alt={carriedPart2Map.alt} sticky />
        ) : null}
        <div className="min-w-0 space-y-6 overflow-visible" data-testid="quiz-stimulus-panel">
          {question.stimulus && (
            <Card className="overflow-visible border-0 bg-muted/30 shadow-none">
              <CardContent className={`min-w-0 p-6 ${part2Listening ? "overflow-visible" : "overflow-x-auto overflow-y-visible"}`}>
                <QuizRichText
                  text={question.stimulus}
                  hideAudio
                  hideGarbledText={hideQuestionStem}
                  hideImages={hideQuestionFigures}
                  formatMath={formatMath}
                  pinFigures={part2Listening}
                  zoomFigures={listeningItem}
                />
              </CardContent>
            </Card>
          )}
          {hideQuestionStem || (isFigurePrimaryQuestion(question) && !question.prompt) ? null : (
            <QuizRichText
              text={question.prompt}
              hideAudio
              className="text-lg font-medium leading-relaxed"
              hideGarbledText={hideQuestionStem}
              formatMath={formatMath}
              pinFigures={part2Listening}
              zoomFigures={listeningItem}
            />
          )}
        </div>
      </div>
      <div className="-mt-4">
        {showPrediction ? (
          <p data-testid="prediction-step">Prediction first</p>
        ) : (
          <AnswerChoices
            question={question}
            selected={response.finalAnswer}
            eliminatedChoiceIds={response.eliminatedChoiceIds}
            disabled={viewer || revealedHere}
            formatMath={formatMath}
            onSelect={(value) =>
              updateResponse(question.id, {
                finalAnswer: value,
                eliminatedChoiceIds: (response.eliminatedChoiceIds ?? []).filter((id) => id !== value),
              })
            }
            onToggleEliminate={
              eliminateChoices
                ? (choiceId) => {
                    const current = response.eliminatedChoiceIds ?? [];
                    const next = current.includes(choiceId)
                      ? current.filter((id) => id !== choiceId)
                      : [...current, choiceId];
                    updateResponse(question.id, {
                      eliminatedChoiceIds: next,
                      ...(next.includes(choiceId) && response.finalAnswer === choiceId
                        ? { finalAnswer: "" }
                        : {}),
                    });
                  }
                : undefined
            }
          />
        )}
      </div>
      {perQuestionFeedback && !revealedHere ? (
        <Button
          className="rounded-full"
          data-testid="check-answer"
          disabled={viewer || !recordedHere || saveResponse.isPending}
          onClick={() => checkCurrentAnswer(question.id)}
        >
          {saveResponse.isPending ? "Checking…" : "Check answer"}
        </Button>
      ) : null}
      {perQuestionFeedback && revealedHere ? (
        <InSessionQuestionFeedback
          correct={response.correct}
          studentAnswer={response.finalAnswer}
          correctAnswer={response.correctAnswer}
          explanation={repairMichelleQuizMathText(response.explanation, repairStackedMath)}
          choices={question.choices}
          skill={question.skill}
          prompt={question.prompt}
          formatMath={formatMath}
        />
      ) : null}
      {inSessionHomework ? (
        <p className="text-sm text-muted-foreground" data-testid="partial-submit-in-session">
          {IN_SESSION_PARTIAL_SUBMIT_COPY} {IN_SESSION_PER_QUESTION_FEEDBACK_COPY}
        </p>
      ) : null}
      {checkError ? (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="check-answer-error">
          {checkError}
        </p>
      ) : null}
      {submitError || (!submitGuard.ok && submitGuard.reason === "empty") ? (
        <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900" data-testid="empty-submit-error">
          {submitError || EMPTY_SUBMIT_MESSAGE}
        </p>
      ) : null}
      <div className="fixed bottom-0 left-0 right-0 z-40 border-t bg-background p-4">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="rounded-full"
            onClick={() => goToQuestion(currentQuestionIndex - 1)}
            disabled={currentQuestionIndex === 0}
          >
            <ChevronLeft className="mr-1 h-5 w-5" /> Previous
          </Button>
          {inSessionHomework ? (
            <Button
              type="button"
              size="lg"
              className="rounded-full bg-accent text-white hover:bg-accent/90"
              onClick={requestSubmit}
              disabled={!submitGuard.ok}
              data-testid="submit-in-session-homework"
            >
              {submitAttempt.isPending ? "Submitting…" : viewer ? "Viewer mode" : "Submit for results"}{" "}
              <CheckCircle className="ml-2 h-5 w-5" />
            </Button>
          ) : null}
          {currentQuestionIndex < questions.length - 1 ? (
            <Button
              type="button"
              size="lg"
              className="rounded-full"
              onClick={() => goToQuestion(currentQuestionIndex + 1)}
            >
              Next <ChevronRight className="ml-1 h-5 w-5" />
            </Button>
          ) : inSessionHomework ? null : (
            <Button
              type="button"
              size="lg"
              className="rounded-full bg-accent text-white hover:bg-accent/90"
              onClick={requestSubmit}
              disabled={!submitGuard.ok}
            >
              {submitAttempt.isPending ? "Submitting…" : viewer ? "Viewer mode" : "Submit assignment"}{" "}
              <CheckCircle className="ml-2 h-5 w-5" />
            </Button>
          )}
        </div>
      </div>
      <UnansweredSubmitConfirm
        open={unansweredSubmitOpen}
        numbers={unansweredNumbers}
        onOpenChange={setUnansweredSubmitOpen}
        onGoToQuestion={(index) => {
            setUnansweredSubmitOpen(false);
            goToQuestion(index);
          }}
        onConfirm={() => {
          setUnansweredSubmitOpen(false);
          submit();
        }}
      />
    </div>
  );
}
