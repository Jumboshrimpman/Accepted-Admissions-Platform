import type {
  BankChoice,
  ExtractGaps,
  ParsedBankRecord,
} from "./sat-bank-import.ts";
import { TAITO_TERM3_EXPRESSION_DRAFTS } from "./taito-term3-expression-drafts.ts";

/**
 * Original hard Transitions and Rhetorical Synthesis items for Taito's 2027
 * Term 3 bank. Nothing here assigns a session set.
 */

export const TAITO_TERM3_EXPRESSION_COUNT = 40;
export const TAITO_TERM3_TRANSITIONS_COUNT = 20;
export const TAITO_TERM3_SYNTHESIS_COUNT = 20;
export const TAITO_TERM3_EXPRESSION_SOURCE_PREFIX =
  "original-hard-taito-term3-rw-";

const GAPS: ExtractGaps = {
  skillDifficultyAbsent: false,
  missingPrompt: false,
  missingChoices: false,
  figuresIncomplete: false,
  spr: false,
  figurePrimary: false,
  notes: [],
};
const LETTERS = ["a", "b", "c", "d"] as const;

export type TaitoTerm3ExpressionItem = {
  sourceKey: string;
  questionNumber: number;
  section: "rw";
  prompt: string;
  stimulus: string;
  choices: BankChoice[];
  correctAnswer: string;
  correctText: string;
  explanation: string;
  difficultyNote: string;
  domain: string;
  skill: "Transitions" | "Rhetorical Synthesis";
};

function hashSeed(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  let mixed = hash >>> 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x7feb352d);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x846ca68b);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

function shuffleWithSeed<T>(items: readonly T[], seedId: string): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const mixed = hashSeed(`${seedId}:${index}`) || 1;
    const swap = Math.floor((mixed / 4294967296) * (index + 1));
    const hold = copy[index]!;
    copy[index] = copy[swap]!;
    copy[swap] = hold;
  }
  return copy;
}

function placedChoices(
  correct: string,
  distractors: readonly string[],
  slot: number,
  id: string,
): { choices: BankChoice[]; correctAnswer: string } {
  if (distractors.length !== 3) throw new Error("Expected three distractors.");
  if (distractors.includes(correct) || new Set(distractors).size !== 3) {
    throw new Error(`Distractors collided with ${correct}.`);
  }
  if (slot < 0 || slot > 3) throw new Error(`Bad slot for ${id}.`);
  const rest = shuffleWithSeed(distractors, `${id}:wrongs`);
  const texts = ["", "", "", ""];
  texts[slot] = correct;
  let next = 0;
  for (let index = 0; index < texts.length; index += 1) {
    if (texts[index]) continue;
    texts[index] = rest[next]!;
    next += 1;
  }
  return {
    choices: texts.map((text, index) => ({
      id: LETTERS[index]!,
      label: LETTERS[index]!.toUpperCase(),
      text,
    })),
    correctAnswer: LETTERS[slot]!,
  };
}

export function taitoTerm3ExpressionSourceKey(questionNumber: number): string {
  return `${TAITO_TERM3_EXPRESSION_SOURCE_PREFIX}${String(questionNumber).padStart(2, "0")}`;
}

export function isTaitoTerm3ExpressionSourceKey(
  sourceKey: string | null | undefined,
): boolean {
  return /^original-hard-taito-term3-rw-\d{2}$/.test(sourceKey ?? "");
}

export function taitoTerm3ExpressionItems(): TaitoTerm3ExpressionItem[] {
  const drafts = TAITO_TERM3_EXPRESSION_DRAFTS;
  if (drafts.length !== TAITO_TERM3_EXPRESSION_COUNT) {
    throw new Error(
      `Expected ${TAITO_TERM3_EXPRESSION_COUNT} Term 3 expression drafts.`,
    );
  }
  const transitions = drafts.filter(
    (draft) => draft.skill === "Transitions",
  ).length;
  const synthesis = drafts.filter(
    (draft) => draft.skill === "Rhetorical Synthesis",
  ).length;
  if (
    transitions !== TAITO_TERM3_TRANSITIONS_COUNT ||
    synthesis !== TAITO_TERM3_SYNTHESIS_COUNT
  ) {
    throw new Error(
      `Expected 20 Transitions and 20 Rhetorical Synthesis drafts.`,
    );
  }
  const slots = shuffleWithSeed(
    Array.from({ length: drafts.length }, (_, index) => index % 4),
    "taito-term3-expression:slots",
  );
  return drafts.map((draft, index) => {
    const questionNumber = index + 15;
    const sourceKey = taitoTerm3ExpressionSourceKey(questionNumber);
    const blanks = draft.stimulus.split("___").length - 1;
    if (draft.skill === "Transitions" && blanks !== 1) {
      throw new Error(`${sourceKey} needs one transition blank.`);
    }
    if (draft.skill === "Rhetorical Synthesis" && blanks !== 0) {
      throw new Error(`${sourceKey} should not use a transition blank.`);
    }
    const slot = slots[index] ?? 0;
    const placed = placedChoices(draft.correct, draft.wrong, slot, sourceKey);
    return {
      sourceKey,
      questionNumber,
      section: "rw" as const,
      prompt: draft.prompt,
      stimulus: draft.stimulus,
      choices: placed.choices,
      correctAnswer: placed.correctAnswer,
      correctText: draft.correct,
      explanation: draft.explanation,
      difficultyNote: draft.note,
      domain: draft.domain,
      skill: draft.skill,
    };
  });
}

export function taitoTerm3ExpressionBankRecords(): ParsedBankRecord[] {
  return taitoTerm3ExpressionItems().map((item) => ({
    sourceKey: item.sourceKey,
    dedupKey: item.sourceKey,
    examFamily: "sat",
    examVariant: "digital",
    practiceTestNumber: null,
    formCode: "original-hard-taito-term3",
    section: "rw",
    module: 2,
    questionNumber: item.questionNumber,
    position: item.questionNumber,
    collectionSlug: "original-hard-sat",
    collectionTitle: "Original hard SAT",
    prompt: item.prompt,
    stimulus: item.stimulus,
    choices: item.choices,
    correctAnswer: item.correctAnswer,
    officialExplanation: item.explanation,
    figures: [],
    scoring: {},
    skill: item.skill,
    domain: item.domain,
    difficulty: "H",
    questionType: "mcq",
    estimatedSeconds: 90,
    sourceKind: "original_hard",
    sourceFiles: {
      origin: "original-hard-sat-taito-term3",
      difficultyNote: item.difficultyNote,
    },
    assets: [],
    extractGaps: GAPS,
    assignable: true,
  }));
}
