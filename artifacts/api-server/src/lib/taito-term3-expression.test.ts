import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { isStudentAnswerableQuizQuestion } from "../../../accepted-admissions/src/lib/quiz-figure-primary.ts";
import {
  auditStudentQuizItem,
  isStudentUsableServedQuestion,
} from "./sat-bank-diagnostic-quality.ts";
import { oct30HardRwItems } from "./oct30-hard-rw.ts";
import { originalHardRwItems } from "./original-hard-sat.ts";
import {
  parseCollegeBoardPayload,
  resolveCollegeBoardRoot,
} from "./sat-bank-import.ts";
import { questionContentFingerprint } from "./student-question-fingerprint.ts";
import {
  ORIGINAL_HARD_SAT_DATES,
  hardSatStudentFacing,
  isRenderableHardSatItem,
  planHardSatSessionSets,
  toRenderableHardSatInput,
  type HardSatCandidate,
} from "./sat-set-difficulty.ts";
import {
  TAITO_TERM3_EXPRESSION_COUNT,
  TAITO_TERM3_SYNTHESIS_COUNT,
  TAITO_TERM3_TRANSITIONS_COUNT,
  isTaitoTerm3ExpressionSourceKey,
  taitoTerm3ExpressionBankRecords,
  taitoTerm3ExpressionItems,
} from "./taito-term3-expression.ts";
import {
  TAITO_FEB5_ASSIGNMENT_PREFIX,
  TAITO_FEB5_QUIZ_COUNT,
  TAITO_FEB5_SESSION_ID,
  TAITO_TERM3_CLIENT_USER_ID,
  feb5QuizAlreadySwapped,
  isHardExpressionCandidate,
  planTaitoFeb5ExpressionSwap,
  skillFromPrompt,
  type Feb5QuizItem,
  type Feb5SwapCandidate,
} from "./taito-feb5-expression-swap-plan.ts";

function facingInput(
  item: ReturnType<typeof taitoTerm3ExpressionItems>[number],
) {
  return toRenderableHardSatInput({
    id: item.sourceKey,
    sourceKey: item.sourceKey,
    examFamily: "sat",
    sourceKind: "original_hard",
    section: "rw",
    module: 2,
    questionNumber: item.questionNumber,
    prompt: item.prompt,
    stimulus: item.stimulus,
    choices: item.choices,
    figures: [],
    questionType: "mcq",
    correctAnswer: item.correctAnswer,
    officialExplanation: item.explanation,
    domain: item.domain,
    skill: item.skill,
    difficulty: "H",
  });
}

async function walkJsonl(dir: string): Promise<string[]> {
  const found: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await walkJsonl(full)));
    else if (
      entry.name.endsWith(".jsonl") &&
      !/sample-extract/i.test(entry.name)
    )
      found.push(full);
  }
  return found;
}

function quizItem(
  index: number,
  skill: string,
  sourceKey = `sat-pt4-rw-m2-q${15 + index}`,
): Feb5QuizItem {
  return {
    questionId: `q-${index}`,
    sourceKey,
    skill,
    prompt: `${skill} item ${index}`,
    stimulus: `Stimulus ${index}`,
    choices: [
      { id: "a", text: "A" },
      { id: "b", text: "B" },
      { id: "c", text: "C" },
      { id: "d", text: "D" },
    ],
  };
}

function candidate(
  skill: string,
  sourceKey: string,
  official: boolean,
  examFamily = "sat",
): Feb5SwapCandidate {
  return {
    bankId: `bank-${sourceKey}`,
    sourceKey,
    skill,
    prompt: `${skill} ${sourceKey}`,
    stimulus: `Notes for ${sourceKey}`,
    choices: [
      { id: "a", text: "A" },
      { id: "b", text: "B" },
      { id: "c", text: "C" },
      { id: "d", text: "D" },
    ],
    official,
    examFamily,
  };
}

test("Term 3 originals are 20 hard Transitions and 20 Rhetorical Synthesis items", async () => {
  const items = taitoTerm3ExpressionItems();
  const records = taitoTerm3ExpressionBankRecords();
  assert.equal(items.length, TAITO_TERM3_EXPRESSION_COUNT);
  assert.equal(records.length, TAITO_TERM3_EXPRESSION_COUNT);
  assert.equal(
    items.filter((item) => item.skill === "Transitions").length,
    TAITO_TERM3_TRANSITIONS_COUNT,
  );
  assert.equal(
    items.filter((item) => item.skill === "Rhetorical Synthesis").length,
    TAITO_TERM3_SYNTHESIS_COUNT,
  );
  assert.equal(
    new Set(items.map((item) => item.sourceKey)).size,
    TAITO_TERM3_EXPRESSION_COUNT,
  );
  assert.equal(
    new Set(items.map((item) => questionContentFingerprint(item))).size,
    TAITO_TERM3_EXPRESSION_COUNT,
  );
  assert.ok(
    !(ORIGINAL_HARD_SAT_DATES as readonly string[]).includes("2027-02-05"),
  );

  const existing = [
    ...originalHardRwItems().map((item) => questionContentFingerprint(item)),
    ...oct30HardRwItems().map((item) => questionContentFingerprint(item)),
  ];
  const existingKeys = new Set([
    ...originalHardRwItems().map((item) => item.sourceKey),
    ...oct30HardRwItems().map((item) => item.sourceKey),
  ]);
  const root = resolveCollegeBoardRoot();
  for (const file of await walkJsonl(root)) {
    const parsed = parseCollegeBoardPayload(await readFile(file, "utf8"), file);
    for (const record of parsed.records) {
      existing.push(
        questionContentFingerprint({
          prompt: record.prompt,
          stimulus: record.stimulus,
          choices: record.choices,
        }),
      );
      existingKeys.add(record.sourceKey);
    }
  }
  const existingPrints = new Set(existing);

  const letters = { a: 0, b: 0, c: 0, d: 0 };
  for (const item of items) {
    letters[item.correctAnswer as "a" | "b" | "c" | "d"] += 1;
    assert.equal(
      isTaitoTerm3ExpressionSourceKey(item.sourceKey),
      true,
      item.sourceKey,
    );
    assert.equal(existingKeys.has(item.sourceKey), false, item.sourceKey);
    assert.equal(
      existingPrints.has(questionContentFingerprint(item)),
      false,
      item.sourceKey,
    );
    assert.equal(item.domain, "Expression of Ideas");
    assert.ok(item.explanation.length > 40, item.sourceKey);
    const keyed = item.choices.find(
      (choice) => choice.id === item.correctAnswer,
    );
    assert.equal(keyed?.text, item.correctText, item.sourceKey);
    assert.equal(
      new Set(item.choices.map((choice) => choice.text)).size,
      4,
      item.sourceKey,
    );
    const record = records.find((row) => row.sourceKey === item.sourceKey);
    assert.ok(record, item.sourceKey);
    assert.equal(record.sourceKind, "original_hard");
    assert.equal(record.module, 2);
    assert.equal(record.section, "rw");
    assert.equal(record.skill, item.skill);
    assert.equal(record.domain, "Expression of Ideas");
    assert.deepEqual(record.figures, []);
    const facing = facingInput(item);
    const audit = auditStudentQuizItem({
      id: item.sourceKey,
      sourceKey: item.sourceKey,
      examFamily: "sat",
      section: "rw",
      module: 2,
      questionNumber: item.questionNumber,
      prompt: item.prompt,
      stimulus: item.stimulus,
      choices: item.choices,
      figures: [],
      questionType: "mcq",
      correctAnswer: item.correctAnswer,
      skill: item.skill,
      domain: item.domain,
    });
    assert.deepEqual(
      audit.reasons,
      [],
      `${item.sourceKey} ${audit.reasons.join(",")}`,
    );
    assert.equal(isRenderableHardSatItem(facing), true, item.sourceKey);
    assert.ok(hardSatStudentFacing(facing), item.sourceKey);
    assert.equal(
      isStudentUsableServedQuestion({
        id: item.sourceKey,
        prompt: item.prompt,
        stimulus: item.stimulus,
        choices: item.choices,
        questionType: "mcq",
        correctAnswer: item.correctAnswer,
        examFamily: "sat",
        section: "rw",
        skill: item.skill,
        domain: item.domain,
      }),
      true,
      item.sourceKey,
    );
    assert.equal(
      isStudentAnswerableQuizQuestion({
        prompt: item.prompt,
        stimulus: item.stimulus,
        choices: item.choices,
        questionType: "mcq",
      }),
      true,
      item.sourceKey,
    );
    if (item.skill === "Rhetorical Synthesis") {
      const notes = item.stimulus
        .split("\n")
        .filter((line) => line.startsWith("- "));
      assert.ok(
        notes.length >= 5 && notes.length <= 6,
        `${item.sourceKey} ${notes.length} notes`,
      );
      assert.match(item.prompt, /student wants to/i);
      assert.equal(/\bonly\b/i.test(item.prompt), false, item.prompt);
    }
    if (item.skill === "Transitions") {
      assert.equal(item.stimulus.split("___").length - 1, 1, item.sourceKey);
      assert.match(item.prompt, /most logical transition/);
    }
  }
  for (const count of Object.values(letters)) {
    assert.equal(count, 10, `key balance ${JSON.stringify(letters)}`);
  }

  const planned = planHardSatSessionSets(
    items.map((item): HardSatCandidate => ({
      id: item.sourceKey,
      sourceKey: item.sourceKey,
      sourceKind: "original_hard",
      section: "rw",
      module: 2,
      questionNumber: item.questionNumber,
      practiceTestNumber: null,
    })),
    { preworkTarget: 4, preworkMax: 4, inSessionMax: 2, sections: ["rw"] },
  );
  assert.equal(planned.inSession.length, 0);
  assert.equal(planned.prework.length, 0);
});

test("Feb 5 swap stays on one unattempted 20-question quiz and prefers Term 3 originals", () => {
  const before: Feb5QuizItem[] = [
    ...Array.from({ length: 8 }, (_, index) => quizItem(index, "Boundaries")),
    ...Array.from({ length: 9 }, (_, index) =>
      quizItem(index + 8, "Form, Structure, and Sense"),
    ),
    ...Array.from({ length: 3 }, (_, index) =>
      quizItem(index + 17, "Inferences"),
    ),
  ];
  const candidates: Feb5SwapCandidate[] = [
    candidate("Transitions", "sat-pt11-rw-m2-q21", true),
    candidate("Transitions", "sat-pt10-rw-m2-q22", true),
    candidate("Rhetorical Synthesis", "sat-pt9-rw-m2-q23", true),
    candidate("Rhetorical Synthesis", "sat-pt8-rw-m2-q24", true),
    candidate("Rhetorical Synthesis", "sat-pt7-rw-m2-q25", true),
    candidate("Rhetorical Synthesis", "sat-pt6-rw-m2-q26", true),
    ...taitoTerm3ExpressionItems().map((item) =>
      candidate(item.skill, item.sourceKey, false),
    ),
  ];
  const blocked = planTaitoFeb5ExpressionSwap({
    attemptCount: 1,
    items: before,
    candidates,
  });
  assert.equal(blocked.action, "blocked");
  assert.equal(blocked.reason, "attempted");

  const planned = planTaitoFeb5ExpressionSwap({
    attemptCount: 0,
    items: before,
    candidates,
  });
  assert.equal(planned.action, "replace");
  if (planned.action !== "replace") return;
  assert.equal(planned.next.length, TAITO_FEB5_QUIZ_COUNT);
  assert.equal(planned.remove.length, 8);
  assert.equal(
    planned.keep.filter((item) => item.skill === "Inferences").length,
    3,
  );
  assert.ok(planned.keep.some((item) => item.skill === "Boundaries"));
  assert.ok(
    planned.keep.some((item) => item.skill === "Form, Structure, and Sense"),
  );
  assert.equal(
    planned.add.filter((item) => item.skill === "Transitions").length,
    4,
  );
  assert.equal(
    planned.add.filter((item) => item.skill === "Rhetorical Synthesis").length,
    4,
  );
  assert.equal(planned.add.filter((item) => item.official).length, 0);
  assert.equal(
    planned.add.every((item) =>
      item.sourceKey.startsWith("original-hard-taito-term3-rw-"),
    ),
    true,
  );
  const after = planned.next.map((item, index) =>
    "questionId" in item ? item : quizItem(index, item.skill, item.sourceKey),
  );
  assert.equal(feb5QuizAlreadySwapped(after), true);
  const again = planTaitoFeb5ExpressionSwap({
    attemptCount: 0,
    items: after,
    candidates,
  });
  assert.equal(again.action, "unchanged");

  const source = readFileSync(
    new URL("./taito-feb5-expression-swap.ts", import.meta.url),
    "utf8",
  );
  const planSource = readFileSync(
    new URL("./taito-feb5-expression-swap-plan.ts", import.meta.url),
    "utf8",
  );
  const boot = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
  assert.match(planSource, /TAITO_FEB5_SESSION_ID/);
  assert.match(planSource, /a428ba4e-c85a-40dd-9196-cde27aaa429c/);
  assert.match(planSource, /0d83a3ea/);
  assert.match(planSource, /1c8c622f-a75f-471c-9b5e-34e136905118/);
  assert.match(planSource, /attemptCount > 0/);
  assert.match(source, /for update/);
  assert.match(source, /hardChallengeReserve/);
  assert.doesNotMatch(
    source,
    /sendEmail|nodemailer|resend|clerkClient|@clerk\//i,
  );
  assert.match(boot, /ensureTaitoFeb5ExpressionSwap/);
  assert.equal(TAITO_FEB5_SESSION_ID, "a428ba4e-c85a-40dd-9196-cde27aaa429c");
  assert.equal(TAITO_FEB5_ASSIGNMENT_PREFIX, "0d83a3ea");
  assert.equal(
    TAITO_TERM3_CLIENT_USER_ID,
    "1c8c622f-a75f-471c-9b5e-34e136905118",
  );
  const ensure = source.slice(
    source.indexOf("export async function ensureTaitoFeb5ExpressionSwap"),
  );
  assert.match(ensure, /session\.clientUserId !== TAITO_TERM3_CLIENT_USER_ID/);
  assert.match(ensure, /row\.id\.startsWith\(TAITO_FEB5_ASSIGNMENT_PREFIX\)/);
  assert.doesNotMatch(ensure, /michelle|sophia|neel/i);
  const duplicateAt = ensure.indexOf("duplicate-content");
  const materializeAt = ensure.indexOf("materializeHardSatQuestion");
  assert.ok(duplicateAt >= 0 && materializeAt > duplicateAt);
  assert.match(source, /examFamily/);
  assert.match(planSource, /isSatExamFamily/);
  assert.match(planSource, /psat/);
});

test("generic Reading and Writing labels and newline prompts still classify the Feb 5 quiz", () => {
  assert.equal(
    skillFromPrompt(
      "Which choice completes the text so that it conforms\nto the conventions of Standard English?",
      "Reading and Writing",
    ),
    "Standard English Conventions",
  );
  assert.equal(
    skillFromPrompt(
      "Which choice completes the text with the most\nlogical transition?",
      "Reading and Writing",
    ),
    "Transitions",
  );
  assert.equal(
    skillFromPrompt(
      "Which choice most effectively uses relevant information from the\nnotes to accomplish this goal?",
      "Reading and Writing",
    ),
    "Rhetorical Synthesis",
  );
  assert.equal(
    skillFromPrompt(
      "Which choice most logically completes\nthe text?",
      "Reading and Writing",
    ),
    "Inferences",
  );

  const before: Feb5QuizItem[] = [
    ...Array.from({ length: 8 }, (_, index) => ({
      ...quizItem(index, "Reading and Writing", `sat-pt8-rw-m2-q${15 + index}`),
      prompt:
        "Which choice completes the text so that it conforms\nto the conventions of Standard English?",
    })),
    ...Array.from({ length: 9 }, (_, index) => ({
      ...quizItem(
        index + 8,
        "Reading and Writing",
        `sat-pt9-rw-m2-q${15 + index}`,
      ),
      prompt:
        "Which choice completes the text so that it conforms\nto the conventions of Standard English?",
    })),
    ...Array.from({ length: 3 }, (_, index) => ({
      ...quizItem(
        index + 17,
        "Reading and Writing",
        `sat-pt10-rw-m2-q${15 + index}`,
      ),
      prompt: "Which choice most logically completes\nthe text?",
    })),
  ];
  const originals = taitoTerm3ExpressionItems();
  const candidates = originals.map((item) => ({
    ...candidate(item.skill, item.sourceKey, false),
    prompt: item.prompt,
    stimulus: item.stimulus,
    choices: item.choices,
  }));
  const planned = planTaitoFeb5ExpressionSwap({
    attemptCount: 0,
    items: before,
    candidates,
  });
  assert.equal(planned.action, "replace");
  if (planned.action !== "replace") return;
  assert.equal(planned.next.length, 20);
  assert.equal(planned.remove.length, 8);

  const after: Feb5QuizItem[] = planned.next.map((item, index) =>
    "questionId" in item
      ? {
          ...item,
          skill: "Reading and Writing",
          prompt: item.prompt,
        }
      : {
          ...quizItem(index, "Reading and Writing", item.sourceKey),
          prompt: item.prompt,
          stimulus: item.stimulus,
        },
  );
  assert.equal(feb5QuizAlreadySwapped(after), true);
  const again = planTaitoFeb5ExpressionSwap({
    attemptCount: 0,
    items: after,
    candidates,
  });
  assert.equal(again.action, "unchanged");
  assert.equal(again.reason, "already-swapped");
});

test("Feb 5 candidates stay on SAT and skip PSAT plus practice tests 4 through 6", () => {
  assert.equal(
    isHardExpressionCandidate({
      sourceKey: "psat_nmsqt_10-pt3-rw-m2-q29",
      sourceKind: "official_extract",
      examFamily: "psat",
      practiceTestNumber: 3,
      section: "rw",
      module: 2,
      questionNumber: 29,
      skill: "Reading and Writing",
      prompt:
        "Which choice completes the text with the most\nlogical transition?",
    }),
    false,
  );
  assert.equal(
    isHardExpressionCandidate({
      sourceKey: "sat-pt4-rw-m2-q21",
      sourceKind: "official_extract",
      examFamily: "sat",
      practiceTestNumber: 4,
      section: "rw",
      module: 2,
      questionNumber: 21,
      skill: "Reading and Writing",
      prompt:
        "Which choice completes the text with the most logical transition?",
    }),
    false,
  );
  assert.equal(
    isHardExpressionCandidate({
      sourceKey: "sat-pt8-rw-m2-q21",
      sourceKind: "official_extract",
      examFamily: "sat",
      practiceTestNumber: 8,
      section: "rw",
      module: 2,
      questionNumber: 21,
      skill: "Reading and Writing",
      prompt:
        "Which choice completes the text with the most\nlogical transition?",
    }),
    true,
  );
  assert.equal(
    isHardExpressionCandidate({
      sourceKey: "original-hard-taito-term3-rw-15",
      sourceKind: "original_hard",
      examFamily: "sat",
      section: "rw",
      module: 2,
      questionNumber: 15,
      skill: "Transitions",
      prompt:
        "Which choice completes the text with the most logical transition?",
    }),
    true,
  );

  const before: Feb5QuizItem[] = [
    ...Array.from({ length: 8 }, (_, index) => quizItem(index, "Boundaries")),
    ...Array.from({ length: 9 }, (_, index) =>
      quizItem(index + 8, "Form, Structure, and Sense"),
    ),
    ...Array.from({ length: 3 }, (_, index) =>
      quizItem(index + 17, "Inferences"),
    ),
  ];
  const planned = planTaitoFeb5ExpressionSwap({
    attemptCount: 0,
    items: before,
    candidates: [
      candidate("Transitions", "psat_nmsqt_10-pt3-rw-m2-q29", true, "psat"),
      candidate("Rhetorical Synthesis", "psat-pt1-rw-m2-q22", true, "psat"),
      candidate("Transitions", "sat-pt11-rw-m2-q21", true, "sat"),
      candidate("Rhetorical Synthesis", "sat-pt10-rw-m2-q22", true, "sat"),
    ],
  });
  assert.equal(planned.action, "blocked");
  assert.equal(planned.reason, "expression-shortfall");
});

test("rewritten rw-35 and rw-36 are not Oct 30 noun-swaps", () => {
  const items = taitoTerm3ExpressionItems();
  const meadow = items.find(
    (item) => item.sourceKey === "original-hard-taito-term3-rw-35",
  );
  const address = items.find(
    (item) => item.sourceKey === "original-hard-taito-term3-rw-36",
  );
  assert.ok(meadow);
  assert.ok(address);
  assert.match(meadow.stimulus, /Millrace Meadow/);
  assert.match(address.stimulus, /Helen Cho/);
  assert.equal(
    /finer scale|timber slip|springhouse|bleached|kelp canopy/i.test(
      meadow.stimulus,
    ),
    false,
  );
  assert.equal(
    /bleached|kelp canopy|shaded cove|deep ledge/i.test(address.stimulus),
    false,
  );
  const oct30 = oct30HardRwItems()
    .filter((item) => item.skill === "Rhetorical Synthesis")
    .map((item) => item.stimulus)
    .join("\n");
  assert.equal(oct30.includes("Millrace Meadow"), false);
  assert.equal(oct30.includes("Helen Cho"), false);
});

test("unchanged bank upserts skip updated_at rewrites", () => {
  const service = readFileSync(
    new URL("./sat-bank-service.ts", import.meta.url),
    "utf8",
  );
  const upsert = service.slice(
    service.indexOf("export async function upsertBankRecords"),
    service.indexOf("function stableJson"),
  );
  assert.match(upsert, /bankRecordMatchesExisting/);
  assert.match(upsert, /continue;/);
});
