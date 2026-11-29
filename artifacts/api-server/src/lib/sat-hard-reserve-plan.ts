import { isOfficialSatExtract } from "./sat-bank-diagnostic-quality.ts";
import { isMichelleOriginalHardSourceKey } from "./michelle-sat-sections.ts";
import { isIeltsContent, isSatExamFamily, michelleSkillRank, satSection } from "./sat-set-difficulty.ts";
import { sessionPreworkDedupeSlot } from "./session-prework-dedupe.ts";

/** Tutor-held hard items for a student who is doing well in the session. */
export const HARD_RESERVE_DEFAULT = 5;
export const HARD_RESERVE_MAX = 10;
export const HARD_CHALLENGE_TITLE_PREFIX = "Hard challenge set (";

export type HardReserveCandidate = {
  id: string;
  sourceKey: string;
  examFamily?: string | null;
  sourceKind?: string | null;
  section?: string | null;
  domain?: string | null;
  /** False when the row is not from the renderable module-2 hard bank. */
  inHardPool?: boolean;
  linkedQuestionId?: string | null;
  prompt?: string | null;
  stimulus?: string | null;
  choices?: unknown;
};

export type HardReservePick<T> = {
  selected: T[];
  target: number;
  shortfall: number;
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

export function hardReserveTarget(requested?: number): number {
  if (requested == null || !Number.isFinite(requested)) return HARD_RESERVE_DEFAULT;
  return Math.min(HARD_RESERVE_MAX, Math.max(HARD_RESERVE_DEFAULT, Math.round(requested)));
}

/** Title carries "Hard" and the attached count. It is not SAT pre-work. */
export function hardChallengeSetTitle(count: number, sessionTitle: string): string {
  return `${HARD_CHALLENGE_TITLE_PREFIX}${count}) — ${sessionTitle}`;
}

export function isHardChallengeSetTitle(title?: string | null): boolean {
  return (title ?? "").trim().toLowerCase().startsWith(HARD_CHALLENGE_TITLE_PREFIX.toLowerCase());
}

/**
 * The reserve is a separate during-session row. The column is the marker.
 * The title remains a backstop for a row written before the column existed.
 */
export function isHardChallengeReserve(row: {
  hardChallengeReserve?: boolean | null;
  title?: string | null;
} | null | undefined): boolean {
  if (!row) return false;
  return row.hardChallengeReserve === true || isHardChallengeSetTitle(row.title);
}

function createdAtMs(value: Date | string | number | null | undefined): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/**
 * Oldest during-session assignment that is not the hard reserve.
 * A session whose only during-session row is the reserve has none yet.
 */
export function resolveDuringSessionAssignment<T extends {
  hardChallengeReserve?: boolean | null;
  title?: string | null;
  createdAt?: Date | string | number | null;
}>(rows: readonly T[]): T | null {
  const candidates = rows.filter((row) => !isHardChallengeReserve(row));
  if (candidates.length === 0) return null;
  return [...candidates].sort((left, right) => createdAtMs(left.createdAt) - createdAtMs(right.createdAt))[0] ?? null;
}

/** Homework copy and hard in-session writes must not land on the reserve. */
export function duringSessionAcceptsSessionWork(row: {
  hardChallengeReserve?: boolean | null;
  title?: string | null;
} | null | undefined): boolean {
  return !isHardChallengeReserve(row);
}

export function decideHardReserveWrite(
  existing: readonly { title?: string | null; status?: string | null; hardChallengeReserve?: boolean | null }[],
): "keep" | "create" {
  const live = existing.some(
    (row) => (row.status ?? "").trim().toLowerCase() !== "archived" && isHardChallengeReserve(row),
  );
  return live ? "keep" : "create";
}

export const HARD_CHALLENGE_FOLD_ACTION = "session_curriculum.hard_challenge_in_session";

export type HardChallengeAssignmentRow = {
  id: string;
  title?: string | null;
  status?: string | null;
  hardChallengeReserve?: boolean | null;
  attemptCount?: number | null;
  createdAt?: Date | string | number | null;
};

/**
 * Future sessions put hard-challenge questions on the one in-session quiz.
 * A live reserve row is left untouched. A quiz with attempts, or a completed
 * quiz, is not changed and does not get a second quiz.
 */
export function planHardChallengeWrite(
  during: readonly HardChallengeAssignmentRow[],
):
  | { action: "keep-reserve"; assignmentId: string }
  | { action: "leave-closed"; assignmentId: string }
  | { action: "attach"; assignmentId: string | null }
  | { action: "publish-and-attach"; assignmentId: string } {
  const live = during.filter((row) => (row.status ?? "").trim().toLowerCase() !== "archived");
  const reserve = live.find((row) => isHardChallengeReserve(row));
  if (reserve) return { action: "keep-reserve", assignmentId: reserve.id };
  const primary = resolveDuringSessionAssignment(live);
  if (!primary) return { action: "attach", assignmentId: null };
  const attempts = Number(primary.attemptCount ?? 0);
  const status = (primary.status ?? "").trim().toLowerCase();
  if ((Number.isFinite(attempts) && attempts > 0) || status === "completed") {
    return { action: "leave-closed", assignmentId: primary.id };
  }
  if (status === "published") return { action: "attach", assignmentId: primary.id };
  return { action: "publish-and-attach", assignmentId: primary.id };
}

/** A hard-challenge write is allowed only when the whole target was filled. */
export function hardChallengeSelectionIsComplete(input: {
  selected: number;
  target: number;
  shortfall: number;
}): boolean {
  return input.target > 0 && input.shortfall === 0 && input.selected === input.target;
}

/**
 * The official in-session target (often 20) or a curated 15-question hard set
 * is already the session's one quiz. Extra hard-challenge items are not added.
 */
export function inSessionQuizIsFullHardSet(input: {
  questionCount: number;
  hardSourceKeyCount: number;
  inSessionTarget: number;
  curatedHardCount?: number;
  curatedFullCount?: number;
}): boolean {
  if (input.questionCount <= 0 || input.hardSourceKeyCount !== input.questionCount) return false;
  if (input.inSessionTarget > 0 && input.questionCount >= input.inSessionTarget) return true;
  const curatedFull = input.curatedFullCount ?? 0;
  return (
    curatedFull > 0 &&
    input.curatedHardCount === input.questionCount &&
    input.questionCount >= curatedFull
  );
}

/** Planned hard-challenge keys that are not already on the student's quizzes. */
export function hardChallengeKeysToAttach(
  plannedSourceKeys: readonly string[],
  presentSourceKeys: ReadonlySet<string>,
): string[] {
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const key of plannedSourceKeys) {
    const trimmed = key.trim();
    if (!trimmed || seen.has(trimmed) || presentSourceKeys.has(trimmed)) continue;
    seen.add(trimmed);
    missing.push(trimmed);
  }
  return missing;
}

export function hardChallengeSourceKeysFromMetadata(metadata: unknown): string[] | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
  const keys = (metadata as { sourceKeys?: unknown }).sourceKeys;
  if (!Array.isArray(keys)) return null;
  const parsed = hardChallengeKeysToAttach(
    keys.filter((key): key is string => typeof key === "string"),
    new Set(),
  );
  return parsed.length > 0 ? parsed : null;
}

/**
 * Seeded draw from the renderable hard bank.
 * Official SAT extracts only. Short pools are returned as-is with a shortfall.
 */
export function selectHardReserve<T extends HardReserveCandidate>(
  items: readonly T[],
  options: {
    seed: string;
    target?: number;
    excludeSourceKeys?: ReadonlySet<string>;
    excludeIds?: ReadonlySet<string>;
    /** Omit for both sections. A single section drops the other. */
    sections?: readonly ("rw" | "math")[] | null;
    /** Allow Michelle's undated original hard items after official extracts. */
    includeMichelleOriginalHard?: boolean;
  },
): HardReservePick<T> {
  const target = hardReserveTarget(options.target);
  const excludeKeys = options.excludeSourceKeys ?? new Set<string>();
  const excludeIds = options.excludeIds ?? new Set<string>();
  const allowed = options.sections?.filter((section) => section === "rw" || section === "math") ?? [];
  const restrict = allowed.length === 1 ? allowed[0] : null;
  const unique = new Map<string, T>();
  for (const item of items) {
    if (!item.sourceKey || unique.has(item.sourceKey)) continue;
    if (item.inHardPool === false) continue;
    if (!isSatExamFamily(item.examFamily) || isIeltsContent(item)) continue;
    const section = satSection(item.section ?? "");
    if (restrict && section !== restrict) continue;
    if (excludeKeys.has(item.sourceKey) || excludeIds.has(item.id)) continue;
    const official = isOfficialSatExtract({
      examFamily: item.examFamily,
      sourceKind: item.sourceKind ?? "official_extract",
    });
    const michelleOriginal =
      options.includeMichelleOriginalHard === true &&
      (item.sourceKind ?? "").trim().toLowerCase() === "original_hard" &&
      isMichelleOriginalHardSourceKey(item.sourceKey);
    if (!official && !michelleOriginal) continue;
    unique.set(item.sourceKey, item);
  }
  const officialItems = [...unique.values()].filter((item) =>
    isOfficialSatExtract({
      examFamily: item.examFamily,
      sourceKind: item.sourceKind ?? "official_extract",
    }),
  );
  const originalItems = [...unique.values()].filter((item) => !officialItems.includes(item));
  const officialOrdered = officialItems.sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));
  const originalOrdered = originalItems.sort((left, right) => left.sourceKey.localeCompare(right.sourceKey));
  const officialPicked = shuffleWithSeed(officialOrdered, `${options.seed}:hard-reserve:official`);
  const originalPicked = shuffleWithSeed(originalOrdered, `${options.seed}:hard-reserve:original`);
  const combined = [...officialPicked, ...originalPicked];
  // Michelle: weak-skill items first; the seeded shuffle order breaks ties.
  const ordered = options.includeMichelleOriginalHard === true
    ? combined
        .map((item, index) => ({ item, index, rank: michelleSkillRank(item) }))
        .sort((left, right) => left.rank - right.rank || left.index - right.index)
        .map((entry) => entry.item)
    : combined;
  const selected = ordered.slice(0, target);
  return { selected, target, shortfall: Math.max(0, target - selected.length) };
}

/** True when a reserve title would be treated as SAT pre-work. It must stay false. */
export function hardChallengeTitleIsPrework(title: string): boolean {
  return sessionPreworkDedupeSlot(title) !== null;
}
