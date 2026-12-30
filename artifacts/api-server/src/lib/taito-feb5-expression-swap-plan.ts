import { isTaitoTerm3ExpressionSourceKey } from "./taito-term3-expression.ts";
import {
  isHardSatBankItem,
  isOfficialModule2BankItem,
  satSection,
} from "./sat-set-difficulty.ts";

/** Taito Goto. */
export const TAITO_TERM3_CLIENT_USER_ID =
  "1c8c622f-a75f-471c-9b5e-34e136905118";
/** Fri Feb 5, 2027, 9–10 PM JST. */
export const TAITO_FEB5_SESSION_ID = "a428ba4e-c85a-40dd-9196-cde27aaa429c";
export const TAITO_FEB5_ASSIGNMENT_PREFIX = "0d83a3ea";
export const TAITO_FEB5_QUIZ_COUNT = 20;
export const TAITO_FEB5_SWAP_TRANSITIONS = 4;
export const TAITO_FEB5_SWAP_SYNTHESIS = 4;
export const TAITO_FEB5_SWAP_CONVENTIONS = 8;

const CONVENTIONS = new Set(["Boundaries", "Form, Structure, and Sense"]);

export type Feb5QuizItem = {
  questionId: string;
  sourceKey: string;
  skill: string;
  prompt: string;
  stimulus: string | null;
  choices: unknown;
  module?: number | null;
  questionNumber?: number | null;
  section?: string | null;
  sourceKind?: string | null;
};

export type Feb5SwapCandidate = {
  bankId: string;
  sourceKey: string;
  skill: string;
  prompt: string;
  stimulus: string | null;
  choices: unknown;
  official: boolean;
  examFamily?: string | null;
  practiceTestNumber?: number | null;
};

const GENERIC_SKILLS = new Set([
  "reading and writing",
  "sat reading and writing",
  "sat reading & writing",
  "skill not in extract",
  "skill not in pdf",
]);

const EXCLUDED_OFFICIAL_PRACTICE_TESTS = new Set([4, 5, 6]);

export function collapseQuizText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function isGenericSkill(skill: string): boolean {
  return GENERIC_SKILLS.has(skill.trim().toLowerCase());
}

export function practiceTestFromSourceKey(
  sourceKey: string | null | undefined,
): number | null {
  const match = /(?:^|-)(?:sat-)?pt(\d+)\b/i.exec(sourceKey ?? "");
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

export function isSatExamFamily(
  examFamily: string | null | undefined,
): boolean {
  return (examFamily ?? "").trim().toLowerCase() === "sat";
}

export function isPsatSourceKey(sourceKey: string | null | undefined): boolean {
  return /^psat[-_]/i.test(sourceKey ?? "");
}

export type Feb5SwapPlan =
  | { action: "unchanged"; reason: string; items: Feb5QuizItem[] }
  | { action: "blocked"; reason: string; items: Feb5QuizItem[] }
  | {
      action: "replace";
      reason: string;
      keep: Feb5QuizItem[];
      remove: Feb5QuizItem[];
      add: Feb5SwapCandidate[];
      next: Array<Feb5QuizItem | Feb5SwapCandidate>;
    };

export function skillFromPrompt(
  prompt: string | null | undefined,
  skill: string | null | undefined,
  stimulus?: string | null,
): string {
  const labeled = (skill ?? "").trim();
  if (labeled && !isGenericSkill(labeled)) return labeled;
  const text = collapseQuizText(`${prompt ?? ""} ${stimulus ?? ""}`);
  if (/most logical transition/i.test(text)) return "Transitions";
  if (/relevant information from the notes/i.test(text))
    return "Rhetorical Synthesis";
  if (/conventions of Standard English/i.test(text))
    return "Standard English Conventions";
  if (/most logically completes the text/i.test(text)) return "Inferences";
  return labeled;
}

export function isHardExpressionCandidate(item: {
  sourceKey?: string | null;
  sourceKind?: string | null;
  examFamily?: string | null;
  practiceTestNumber?: number | null;
  section?: string | null;
  module?: number | null;
  questionNumber?: number | null;
  skill?: string | null;
  prompt?: string | null;
  stimulus?: string | null;
}): boolean {
  const skill = skillFromPrompt(item.prompt, item.skill, item.stimulus);
  if (skill !== "Transitions" && skill !== "Rhetorical Synthesis") return false;
  if (satSection(item.section) !== "rw") return false;
  if (isTaitoTerm3ExpressionSourceKey(item.sourceKey)) return true;
  if ((item.sourceKind ?? "").trim().toLowerCase() === "original_hard")
    return false;
  if (!isSatExamFamily(item.examFamily)) return false;
  if (isPsatSourceKey(item.sourceKey)) return false;
  const practiceTest =
    item.practiceTestNumber ?? practiceTestFromSourceKey(item.sourceKey);
  if (
    practiceTest != null &&
    EXCLUDED_OFFICIAL_PRACTICE_TESTS.has(practiceTest)
  )
    return false;
  if (
    !isOfficialModule2BankItem({ section: item.section, module: item.module })
  )
    return false;
  return isHardSatBankItem({
    section: item.section,
    module: item.module,
    questionNumber: item.questionNumber,
  });
}

function skillCounts(
  items: readonly { skill: string }[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[item.skill] = (counts[item.skill] ?? 0) + 1;
  return counts;
}

export function feb5QuizAlreadySwapped(
  items: readonly Feb5QuizItem[],
): boolean {
  if (items.length !== TAITO_FEB5_QUIZ_COUNT) return false;
  const counts = skillCounts(
    items.map((item) => ({
      skill: skillFromPrompt(item.prompt, item.skill, item.stimulus),
    })),
  );
  const transitions = counts.Transitions ?? 0;
  const synthesis = counts["Rhetorical Synthesis"] ?? 0;
  const inferences = counts.Inferences ?? 0;
  const boundaries = counts.Boundaries ?? 0;
  const form = counts["Form, Structure, and Sense"] ?? 0;
  const unlabeled = counts["Standard English Conventions"] ?? 0;
  const conventions = boundaries + form + unlabeled;
  return (
    transitions >= TAITO_FEB5_SWAP_TRANSITIONS &&
    synthesis >= TAITO_FEB5_SWAP_SYNTHESIS &&
    inferences === 3 &&
    conventions >= 2 &&
    conventions + inferences + transitions + synthesis === TAITO_FEB5_QUIZ_COUNT
  );
}

function isConventionsSkill(skill: string): boolean {
  return CONVENTIONS.has(skill) || skill === "Standard English Conventions";
}

function pickConventionsToRemove(
  items: readonly Feb5QuizItem[],
): Feb5QuizItem[] {
  const boundaries = items.filter((item) => item.skill === "Boundaries");
  const form = items.filter(
    (item) => item.skill === "Form, Structure, and Sense",
  );
  const unlabeled = items.filter(
    (item) => item.skill === "Standard English Conventions",
  );
  const remove: Feb5QuizItem[] = [];
  if (boundaries.length + form.length >= TAITO_FEB5_SWAP_CONVENTIONS + 2) {
    const takeBoundaries = Math.min(4, Math.max(0, boundaries.length - 1));
    const takeForm = Math.min(
      TAITO_FEB5_SWAP_CONVENTIONS - takeBoundaries,
      Math.max(0, form.length - 1),
    );
    remove.push(...boundaries.slice(-takeBoundaries));
    remove.push(...form.slice(-takeForm));
  } else {
    const pool = [...boundaries, ...form, ...unlabeled];
    const keepEach = new Map<string, number>();
    for (const item of pool)
      keepEach.set(item.skill, (keepEach.get(item.skill) ?? 0) + 1);
    for (const item of [...pool].reverse()) {
      if (remove.length >= TAITO_FEB5_SWAP_CONVENTIONS) break;
      const left = keepEach.get(item.skill) ?? 0;
      if (left <= 1 && pool.some((row) => row.skill !== item.skill)) continue;
      remove.push(item);
      keepEach.set(item.skill, left - 1);
    }
  }
  if (remove.length < TAITO_FEB5_SWAP_CONVENTIONS) {
    const leftover = items.filter(
      (item) =>
        isConventionsSkill(item.skill) &&
        !remove.some((row) => row.questionId === item.questionId),
    );
    for (const item of leftover) {
      if (remove.length >= TAITO_FEB5_SWAP_CONVENTIONS) break;
      const remainingSame = leftover.filter(
        (row) =>
          row.skill === item.skill &&
          !remove.some((picked) => picked.questionId === row.questionId),
      ).length;
      if (remainingSame <= 1) continue;
      remove.push(item);
    }
  }
  return remove.slice(0, TAITO_FEB5_SWAP_CONVENTIONS);
}

function pickSkill(
  pool: readonly Feb5SwapCandidate[],
  skill: string,
  count: number,
  used: Set<string>,
): Feb5SwapCandidate[] {
  const original = pool.filter(
    (item) =>
      item.skill === skill &&
      !item.official &&
      isTaitoTerm3ExpressionSourceKey(item.sourceKey) &&
      !used.has(item.sourceKey),
  );
  const official = pool.filter(
    (item) =>
      item.skill === skill &&
      item.official &&
      isSatExamFamily(item.examFamily ?? "sat") &&
      !isPsatSourceKey(item.sourceKey) &&
      !used.has(item.sourceKey),
  );
  const picked: Feb5SwapCandidate[] = [];
  for (const item of [...original, ...official]) {
    if (picked.length >= count) break;
    picked.push(item);
    used.add(item.sourceKey);
  }
  return picked;
}

/**
 * Plan the Feb 5 swap. Term 3 original hard items are preferred; unused
 * official SAT Module 2 hard items outside practice tests 4–6 fill any gap.
 * PSAT items stay out. Conventions that stay keep a mix when both subtypes
 * are labeled. Inferences stay.
 */
export function planTaitoFeb5ExpressionSwap(input: {
  attemptCount: number;
  items: readonly Feb5QuizItem[];
  candidates: readonly Feb5SwapCandidate[];
}): Feb5SwapPlan {
  const items = input.items.map((item) => ({
    ...item,
    skill: skillFromPrompt(item.prompt, item.skill, item.stimulus),
  }));
  if (input.attemptCount > 0) {
    return { action: "blocked", reason: "attempted", items };
  }
  if (feb5QuizAlreadySwapped(items)) {
    return { action: "unchanged", reason: "already-swapped", items };
  }
  if (items.length !== TAITO_FEB5_QUIZ_COUNT) {
    return { action: "blocked", reason: "unexpected-count", items };
  }
  const remove = pickConventionsToRemove(items);
  if (remove.length !== TAITO_FEB5_SWAP_CONVENTIONS) {
    return { action: "blocked", reason: "conventions-shortfall", items };
  }
  const used = new Set(items.map((item) => item.sourceKey));
  const transitions = pickSkill(
    input.candidates,
    "Transitions",
    TAITO_FEB5_SWAP_TRANSITIONS,
    used,
  );
  const synthesis = pickSkill(
    input.candidates,
    "Rhetorical Synthesis",
    TAITO_FEB5_SWAP_SYNTHESIS,
    used,
  );
  if (
    transitions.length !== TAITO_FEB5_SWAP_TRANSITIONS ||
    synthesis.length !== TAITO_FEB5_SWAP_SYNTHESIS
  ) {
    return { action: "blocked", reason: "expression-shortfall", items };
  }
  const removeIds = new Set(remove.map((item) => item.questionId));
  const keep = items.filter((item) => !removeIds.has(item.questionId));
  const add = [...transitions, ...synthesis];
  return {
    action: "replace",
    reason: "swap-conventions-for-expression",
    keep,
    remove,
    add,
    next: [...keep, ...add],
  };
}
