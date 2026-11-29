import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  customFetch,
  getListSatBankQuestionsQueryKey,
  listSatBankQuestions,
  type AdminAssignment,
  type AdminProgram,
  type SatBankQuestion,
} from "@workspace/api-client-react";
import { ArrowDown, ArrowUp, ChevronDown, ListPlus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { QuizReadableText } from "@/components/quiz-readable-text";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  TUTOR_QUIZ_SPR_NOTE,
  choiceLabel,
  compactFigureSrc,
  filterBankQuestionsForPicker,
  moveSelectedId,
} from "@/lib/tutor-quiz-builder";

const ADD_QUESTIONS_HELP =
  "Check a question to add it, then use the arrows to set the order before you save.";

function errorText(error: unknown): string {
  const data = (error as { data?: { error?: string } } | null)?.data;
  return data?.error || (error instanceof Error ? error.message : "The quiz could not be created.");
}

export function TutorQuizBuilder({
  open,
  onOpenChange,
  programs,
  collections,
  defaultCourseId,
  onCreated,
  onError,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  programs: AdminProgram[];
  collections: Array<{ id: string; title: string; questionCount: number }>;
  defaultCourseId?: string;
  onCreated: (quiz: AdminAssignment) => void;
  onError: (message: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState(defaultCourseId || programs[0]?.id || "");
  const [search, setSearch] = useState("");
  const [section, setSection] = useState<"all" | "rw" | "math">("all");
  const [collectionId, setCollectionId] = useState("");
  const [examFamily, setExamFamily] = useState<"" | "sat" | "psat">("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(true);
  const [shownCount, setShownCount] = useState(8);

  const bank = useQuery({
    queryKey: getListSatBankQuestionsQueryKey({
      questionType: "mcq",
      includeKeys: "true",
      collectionId: collectionId || undefined,
      section: section === "all" ? undefined : section,
      examFamily: examFamily || undefined,
    }),
    queryFn: () =>
      listSatBankQuestions({
        questionType: "mcq",
        includeKeys: "true",
        collectionId: collectionId || undefined,
        section: section === "all" ? undefined : section,
        examFamily: examFamily || undefined,
      }),
    enabled: open,
  });

  const createQuiz = useMutation({
    mutationFn: (data: { courseId: string; title: string; bankQuestionIds: string[] }) =>
      customFetch<AdminAssignment>("/api/tutor/quizzes", {
        method: "POST",
        body: JSON.stringify(data),
      }),
  });

  const visible = useMemo(
    () => filterBankQuestionsForPicker(Array.isArray(bank.data) ? bank.data : [], search),
    [bank.data, search],
  );
  const listed = visible.slice(0, shownCount);
  const byId = useMemo(() => {
    const map = new Map<string, SatBankQuestion>();
    for (const question of bank.data ?? []) map.set(question.id, question);
    return map;
  }, [bank.data]);

  const toggle = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const reset = () => {
    setTitle("");
    setSelectedIds([]);
    setSearch("");
    setExpandedId(null);
    setPickerOpen(true);
    setShownCount(8);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent
        className="max-h-[90vh] w-[calc(100%-1rem)] max-w-4xl p-4 sm:p-6"
        data-testid="tutor-quiz-builder"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ListPlus className="h-5 w-5 text-primary" />
            Create quiz from bank
          </DialogTitle>
          <DialogDescription>
            Multi-select official SAT/PSAT multiple-choice questions, then save a reusable quiz you
            can assign like the existing bank quizzes.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.9fr)]">
          <div className="order-2 min-w-0 space-y-3 lg:order-1">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 rounded-xl border bg-muted/30 px-3 py-3 text-left"
              aria-expanded={pickerOpen}
              data-testid="tutor-quiz-add-questions-toggle"
              onClick={() => setPickerOpen((current) => !current)}
            >
              <span className="flex min-w-0 items-center gap-2 font-semibold">
                <ChevronDown
                  className={`h-4 w-4 shrink-0 transition-transform ${pickerOpen ? "rotate-180" : ""}`}
                />
                Add questions ({bank.isLoading ? "…" : visible.length} available)
              </span>
              <Badge variant="outline" data-testid="tutor-quiz-add-questions-count">
                {bank.isLoading ? "…" : `${visible.length} available`}
              </Badge>
            </button>
            {pickerOpen ? (
            <div className="space-y-3">
            <p className="text-sm text-muted-foreground" data-testid="tutor-quiz-add-questions-help">
              {ADD_QUESTIONS_HELP}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Input
                data-testid="tutor-quiz-builder-search"
                placeholder="Search stems, skills, or source keys"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <select
                data-testid="tutor-quiz-builder-collection"
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={collectionId}
                onChange={(event) => setCollectionId(event.target.value)}
              >
                <option value="">All collections</option>
                {collections.map((collection) => (
                  <option key={collection.id} value={collection.id}>
                    {collection.title} · {collection.questionCount}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                data-testid="tutor-quiz-builder-section"
                className="h-9 rounded-md border bg-background px-2 text-sm"
                value={section}
                onChange={(event) => setSection(event.target.value as "all" | "rw" | "math")}
              >
                <option value="all">All sections</option>
                <option value="rw">Reading & Writing</option>
                <option value="math">Math</option>
              </select>
              <select
                data-testid="tutor-quiz-builder-family"
                className="h-9 rounded-md border bg-background px-2 text-sm"
                value={examFamily}
                onChange={(event) => setExamFamily(event.target.value as "" | "sat" | "psat")}
              >
                <option value="">SAT + PSAT</option>
                <option value="sat">SAT</option>
                <option value="psat">PSAT</option>
              </select>
              <p className="self-center text-xs text-muted-foreground">{TUTOR_QUIZ_SPR_NOTE}</p>
            </div>
            <div className="max-h-[min(32rem,70vh)] overflow-y-auto rounded-lg border">
              <ul className="divide-y" data-testid="tutor-quiz-builder-list">
                {bank.isLoading ? (
                  <li className="p-3 text-sm text-muted-foreground">Loading official bank…</li>
                ) : visible.length === 0 ? (
                  <li className="p-3 text-sm text-muted-foreground">
                    No multiple-choice bank questions match these filters.
                  </li>
                ) : (
                  listed.map((question) => {
                    const checked = selectedIds.includes(question.id);
                    const formatMath = question.section === "math";
                    const figure = compactFigureSrc(question);
                    const figureInText =
                      Boolean(figure) &&
                      `${question.prompt}\n${question.stimulus ?? ""}`.includes(figure!);
                    const figureAlt =
                      question.figures?.find((item: { url?: string | null }) => item.url === figure)?.alt || "Question figure";
                    return (
                      <li key={question.id} className="p-3" data-testid={`tutor-bank-question-${question.id}`}>
                        <div className="flex items-start gap-3">
                          <Checkbox
                            className="mt-1 shrink-0"
                            checked={checked}
                            onCheckedChange={() => toggle(question.id)}
                            aria-label={`Select question ${question.questionNumber}`}
                          />
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="secondary">Q{question.questionNumber}</Badge>
                              <Badge variant="outline">
                                {question.section === "math" ? "Math" : "R&W"}
                              </Badge>
                              {question.module ? (
                                <Badge variant="outline">Mod {question.module}</Badge>
                              ) : null}
                            </div>
                            {question.stimulus ? (
                              <QuizReadableText text={question.stimulus} formatMath={formatMath} />
                            ) : null}
                            <QuizReadableText text={question.prompt} formatMath={formatMath} />
                            {figure && !figureInText ? (
                              <img
                                src={figure}
                                alt={figureAlt}
                                className="h-auto max-h-72 w-full max-w-full rounded-md border bg-white object-contain sm:max-h-96"
                              />
                            ) : null}
                            {question.choices && question.choices.length > 0 ? (
                              <ul className="space-y-1" data-testid={`tutor-bank-question-choices-${question.id}`}>
                                {question.choices.map((choice: { id: string; label: string; text: string }) => (
                                  <li key={choice.id} className="flex items-start gap-2 break-words text-sm leading-relaxed">
                                    <span className="shrink-0 font-medium">{choiceLabel(choice)}.</span>
                                    <QuizReadableText className="min-w-0 flex-1" text={choice.text} formatMath={formatMath} />
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                            <button
                              type="button"
                              className="mt-1 text-xs text-primary underline"
                              data-testid={`tutor-bank-question-explain-${question.id}`}
                              onClick={() =>
                                setExpandedId((current) => (current === question.id ? null : question.id))
                              }
                            >
                              {expandedId === question.id ? "Hide explanation" : "Show explanation"}
                            </button>
                            {expandedId === question.id ? (
                              <div
                                className="mt-1 rounded-md bg-muted/60 p-2 text-xs"
                                data-testid={`tutor-bank-question-key-${question.id}`}
                              >
                                <p>
                                  <span className="font-medium">Correct: </span>
                                  {question.correctAnswer || "—"}
                                </p>
                                <div className="mt-1 text-muted-foreground">
                                  {question.officialExplanation ? (
                                    <QuizReadableText text={question.officialExplanation} formatMath={formatMath} />
                                  ) : (
                                    <p>Official explanation is not on file.</p>
                                  )}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  })
                )}
              </ul>
              {visible.length > listed.length ? (
                <button
                  type="button"
                  className="w-full border-t px-3 py-2 text-sm font-medium text-primary"
                  data-testid="tutor-quiz-add-questions-more"
                  onClick={() => setShownCount((count) => count + 8)}
                >
                  Show more ({visible.length - listed.length} more)
                </button>
              ) : null}
            </div>
            </div>
            ) : null}
          </div>

          <div className="order-1 min-w-0 space-y-3 lg:order-2">
            <div className="space-y-2">
              <Label htmlFor="tutor-quiz-builder-title">Quiz title</Label>
              <Input
                id="tutor-quiz-builder-title"
                data-testid="tutor-quiz-builder-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Evidence mini-section"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tutor-quiz-builder-course">Program</Label>
              <select
                id="tutor-quiz-builder-course"
                data-testid="tutor-quiz-builder-course"
                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                value={courseId}
                onChange={(event) => setCourseId(event.target.value)}
              >
                <option value="">Select a program</option>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>
                    {program.title}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-muted-foreground">
              {selectedIds.length} selected · reorder with the arrows
            </p>
            <ul className="space-y-2" data-testid="tutor-quiz-builder-selected">
              {selectedIds.map((id, index) => {
                const question = byId.get(id);
                return (
                  <li key={id} className="flex flex-col gap-2 rounded-md border p-2 text-sm sm:flex-row sm:items-start">
                    <p className="min-w-0 flex-1 break-words leading-relaxed">
                      <span className="text-xs text-muted-foreground">{index + 1}. </span>
                      {question?.prompt || "Selected question"}
                    </p>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        onClick={() => setSelectedIds((current) => moveSelectedId(current, id, -1))}
                        aria-label="Move up"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        onClick={() => setSelectedIds((current) => moveSelectedId(current, id, 1))}
                        aria-label="Move down"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7"
                        onClick={() => toggle(id)}
                        aria-label="Remove"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        <DialogFooter>
          <Button
            data-testid="tutor-quiz-builder-save"
            disabled={
              createQuiz.isPending || !title.trim() || !courseId || selectedIds.length === 0
            }
            onClick={() =>
              createQuiz.mutate(
                { courseId, title: title.trim(), bankQuestionIds: selectedIds },
                {
                  onSuccess: (quiz) => {
                    reset();
                    onOpenChange(false);
                    onCreated(quiz);
                  },
                  onError: (error) => onError(errorText(error)),
                },
              )
            }
          >
            {createQuiz.isPending ? "Saving…" : "Save reusable quiz"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
