import { useEffect, useState } from "react";
import {
  customFetch,
  getGetAssignmentQueryKey,
  useGetAssignment,
  useRemoveQuestionFromAssignment,
  useUpdateAssignmentQuestion,
  type AssignmentQuestion,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronDown, Pencil, Plus, Save, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  draftFromAssignmentQuestion,
  isSessionMcqQuestion,
  sessionQuestionUpdateBody,
  type SessionQuestionDraft,
} from "@/lib/session-quiz-edit";
import { quizEditorChoiceValue } from "@/lib/quiz-editor-answer-key";
import {
  quizMathRepairScope,
  repairMichelleQuizMathText,
} from "@/lib/stacked-math-notation";
import { quizShowsFormattedMath } from "@/lib/quiz-math";
import { QuizMathText } from "@/components/quiz-math-text";
import { QuizReadableText } from "@/components/quiz-readable-text";

const ADD_QUESTIONS_HELP =
  "Edit the full stem, choices, and answer on this session’s copy. The shared bank and other sessions stay unchanged.";

function createSessionAssignmentQuestion(
  assignmentId: string,
  body: Partial<SessionQuestionDraft> = {},
) {
  return customFetch<AssignmentQuestion>(`/api/tutor/assignments/${assignmentId}/questions`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

function errorText(error: unknown): string {
  const data = (error as { data?: { error?: string } } | null)?.data;
  return data?.error || (error instanceof Error ? error.message : "The question could not be saved.");
}

export function TutorSessionQuizEditor({
  assignmentId,
  heading,
  emptyLabel = "No questions are on this session copy yet.",
  sessionTitle,
  clientName,
  clientEmail,
  onChanged,
}: {
  assignmentId: string;
  heading: string;
  emptyLabel?: string;
  sessionTitle?: string | null;
  clientName?: string | null;
  clientEmail?: string | null;
  onChanged?: () => void;
}) {
  const queryClient = useQueryClient();
  const assignmentQuery = useGetAssignment(assignmentId, {
    query: {
      enabled: Boolean(assignmentId),
      queryKey: getGetAssignmentQueryKey(assignmentId),
    },
  });
  const assignment = assignmentQuery.data;
  const updateQuestion = useUpdateAssignmentQuestion();
  const removeQuestion = useRemoveQuestionFromAssignment();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<SessionQuestionDraft | null>(null);
  const [message, setMessage] = useState("");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setEditingId(null);
    setDraft(null);
    setOpen(false);
  }, [assignmentId]);

  if (!assignmentId) return null;

  const questions = assignment?.questions ?? [];
  const repairStackedMath = quizMathRepairScope({
    clientEmail,
    clientName,
    sessionTitle,
    assignmentTitle: assignment?.title,
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: getGetAssignmentQueryKey(assignmentId) });
    onChanged?.();
  };

  const startEdit = (question: (typeof questions)[number]) => {
    setEditingId(question.id);
    setDraft(draftFromAssignmentQuestion(question));
    setMessage("");
  };

  const saveEdit = () => {
    if (!editingId || !draft) return;
    updateQuestion.mutate(
      {
        assignmentId,
        questionId: editingId,
        data: sessionQuestionUpdateBody(draft),
      },
      {
        onSuccess: () => {
          setEditingId(null);
          setDraft(null);
          setMessage("Saved on this session’s quiz copy only.");
          refresh();
        },
        onError: (error) => setMessage(errorText(error)),
      },
    );
  };

  const addQuestion = async () => {
    setAdding(true);
    try {
      await createSessionAssignmentQuestion(assignmentId);
      setMessage("Added a multiple-choice question to this session copy.");
      refresh();
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setAdding(false);
    }
  };

  const moveQuestion = (index: number, direction: -1 | 1) => {
    const question = questions[index];
    const swap = questions[index + direction];
    if (!question || !swap) return;
    updateQuestion.mutate(
      {
        assignmentId,
        questionId: question.id,
        data: { position: swap.position },
      },
      {
        onSuccess: () =>
          updateQuestion.mutate(
            {
              assignmentId,
              questionId: swap.id,
              data: { position: question.position },
            },
            { onSuccess: refresh },
          ),
      },
    );
  };

  const formatMath = quizShowsFormattedMath(assignment?.title);
  const sessionCountLabel = assignmentQuery.isLoading ? "…" : `${questions.length} in session`;

  return (
    <div className="rounded-xl border bg-background" data-testid="tutor-session-quiz-editor">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 p-4 text-left"
        aria-expanded={open}
        data-testid="tutor-session-add-questions-toggle"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="min-w-0">
          <span className="flex items-center gap-2 font-semibold">
            <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
            Session questions ({sessionCountLabel})
          </span>
          <span className="mt-1 block text-xs font-normal text-muted-foreground">{heading}</span>
        </span>
        <Badge variant="outline" data-testid="tutor-session-question-count">
          {sessionCountLabel}
        </Badge>
      </button>
      {open ? (
      <div className="space-y-3 border-t p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">{ADD_QUESTIONS_HELP}</p>
        <Button
          size="sm"
          variant="outline"
          className="shrink-0"
          data-testid="tutor-session-quiz-add"
          disabled={adding}
          onClick={() => void addQuestion()}
        >
          <Plus className="mr-2 h-4 w-4" />
          Add question
        </Button>
      </div>
      {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      {assignmentQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading questions…</p>
      ) : questions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyLabel}</p>
      ) : (
        questions.map((question, index) => {
          const editing = editingId === question.id && draft;
          const mcq = isSessionMcqQuestion(question.questionType);
          return (
            <div key={question.id} className="space-y-3 rounded-lg border p-3" data-testid={`tutor-session-question-${question.id}`}>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <span className="w-6 text-sm font-semibold text-muted-foreground">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  {editing ? (
                    <div className="space-y-3">
                      <div className="space-y-1">
                        <Label htmlFor={`session-q-prompt-${question.id}`}>Prompt</Label>
                        <Textarea
                          id={`session-q-prompt-${question.id}`}
                          className="min-h-28"
                          data-testid={`tutor-session-question-prompt-${question.id}`}
                          value={draft.prompt}
                          onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
                        />
                      </div>
                      {draft.choices.map((choice, choiceIndex) => (
                        <div key={choice.id} className="grid gap-2 sm:grid-cols-[auto_1fr]">
                          <Label className="pt-2">{choice.label}</Label>
                          <Input
                            data-testid={`tutor-session-question-choice-${question.id}-${choice.id}`}
                            value={choice.text}
                            onChange={(event) => {
                              const choices = draft.choices.map((item, itemIndex) =>
                                itemIndex === choiceIndex ? { ...item, text: event.target.value } : item,
                              );
                              setDraft({ ...draft, choices });
                            }}
                          />
                        </div>
                      ))}
                      <div className="space-y-1">
                        <Label htmlFor={`session-q-correct-${question.id}`}>Correct answer</Label>
                        <select
                          id={`session-q-correct-${question.id}`}
                          data-testid={`tutor-session-question-correct-${question.id}`}
                          className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                          value={draft.correctAnswer}
                          onChange={(event) => setDraft({ ...draft, correctAnswer: event.target.value })}
                        >
                          <option value="">Select correct answer</option>
                          {draft.choices.map((choice, choiceIndex) => (
                            <option key={choice.id} value={quizEditorChoiceValue(choice, choiceIndex)}>
                              {choice.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`session-q-explain-${question.id}`}>Explanation</Label>
                        <Textarea
                          id={`session-q-explain-${question.id}`}
                          data-testid={`tutor-session-question-explanation-${question.id}`}
                          value={draft.explanation}
                          onChange={(event) => setDraft({ ...draft, explanation: event.target.value })}
                        />
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          data-testid={`tutor-session-question-save-${question.id}`}
                          disabled={updateQuestion.isPending || !draft.correctAnswer}
                          onClick={saveEdit}
                        >
                          <Save className="mr-2 h-4 w-4" />
                          Save session copy
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => { setEditingId(null); setDraft(null); }}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <QuizReadableText
                        text={repairMichelleQuizMathText(question.prompt, repairStackedMath, "stem")}
                        formatMath={formatMath}
                      />
                      {mcq && question.choices && question.choices.length > 0 ? (
                        <ul className="space-y-1" data-testid={`tutor-session-question-choices-${question.id}`}>
                          {question.choices.map((choice: { id: string; label: string; text: string }) => {
                            const choiceText = repairMichelleQuizMathText(choice.text, repairStackedMath, "stem");
                            return (
                              <li key={choice.id} className="break-words text-sm leading-relaxed">
                                <span className="font-medium">{choice.label || choice.id}.</span>{" "}
                                {formatMath ? <QuizMathText text={choiceText} /> : choiceText}
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}
                      {mcq && question.correctAnswer ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Correct: {question.correctAnswer.toUpperCase()}
                          {question.explanation
                            ? ` · ${repairMichelleQuizMathText(question.explanation, repairStackedMath)}`
                            : ""}
                        </p>
                      ) : null}
                      {!mcq ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Student-produced responses stay hidden from students and cannot be edited here.
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1">
                  {mcq && !editing ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      data-testid={`tutor-session-question-edit-${question.id}`}
                      onClick={() => startEdit(question)}
                      aria-label="Edit question"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  ) : null}
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={index === 0 || updateQuestion.isPending}
                    onClick={() => moveQuestion(index, -1)}
                    aria-label="Move question up"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={index === questions.length - 1 || updateQuestion.isPending}
                    onClick={() => moveQuestion(index, 1)}
                    aria-label="Move question down"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-destructive"
                    disabled={removeQuestion.isPending}
                    onClick={() =>
                      removeQuestion.mutate(
                        { assignmentId, questionId: question.id },
                        { onSuccess: refresh },
                      )
                    }
                    aria-label="Remove question"
                  >
                    <XCircle className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </div>
          );
        })
      )}
      </div>
      ) : null}
    </div>
  );
}
