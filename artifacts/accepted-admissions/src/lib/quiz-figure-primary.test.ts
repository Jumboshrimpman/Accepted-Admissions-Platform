import assert from "node:assert/strict";
import test from "node:test";
import { isStudentUsableServedQuestion } from "../../../api-server/src/lib/sat-bank-diagnostic-quality.ts";
import { splitQuizRichText } from "./quiz-rich-text.ts";
import {
  michelleLamasAlignedTableFixtures,
  spacedHeaderTabBodyVariant,
} from "../../../api-server/src/lib/michelle-lamas-aligned-table-fixtures.ts";
import {
  displayAnswerLabel,
  figurePrimaryChoices,
  hasCompleteLetterChoiceText,
  hasUsableChoiceText,
  isAuthoredGridInQuestion,
  isFigurePrimaryQuestion,
  isStudentAnswerableQuizQuestion,
  embeddedQuizTable,
  hasRecoveredQuizTable,
  hasUsableQuizTableData,
  isStudentReadableChoiceText,
  letterMcqChoices,
  looksBrokenMathOcr,
  looksIncompleteMathParens,
  looksCorruptStemOcr,
  looksFailedMathLayoutDump,
  looksGarbledQuizText,
  looksMissingOperatorChoice,
  looksPipeBackslashOcr,
  formatStudentChoiceText,
  formatStudentStemText,
  looksSmashedTableChoice,
  looksCharacterSpacedGarbage,
  looksExplodedOcrTable,
  looksModuleBoilerplateChoice,
  isIeltsListeningQuizItem,
  shouldHideMismatchedQuizFigures,
  shouldHideQuizOcrStem,
  shouldShowQuizChoices,
  stemCitesVisual,
  looksExtractionMarkerBleed,
  looksSmashedAlgebraChoice,
  looksSmashedPiChoice,
  looksSmashedPiToken,
  looksSpacedDecimalChoice,
  looksLeakedNextQuestionChoice,
  looksMalformedFractionChoice,
  looksFlattenedFractionChoice,
  looksGluedInequalityChoice,
  looksGluedMinusSpacing,
  looksSmashedStackedFraction,
  looksSmashedChartHeaders,
  looksSmashedYxToken,
  looksSmashedTrigToken,
  stemCitesMathDataTable,
  stripSatBankFigureComments,
} from "./quiz-figure-primary.ts";

test("strips leaked SAT bank figure comments", () => {
  assert.equal(
    stripSatBankFigureComments("<!-- sat-bank-figures -->\nGraph\n<!-- /sat-bank-figures -->"),
    "Graph",
  );
});

test("treats ASCII scatterplots as garbled quiz text", () => {
  assert.equal(looksGarbledQuizText("10+-+-+-+--i------,f-----+---+---+"), true);
  assert.equal(looksGarbledQuizText("Which value of x satisfies the equation?"), false);
});

test("incomplete A/B-only sets and empty A–D are not student-answerable", () => {
  assert.equal(
    hasCompleteLetterChoiceText([
      { id: "a", label: "A", text: "2/29" },
      { id: "b", label: "B", text: "2/58" },
    ]),
    false,
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "An isosceles right triangle has a hypotenuse of length 58 inches. What is the perimeter, in inches, of this triangle?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "2/29" },
        { id: "b", label: "B", text: "2/58" },
      ],
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "14x = 2 w + 19 7y The given equation relates w, x, and y. Which equation correctly expresses w in terms of x and y ? f(x)",
      stimulus: null,
      choices: [],
      questionType: "mcq",
    }),
    false,
  );
});

test("figure-primary questions without usable choice text do not invent letter keys", () => {
  const question = {
    presentation: "figure_primary" as const,
    prompt: "",
    stimulus: "![Question](/media/sat-bank/pack/q1.png)",
    choices: [],
    questionType: "mcq",
  };
  assert.equal(isFigurePrimaryQuestion(question), true);
  assert.deepEqual(figurePrimaryChoices(question), []);
  assert.equal(hasUsableChoiceText(figurePrimaryChoices(question)), false);
});

test("preserves A–D choice text on figure-primary items instead of hiding it", () => {
  const question = {
    presentation: "figure_primary" as const,
    prompt: "Which choice uses data from the graph?",
    stimulus: "![Graph](/media/sat-bank/pack/p10-draw1.png)",
    choices: [
      { id: "a", label: "A", text: "Washington had between 600 and 800 organic farms." },
      { id: "b", label: "B", text: "New York had fewer than 800 organic farms." },
      { id: "c", label: "C", text: "Wisconsin and Iowa each had between 1,200 and 1,400 organic farms." },
      { id: "d", label: "D", text: "Pennsylvania had more than 1,200 organic farms." },
    ],
    questionType: "mcq",
  };
  assert.equal(isFigurePrimaryQuestion(question), true);
  assert.equal(hasUsableChoiceText(figurePrimaryChoices(question)), true);
  assert.match(figurePrimaryChoices(question)[0]?.text ?? "", /Washington/);
  assert.equal(letterMcqChoices(question.choices)[1]?.text.includes("New York"), true);
});

test("rejects fraction dumps, missing exponents, and hides OCR next to a crop", () => {
  assert.equal(looksFailedMathLayoutDump("8|x - 3| - 11|x - 3| = -48"), false);
  assert.equal(looksFailedMathLayoutDump("| | | = ()"), true);
  assert.equal(looksFailedMathLayoutDump("w = − 19 ⎜⎜⎜⎝ ⎟⎟⎠ y ⎟ 2⎞⎟ ⎛28x"), true);
  assert.equal(isStudentReadableChoiceText("w = −19 y F 28x"), false);
  assert.equal(isStudentReadableChoiceText("b h"), false);
  assert.equal(isStudentReadableChoiceText("8 2 + 80"), false);
  assert.equal(looksBrokenMathOcr("y = 2x2 − 21x + 64\npoint, ( ,x y),"), true);
  assert.equal(looksBrokenMathOcr("y = ax2 + bx + c, which of the\n? following could be"), true);
  assert.equal(looksBrokenMathOcr("16+30=190 xWhich equation has the same solution as the given equation?"), true);
  assert.equal(looksBrokenMathOcr("y = 3 x + 1"), false);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "x/4 + 1 = 33\nWhich equation has the same solution as the given equation?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "x/4 = 32" },
        { id: "b", label: "B", text: "x/4 = 5" },
        { id: "c", label: "C", text: "x/4 = 1" },
        { id: "d", label: "D", text: "x/4 = -32" },
      ],
      questionType: "mcq",
    }),
    true,
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "Note: Figure not drawn to scale.",
      stimulus: "![Triangle](/media/sat-bank/pack/p40-draw1.png)",
      choices: [
        { id: "a", label: "A", text: "" },
        { id: "b", label: "B", text: "" },
        { id: "c", label: "C", text: "" },
        { id: "d", label: "D", text: "" },
      ],
      questionType: "mcq",
    }),
    false,
  );
  const triangle = {
    presentation: "text" as const,
    prompt: "A right triangle has sides of length 2 2 , 6 2 , and 80 units. What is the area?",
    stimulus:
      "![Question figure region page 38](https://app.acceptedadmissions.org/media/sat-bank/pack/p38-q22-right.png)",
    choices: [
      { id: "a", label: "A", text: "8 2 + 80" },
      { id: "b", label: "B", text: "12" },
      { id: "c", label: "C", text: "24/80" },
      { id: "d", label: "D", text: "24" },
    ],
    questionType: "mcq",
  };
  assert.equal(shouldHideQuizOcrStem(triangle), true);
  assert.equal(shouldShowQuizChoices(triangle), false);
  assert.deepEqual(figurePrimaryChoices(triangle), []);
});

test("ordinary English 'to it. Which' is not a missing segment-relation OCR error", () => {
  const ostrom =
    "Economist Elinor Ostrom’s studies of communities\naround the world have empirically demonstrated that\ncommon pool resources, such as grazing lands, can\nbe sustainably managed by the people who use them\n(rather than through private entities or centralized\ngovernments).______ Ostrom’s work is a\nrepudiation of the “tragedy of the commons,” the\nview that individuals will inevitably overexploit a\nfinite shared resource if given unfettered access to it.\nWhich choice completes the text with the most\nlogical transition?";
  assert.equal(looksCorruptStemOcr(ostrom), false);
  assert.equal(looksCorruptStemOcr("finite shared resource if given unfettered access to it. Which choice completes the text?"), false);
  assert.equal(looksCorruptStemOcr("access to it. which choice completes the text?"), false);
  assert.equal(looksCorruptStemOcr("I don't know if it"), false);
  // Real missing-operator geometry stems still flag, including lowercase What/Which.
  assert.equal(looksCorruptStemOcr("In the triangle shown, PQ QR. What is the value of x?"), true);
  assert.equal(looksCorruptStemOcr("In the triangle shown, AB CD. which is the length of AE?"), true);
  assert.equal(looksCorruptStemOcr("If AB 12 what is the length of CD?"), true);
  const ostromQuestion = {
    prompt: ostrom,
    choices: [
      { id: "a", label: "A", text: "By contrast," },
      { id: "b", label: "B", text: "For example," },
      { id: "c", label: "C", text: "That said," },
      { id: "d", label: "D", text: "As such," },
    ],
  };
  assert.equal(shouldShowQuizChoices(ostromQuestion), true);
});

test("hides page-neighbor figures on word problems and rejects corrupt stems", () => {
  assert.equal(looksCorruptStemOcr("In the triangle shown, PQ QR. What is the value = of x?"), true);
  assert.equal(stemCitesVisual("Rectangle P has an area of 72 square inches."), false);
  const wordProblem = {
    presentation: "text" as const,
    prompt:
      "The lengths of two sides of a triangle are 4 centimeters and 6 centimeters. If the perimeter is 18 centimeters, what is the third side?",
    stimulus:
      "![Diagram from page 34](https://app.acceptedadmissions.org/media/sat-bank/pack/p34-draw2.png)",
    choices: [
      { id: "a", label: "A", text: "2" },
      { id: "b", label: "B", text: "8" },
      { id: "c", label: "C", text: "10" },
      { id: "d", label: "D", text: "24" },
    ],
    questionType: "mcq",
  };
  assert.equal(shouldHideMismatchedQuizFigures(wordProblem), true);
  assert.equal(shouldShowQuizChoices(wordProblem), true);
  const brokenTriangle = {
    ...wordProblem,
    prompt: "In the triangle shown, PQ QR. What is the value = of x?",
    stimulus:
      "![Diagram from page 34](https://app.acceptedadmissions.org/media/sat-bank/pack/p34-draw1.png)",
    choices: [
      { id: "a", label: "A", text: "156" },
      { id: "b", label: "B", text: "66" },
      { id: "c", label: "C", text: "48" },
      { id: "d", label: "D", text: "24" },
    ],
  };
  assert.equal(shouldHideQuizOcrStem(brokenTriangle), true);
  assert.equal(shouldShowQuizChoices(brokenTriangle), false);
});

test("rejects missing operators, pipe OCR, and ?-as-operator; keeps slash fractions", () => {
  assert.equal(looksMissingOperatorChoice("x 16 = 30"), true);
  assert.equal(looksMissingOperatorChoice("t 10 ≤75"), true);
  assert.equal(looksMissingOperatorChoice("x/4 = 32"), false);
  assert.equal(isStudentReadableChoiceText("x/4 = 32"), true);
  assert.equal(isStudentReadableChoiceText("7x6"), false);
  assert.equal(looksBrokenMathOcr("16 + 30 = 190 x\nWhich equation has the same solution?"), true);
  assert.equal(looksBrokenMathOcr("x/4 + 1 = 33\nWhich equation has the same solution?"), false);
  assert.equal(looksCorruptStemOcr("= ^ h in\nFor the linear function f , the graph of y f(x)\npoint,0 5"), true);
  assert.equal(
    looksCorruptStemOcr(
      "= ^ h inFor thelinearfunctionf , thegraphof y f(x)thexy-planehasaslopeof7andpassesthrough the ^ h. Whichequationdefinesf ? point0,0 5 ^ h",
    ),
    true,
  );
  assert.equal(looksCorruptStemOcr("point0,0 5"), true);
  assert.equal(looksPipeBackslashOcr("I \\\n/ ' I '\\ I '\nI"), true);
  assert.equal(looksBrokenMathOcr("12x3 −5x ? 3\nWhich expression is equivalent to"), true);
  const surfboard = {
    presentation: "text" as const,
    prompt:
      "The total cost, in dollars, to rent a surfboard consists of a $25 service fee and a $10 per hour rental fee. A person rents a surfboard for t hours and intends to spend a maximum of $75. Which inequality represents this situation?",
    stimulus:
      "![Diagram from page 35](https://app.acceptedadmissions.org/media/sat-bank/pack/p35-draw1.png)",
    choices: [
      { id: "a", label: "A", text: "t 10 ≤75" },
      { id: "b", label: "B", text: "t 10 + 25 ≤75" },
      { id: "c", label: "C", text: "25 ≤75 t" },
      { id: "d", label: "D", text: "t 25 + 10 ≤75" },
    ],
    questionType: "mcq",
  };
  assert.equal(isFigurePrimaryQuestion(surfboard), false);
  assert.equal(shouldHideMismatchedQuizFigures(surfboard), true);
  assert.equal(shouldShowQuizChoices(surfboard), false);
  const slashFractions = {
    ...surfboard,
    prompt: "x/4 + 1 = 33\nWhich equation has the same solution as the given equation?",
    stimulus: null,
    choices: [
      { id: "a", label: "A", text: "x/4 = 32" },
      { id: "b", label: "B", text: "x/4 = 5" },
      { id: "c", label: "C", text: "x/4 = 1" },
      { id: "d", label: "D", text: "x/4 = -32" },
    ],
  };
  assert.equal(shouldShowQuizChoices(slashFractions), true);
  assert.equal(shouldHideMismatchedQuizFigures(slashFractions), false);
});

test("formats run-on inequalities and rejects mangled coordinates, table crops, and orphan figures", () => {
  assert.equal(formatStudentChoiceText("x > 0 y > 0"), "x > 0\ny > 0");
  assert.equal(isStudentReadableChoiceText("x > 0 y > 0"), false);
  assert.equal(isStudentReadableChoiceText("x > 0\ny > 0"), false);
  assert.equal(isStudentReadableChoiceText("x > 0 and y > 0"), true);
  assert.equal(
    formatStudentStemText("s + 7 = 27 r = 3What is thesolution (r, s) tothegivensystemofequations?"),
    "s + 7 = 27\nr = 3\nWhat is thesolution (r, s) tothegivensystemofequations?",
  );
  assert.equal(formatStudentStemText("y = 3 x + 1"), "y = 3 x + 1");
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "s + 7 = 27 r = 3What is thesolution (r, s) tothegivensystemofequations?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "(6,3)" },
        { id: "b", label: "B", text: "(3,6)" },
        { id: "c", label: "C", text: "(3,27)" },
        { id: "d", label: "D", text: "(27,3)" },
      ],
      questionType: "mcq",
    }),
    true,
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "= ^ h inFor thelinearfunctionf , thegraphof y f(x)thexy-planehasaslopeof7andpassesthrough the ^ h. Whichequationdefinesf ? point0,0 5 ^ h",
      stimulus: null,
      choices: [],
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(looksBrokenMathOcr("What is the solution ( ,x y) to the given system?"), true);
  assert.equal(looksBrokenMathOcr("= 270(0.1)x. What The function f is defined by f(x)"), true);
  assert.equal(looksBrokenMathOcr("= 270(0.1)x. WhatThe functionf isdefinedby f(x)isthevalueof f (0)?"), true);
  assert.equal(
    looksBrokenMathOcr(
      "= x2 −3 h x Which tablegivesthreevaluesof x andtheirfor thegivencorrespondingvaluesof x functionh?",
    ),
    true,
  );
  assert.equal(looksBrokenMathOcr("2 −4x −7x = −36\nWhat is the positive solution?"), true);
  assert.equal(looksBrokenMathOcr("2 –4x –7x = –36\nWhat is the positive solution?"), true);
  assert.equal(looksBrokenMathOcr("2 - 4x - 7x = -36\nWhat is the positive solution?"), false);
  assert.equal(looksGluedMinusSpacing("y-5x=6"), true);
  assert.equal(looksGluedMinusSpacing("y −5x = 6"), true);
  assert.equal(looksGluedMinusSpacing("bytheequationy-5x=6"), true);
  assert.equal(looksGluedMinusSpacing("V(x)=9x(x-7)"), false);
  assert.equal(looksGluedMinusSpacing("V(x) = x(x+9)(x-7)"), false);
  assert.equal(looksGluedMinusSpacing("x+7"), false);
  assert.equal(looksGluedMinusSpacing("21px"), false);
  assert.equal(looksGluedMinusSpacing("y=4x-6"), false);
  assert.equal(looksGluedMinusSpacing("2 - 4x"), false);
  assert.equal(looksGluedMinusSpacing("y - 5x = 6"), false);
  assert.equal(looksBrokenMathOcr("y-5x=6\nWhat is the best interpretation of 6?"), true);
  assert.equal(isStudentReadableChoiceText("V(x)=9x(x-7)"), true);
  assert.equal(isStudentReadableChoiceText("y=4x-6"), true);
  assert.equal(isStudentReadableChoiceText("y = 4x - 6"), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "andthe totallengthof fabric that shepurchasedy,in\nyards,isrepresented bytheequationy-5x=6.\nWhatisthebestinterpretationof6inthiscontext?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "Kaylani made 6 suits." },
        { id: "b", label: "B", text: "Kaylani purchased a total of 6 yards of fabric." },
        { id: "c", label: "C", text: "Kaylani used a total of 6 yards of fabric to make the suits." },
        { id: "d", label: "D", text: "Kaylani purchased 6 yards more fabric than she used to make the suits." },
      ],
      questionType: "mcq",
    }),
    false,
    "Q82 y-5x / y −5x smash must drop",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "A right rectangular prism has a height of 9 inches.\nWhich function V gives the volume of the prism?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "V(x)=x(x+9)(x+7)" },
        { id: "b", label: "B", text: "V(x)=x(x+9)(x-7)" },
        { id: "c", label: "C", text: "V(x)=9x(x+7)" },
        { id: "d", label: "D", text: "V(x)=9x(x-7)" },
      ],
      questionType: "mcq",
    }),
    true,
    "Q85 compact (x-7) / x+7 choices stay",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "Line r in the xy-plane has a slope of 4 and passes through the point (0, 6). Which equation defines line r ?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "y=-6x+4" },
        { id: "b", label: "B", text: "y=6x+4" },
        { id: "c", label: "C", text: "y=4x-6" },
        { id: "d", label: "D", text: "y=4x+6" },
      ],
      questionType: "mcq",
    }),
    true,
    "Q93 compact 4x-6 choices stay",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "2 −4x −7x = −36Whatisthepositivesolutiontothegivenequation?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "7/4" },
        { id: "b", label: "B", text: "9/4" },
        { id: "c", label: "C", text: "4" },
        { id: "d", label: "D", text: "7" },
      ],
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(
    hasCompleteLetterChoiceText([
      { id: "a", label: "A", text: "7,500" },
      { id: "b", label: "B", text: "15,000" },
      { id: "c", label: "C", text: "22,500" },
    ]),
    false,
  );
  assert.equal(looksSmashedTableChoice("x 1 2 3 h(x) 4 5 6"), true);
  assert.equal(isStudentReadableChoiceText("7/4"), true);
  const library = {
    presentation: "text" as const,
    prompt:
      "A proposal for a new library was included on an election ballot. Based on these data, how many people voted against the proposal?",
    stimulus:
      "![Diagram from page 45](https://app.acceptedadmissions.org/media/sat-bank/pack/p45-draw1.png)",
    choices: [
      { id: "a", label: "A", text: "7,500" },
      { id: "b", label: "B", text: "15,000" },
      { id: "c", label: "C", text: "22,500" },
      {
        id: "d",
        label: "D",
        text: "45,000/16 t m n Note: Figure not drawn to scale. In the figure, lines m and n are parallel. If",
      },
    ],
    questionType: "mcq",
  };
  assert.equal(shouldHideMismatchedQuizFigures(library), true);
  assert.equal(isStudentReadableChoiceText(library.choices[3]!.text), false);
});

test("rejects scrambled f(x) and smashed vertex OCR; keeps 21px and shows dot-plot choice text", () => {
  assert.equal(
    looksBrokenMathOcr("−3x + 21px = 84\nIn the given equation, p is a constant. What is the value of p ?"),
    false,
  );
  assert.equal(
    looksBrokenMathOcr("= (x − 10)(x + 13) f(x)\nFor what value of x does f(x)( ) reach its minimum?"),
    true,
  );
  assert.equal(
    looksBrokenMathOcr(
      "=(x −10)(x +13) f(x) The functionf isdefinedby thegivenequation. Forwhatvalueof x doesf(x)reachitsminimum?",
    ),
    true,
  );
  assert.equal(
    looksBrokenMathOcr("f(x) = 1 x\n2 + The function ( ) ( −7) 3 gives a metal ball’s height"),
    true,
  );
  assert.equal(
    looksBrokenMathOcr("f(x)=1 x 2 + The function (-7) 3 gives a metal 9 ball’s height"),
    true,
  );
  assert.equal(looksBrokenMathOcr("The equation 2 2 x + (y –1) = 49 represents circle A."), true);
  assert.equal(looksBrokenMathOcr("the resulting prism has a surface area of 92 K 2 cm . 47"), true);
  assert.equal(looksBrokenMathOcr("f X -2 2 = is The graph of the quadratic function y f(x) shown."), true);
  assert.equal(looksBrokenMathOcr("Which expression is equivalent to x x y 6 5 4 ? + +"), true);
  assert.equal(looksCorruptStemOcr("I, 7 X 12345678910 For how many of the 10 data points"), true);
  assert.equal(
    looksCorruptStemOcr("The dot plot gives the diameter. 16 17 18 19 20 Diameter (inches) Based on the dot plot"),
    true,
  );
  assert.equal(looksIncompleteMathParens("x 16( + 15) ? Which expression is equivalent to"), true);
  assert.equal(looksIncompleteMathParens("f(x) = (x + 1"), true);
  assert.equal(looksIncompleteMathParens("f(x) = x^2 + 1"), false);
  assert.equal(looksIncompleteMathParens("The point (6,3) is a solution."), false);
  assert.equal(looksIncompleteMathParens("(-2, 3)"), false);
  assert.equal(
    hasRecoveredQuizTable("x f(x)\n0 29\n1 32\n2 35\nFor the linear function f, the table shows three values."),
    true,
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "x f(x)\n0 29\n1 32\n2 35\nFor the linear function f, the table shows three values of x. Which equation defines f(x)?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "f(x)= 3x + 29" },
        { id: "b", label: "B", text: "f(x)= 29x + 32" },
        { id: "c", label: "C", text: "f(x)= 35x + 29" },
        { id: "d", label: "D", text: "f(x)= 32x + 35" },
      ],
      questionType: "mcq",
    }),
    true,
  );
  assert.equal(looksBrokenMathOcr("x 16( + 15) ? Which expression is equivalent to"), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "The graph of y = f(x) is shown. What is the vertex of the graph?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "(-2, 3)" },
        { id: "b", label: "B", text: "(0, 0)" },
        { id: "c", label: "C", text: "(2, -1)" },
        { id: "d", label: "D", text: "(3, 4)" },
      ],
      questionType: "mcq",
    }),
    true,
    "complete A–D graph items stay visible even when the figure is missing",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "The graph of y = f(x) is shown. What is the vertex of the graph?",
      stimulus: "![Graph](/media/sat-bank/pack/graph.png)",
      choices: [
        { id: "a", label: "A", text: "(-2, 3)" },
        { id: "b", label: "B", text: "(0, 0)" },
        { id: "c", label: "C", text: "(2, -1)" },
        { id: "d", label: "D", text: "(3, 4)" },
      ],
      questionType: "mcq",
    }),
    true,
    "complete A–D items stay visible with a generic graph PNG",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "The graph of y = f(x) is shown. What is the vertex of the graph?",
      stimulus: "![Question region](/media/sat-bank/pack/q-question.png)",
      presentation: "figure_primary",
      choices: [
        { id: "a", label: "A", text: "(-2, 3)" },
        { id: "b", label: "B", text: "(0, 0)" },
        { id: "c", label: "C", text: "(2, -1)" },
        { id: "d", label: "D", text: "(3, 4)" },
      ],
      questionType: "mcq",
    }),
    true,
  );
  assert.equal(
    looksExplodedOcrTable(
      "Live east Live west Total Less than 17 11 28 40 years old At least 18 89 107 Total 35 100 135 The table summarizes members",
    ),
    true,
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "The dot plot gives the diameter. 16 17 18 19 20 Diameter (inches) Based on the dot plot, how many sea stars had a diameter of 16 inches?",
      stimulus: "![Dot plot](/media/sat-bank/pack/p48-draw1.png)",
      choices: [
        { id: "a", label: "A", text: "16" },
        { id: "b", label: "B", text: "6" },
        { id: "c", label: "C", text: "4" },
        { id: "d", label: "D", text: "1" },
      ],
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "I, 7 X 12345678910 For how many of the 10 data points is the actual y-value greater than the y-value predicted by the line of best fit?",
      stimulus: null,
      choices: [
        { id: "a", label: "A", text: "3" },
        { id: "b", label: "B", text: "4" },
        { id: "c", label: "C", text: "6" },
        { id: "d", label: "D", text: "7" },
      ],
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(stemCitesVisual("The dot plot represents the 15 values in data set A."), true);
  const metalBall = {
    presentation: "text" as const,
    prompt: "f(x) = 1 x\n2 + The function ( ) ( −7) 3 gives a metal ball’s height f(x)( )",
    stimulus:
      "![Question figure region page 46](https://app.acceptedadmissions.org/media/sat-bank/pack/p46-q19-left.png)",
    choices: [
      { id: "a", label: "A", text: "The metal ball’s minimum height was 3 inches above the ground." },
      { id: "b", label: "B", text: "The metal ball’s minimum height was 7 inches above the ground." },
      { id: "c", label: "C", text: "The metal ball’s height was 3 inches above the ground when it started moving." },
      { id: "d", label: "D", text: "The metal ball’s height was 7 inches above the ground when it started moving." },
    ],
    questionType: "mcq",
  };
  assert.equal(shouldHideQuizOcrStem(metalBall), true);
  assert.equal(shouldShowQuizChoices(metalBall), false);
});

test("hides character-spaced OCR, module boilerplate D, and exploded tables", () => {
  assert.equal(looksCharacterSpacedGarbage("T h e g r a p h s h o w s enrollment"), true);
  assert.equal(looksModuleBoilerplateChoice("Module 2 Math"), true);
  assert.equal(looksExplodedOcrTable("Yes No Total Men 12 8 20 Women 15 5 20"), true);
  assert.equal(isStudentReadableChoiceText("STOP GO ON TO THE NEXT PAGE"), false);
  assert.equal(
    shouldShowQuizChoices({
      prompt: "Which choice completes the text with the most logical transition?",
      choices: [
        { id: "a", label: "A", text: "However" },
        { id: "b", label: "B", text: "Therefore" },
        { id: "c", label: "C", text: "Meanwhile" },
        { id: "d", label: "D", text: "Module 2 Reading and Writing" },
      ],
    }),
    false,
  );
  assert.equal(looksGarbledQuizText("T h e f u n c t i o n is defined by"), true);
});

test("answer review shows the letter when choice text is empty", () => {
  assert.equal(
    displayAnswerLabel("c", [
      { id: "a", label: "A", text: "" },
      { id: "c", label: "C", text: "(see figure)" },
    ]),
    "C",
  );
  assert.equal(
    displayAnswerLabel("b", [
      { id: "a", label: "A", text: "However" },
      { id: "b", label: "B", text: "Therefore" },
    ]),
    "Therefore",
  );
});

test("live audit: extraction markers, missing cited figures, and smashed algebra are unanswerable", () => {
  const letters = (texts: string[]) =>
    ["A", "B", "C", "D"].map((label, index) => ({
      id: label.toLowerCase(),
      label,
      text: texts[index] ?? "",
    }));
  const markerPrompt =
    "from any B. terrenus. Start referenced content: But e\nvolutionary links persist. End referenced content. Which choice best describes the function of the third sentence?";
  assert.equal(looksExtractionMarkerBleed(markerPrompt), true);
  assert.equal(looksGarbledQuizText(markerPrompt), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: markerPrompt,
      stimulus: null,
      choices: letters([
        "It states a hypothesis.",
        "It presents a generalization.",
        "It offers an alternative.",
        "It provides context.",
      ]),
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(
    stemCitesVisual(
      "Note: Figures not drawn to scale.\nRight triangles P Q R and S T U are similar, where P corresponds to S.",
    ),
    true,
  );
  assert.equal(stemCitesVisual("The dat plot represents the 15 values in data set A."), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "Note: Figures not drawn to scale.\nRight triangles P Q R and S T U are similar, where P corresponds to S. If the measure of angle Q is 18°, what is the measure of angle S ?",
      stimulus: null,
      choices: letters(["18°", "72°", "82°", "162°"]),
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(looksSmashedAlgebraChoice("y x p = 57 +"), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "66 = 66 x x\nHow many solutions does the given equation have?",
      stimulus: null,
      choices: letters(["Exactly one", "Exactly two", "Infinitely many", "Zero"]),
      questionType: "mcq",
    }),
    false,
  );
});

test("live audit after #71 rematerialize: π smash, spaced decimals, junk bleed, flattened tables are unanswerable", () => {
  const letters = (texts: string[]) =>
    ["A", "B", "C", "D"].map((label, index) => ({
      id: label.toLowerCase(),
      label,
      text: texts[index] ?? "",
    }));
  const q84Prompt = `Note: Figure not drawn to scale.
π 144 , The circle shown has center O, circumference
and diameters PR and QS. The length of arc PS is
twice the length of arc PQ. What is the length of
arc QR ?`;
  assert.equal(looksSmashedPiToken(q84Prompt), true);
  assert.equal(looksSmashedPiChoice("24 π"), true);
  assert.equal(looksSmashedPiChoice("π 48"), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: q84Prompt,
      stimulus: "![Circle](https://app.acceptedadmissions.org/media/sat-bank/circle.png)",
      choices: letters(["24 π", "π 48", "72 π", "96 π"]),
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(looksSpacedDecimalChoice(".0 60"), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "The scatterplot shows the relationship between x and y. A line of best fit is also shown. Which of the following is closest to the slope of this line of best fit?",
      stimulus: "![Scatterplot](https://app.acceptedadmissions.org/media/sat-bank/scatter.png)",
      choices: letters([".0 60", ".2 50", ".7 80", ".8 00"]),
      questionType: "mcq",
    }),
    false,
  );
  const junkChoice =
    "26 - ------~ 5 7 = 2 + ( ) m n p The given equation relates the positive numbers m,";
  assert.equal(looksLeakedNextQuestionChoice(junkChoice), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "What is the perimeter, in inches, of a rectangle with a length of 4 inches and a width of 9 inches?",
      stimulus: null,
      choices: letters(["13", "17", "22", junkChoice]),
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(looksSmashedTableChoice("x y 3 21 5 47 8 86"), true);
  assert.equal(looksSmashedTableChoice("xy321547886"), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "y > 13 −18 x\nFor which of the following tables are all the values of x and their corresponding values of y solutions to the given inequality?",
      stimulus: null,
      choices: letters([
        "x y 3 21 5 47 8 86",
        "x y 3 26 5 42 8 86",
        "x y 3 16 5 42 8 81",
        "x y 3 26 5 52 8 91",
      ]),
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(looksMalformedFractionChoice("−1 7"), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "2 x = −841\nHow many distinct real solutions does the given equation have?",
      stimulus: null,
      choices: letters(["Exactly one", "Exactly two", "Infinitely many", "Zero"]),
      questionType: "mcq",
    }),
    false,
  );
});

test("live audit after #72 rematerialize: table-cite, trig smash, junk-bleed, tan, flattened fractions are unanswerable", () => {
  const letters = (texts: string[]) =>
    ["A", "B", "C", "D"].map((label, index) => ({
      id: label.toLowerCase(),
      label,
      text: texts[index] ?? "",
    }));
  const q68Prompt =
    "For the linear function f, the table shows three values of x and their corresponding values of f(x). Which equation defines f(x)?";
  assert.equal(stemCitesMathDataTable(q68Prompt), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: q68Prompt,
      stimulus: "![Diagram](https://app.acceptedadmissions.org/media/sat-bank/p35-draw1.png)",
      choices: letters(["f(x)=3x+29", "f(x)=29x+32", "f(x)=35x+29", "f(x)=32x+35"]),
      questionType: "mcq",
    }),
    true,
    "complete A–D table-cite items stay visible when values are not recovered from a PNG",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: `x f(x)\n0 29\n1 32\n2 35\n${q68Prompt}`,
      stimulus: null,
      choices: letters(["f(x)=3x+29", "f(x)=29x+32", "f(x)=35x+29", "f(x)=32x+35"]),
      questionType: "mcq",
    }),
    true,
  );

  assert.equal(looksSmashedTrigToken("cosQ 18"), true);
  assert.equal(looksSmashedTrigToken("sinQ 18 18"), true);
  assert.equal(looksSmashedTrigToken("cos(Q)"), false);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "In triangle QRS shown, QR RS. Which expression < represents the length of QS?",
      stimulus: "![Triangle](https://app.acceptedadmissions.org/media/sat-bank/triangle.png)",
      choices: letters(["cosQ 18", "sinQ 18 18", "cosQ 18", "sinQ"]),
      questionType: "mcq",
    }),
    false,
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "In triangle QRS shown, QR RS. Which expression represents the length of QS?",
      stimulus: "![Question region](/media/sat-bank/pack/q88-question.png)",
      presentation: "figure_primary",
      choices: letters(["18", "36", "72", "90"]),
      questionType: "mcq",
    }),
    true,
    "figure-primary + full crop + clean A–D may ship even if leftover OCR is smashed",
  );

  const junkD =
    "1-6=45+600()f(x), in dollars, The function f gives the monthly fee f(x) a facility charge to keep x crates in storage.";
  assert.equal(looksLeakedNextQuestionChoice(junkD), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "−11, −9, 26\nA data set of three numbers is shown. If a number from this data set is selected at random, what is the",
      stimulus: null,
      choices: letters(["0/1", "3", "2/3", junkD]),
      questionType: "mcq",
    }),
    false,
  );

  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "In triangle XYZ, angle Z is a right angle and the =12 teolength of YZ 21 units. If XZ 5 what is the",
      stimulus: "![Triangle](https://app.acceptedadmissions.org/media/sat-bank/xyz.png)",
      choices: letters(["188", "168", "84", "71"]),
      questionType: "mcq",
    }),
    false,
  );

  assert.equal(looksFlattenedFractionChoice("42a(k+1)k"), true);
  assert.equal(looksFlattenedFractionChoice("84ak2k"), true);
  assert.equal(looksFlattenedFractionChoice("42a(k+1)/k"), false);
  assert.equal(looksGluedInequalityChoice("x>0y>0"), true);
  assert.equal(looksGluedInequalityChoice("x > 0 y > 0"), true);
  assert.equal(looksGluedInequalityChoice("x > 0y > 0"), true);
  assert.equal(looksGluedInequalityChoice("x > 0\ny > 0"), true);
  assert.equal(looksGluedInequalityChoice("x > 0 and y > 0"), false);
  assert.equal(
    looksSmashedStackedFraction(
      "of the ballroom, where the length of each side of the\nmodel is 1\n10 times the length of the corresponding",
    ),
    true,
  );
  assert.equal(looksSmashedStackedFraction("model is 1/10 times the length"), false);
  assert.equal(
    looksSmashedChartHeaders(
      "Effects of Mycorrhizal Fungi on 3 Plant Species\nAverage mass of plants\ngrown in soil containing Average mass of plants",
    ),
    true,
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "Effects of Mycorrhizal Fungi on 3 Plant Species\nAverage mass of plants\ngrown in soil containing Average mass of plants\nWhich choice most effectively uses data from the table to complete the statement?",
      stimulus: "Corn\tyes\t15.1\nMarigold\tyes\t10.2\nBroccoli\tno\t7.5",
      choices: letters([
        "broccoli grown in soil containing mycorrhizal fungi had a slightly higher average mass than broccoli grown in soil that had been treated to kill fungi.",
        "corn grown in soil containing mycorrhizal fungi had a higher average mass than broccoli grown in soil containing mycorrhizal fungi.",
        "marigolds grown in soil containing mycorrhizal fungi had a much higher average mass than marigolds grown in soil that had been treated to kill fungi.",
        "corn had the highest average mass of all three species grown in soil that had been treated to kill fungi, while marigolds had the lowest.",
      ]),
      questionType: "mcq",
    }),
    true,
    "complete A–D Command of Evidence items stay visible even when headers are smashed",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "The floor of a ballroom has an area of 600 square meters. An architect creates a scale model of the floor of the ballroom, where the length of each side of the model is 1\n10 times the length of the corresponding side of the actual floor. What is the area, in square meters, of the scale model?",
      stimulus: null,
      choices: letters(["6", "10", "60", "150"]),
      questionType: "mcq",
    }),
    false,
    "Q85 stacked 1/10 scale factor is unanswerable",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "The point (8, 2) in the x y-plane is a solution to which of the following systems of inequalities?",
      stimulus: null,
      choices: letters(["x > 0 y > 0", "x > 0 y < 0", "x < 0 y > 0", "x < 0 y < 0"]),
      questionType: "mcq",
    }),
    false,
    "Q95 spaced/newline inequality systems are unanswerable",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "Effects of Mycorrhizal Fungi on 3 Plant Species\nAverage mass of plants grown in soil containing\nAverage mass of plants grown in soil\nWhich choice most effectively uses data from the table to complete the statement?",
      stimulus: "![Diagram](https://app.acceptedadmissions.org/media/sat-bank/p12-q17-left.png)",
      choices: letters([
        "broccoli grown in soil containing mycorrhizal fungi had a slightly higher average mass than broccoli grown in soil that had been treated to kill fungi.",
        "corn grown in soil containing mycorrhizal fungi had a higher average mass than broccoli grown in soil containing mycorrhizal fungi.",
        "marigolds grown in soil containing mycorrhizal fungi had a much higher average mass than marigolds grown in soil that had been treated to kill fungi.",
        "corn had the highest average mass of all three species grown in soil that had been treated to kill fungi, while marigolds had the lowest.",
      ]),
      questionType: "mcq",
    }),
    true,
    "complete A–D items stay visible when a table cite cannot be parsed",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt:
        "For the linear function f, the table shows three values of x and their corresponding values of f(x). Which equation defines f(x)?",
      stimulus: "![Question region including choices A–D](/media/sat-bank/pack/q-question.png)",
      presentation: "figure_primary",
      choices: letters(["f(x)=3x+29", "f(x)=29x+32", "f(x)=35x+29", "f(x)=32x+35"]),
      questionType: "mcq",
    }),
    true,
    "complete A–D items stay visible when a figure-primary table cite has no recovered values",
  );
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "The point (8, 2) in the xy-plane is a solution to which of the following systems of inequalities?",
      stimulus: null,
      choices: letters(["x > 0y > 0", "x > 0y < 0", "x < 0y > 0", "x < 0y < 0"]),
      questionType: "mcq",
    }),
    false,
    "Q95 0y glued inequalities are unanswerable",
  );
  assert.equal(looksSmashedYxToken("3 = 4 + 17yx"), true);
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "3 = 4 + 17yx\n−3 = 9 − 23yx\nThe solution to the given system of equations is. What is the value of x?",
      stimulus: null,
      choices: letters(["−18", "−6", "6", "18"]),
      questionType: "mcq",
    }),
    false,
    "Q112 17yx system smash is unanswerable",
  );

  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "Which expression is equivalent to 42a + 42ak?",
      stimulus: null,
      choices: letters(["84a k", "84ak2k", "42a(k+1)k", "42a(k2+1)k"]),
      questionType: "mcq",
    }),
    false,
  );
});

test("Michelle geometry figures stay on the page when the stem cites the figure", () => {
  const stimulus =
    "![L-shaped floor with outer sides 18 m and 14 m and a removed corner 7 m by 6 m](https://app.acceptedadmissions.org/media/geometry/michelle-sat/q01-l-floor-question-block.svg)";
  const question = {
    prompt:
      "In the figure, an L-shaped floor is formed by removing a 7 m by 6 m rectangle from one corner of an 18 m by 14 m rectangle. What is the area, in square meters, of the remaining floor?",
    stimulus,
    presentation: "figure_primary" as const,
    questionType: "mcq",
    choices: ["210", "168", "252", "196"].map((text, index) => ({
      id: String.fromCharCode(97 + index),
      label: String.fromCharCode(65 + index),
      text,
    })),
  };
  assert.equal(stemCitesVisual(`${question.prompt}\n${question.stimulus}`), true);
  assert.equal(shouldHideQuizOcrStem(question), false);
  assert.equal(shouldHideMismatchedQuizFigures(question), false);
  assert.equal(isFigurePrimaryQuestion(question), true);
  assert.equal(shouldShowQuizChoices(question), true);
});

test("Sophia's hidden Command of Evidence prose tables parse, stay visible, and render as tables", () => {
  const letters = (texts: string[]) =>
    texts.map((text, index) => ({
      id: "abcd"[index]!,
      label: "ABCD"[index]!,
      text,
    }));
  const items = [
    {
      id: "09ddf035-c2e8-4c2e-8f20-f72db7bdaebe",
      prompt: "Which choice most effectively uses data from the table to support the researcher's claim?",
      stimulus: [
        "Reported Trust in Local News (% of respondents)",
        "",
        "Age group 2014 2019 2024",
        "18–29 41 33 34",
        "30–49 52 44 39",
        "50–64 61 58 51",
        "65+ 68 66 64",
        "",
        "A media researcher argues that the decline in trust in local news between 2014 and 2024 was not driven solely by younger audiences; in fact, she claims, the steepest decline in the most recent five-year period occurred among middle-aged respondents.",
      ].join("\n"),
      headers: ["Age group", "2014", "2019", "2024"],
      rows: [
        ["18–29", "41", "33", "34"],
        ["30–49", "52", "44", "39"],
        ["50–64", "61", "58", "51"],
        ["65+", "68", "66", "64"],
      ],
    },
    {
      id: "05cc3e20-e7b3-45ab-a3d3-09171907b5c3",
      prompt: "Which choice most effectively uses data from the table to support the researcher's claim?",
      stimulus: [
        "Participants Who Correctly Recalled a Word List (%)",
        "",
        "Study condition Tested after 1 hour Tested after 1 week",
        "Reread list 72 28",
        "Self-quiz 65 57",
        "Summarized 70 39",
        "",
        "Cognitive psychologists distinguish between strategies that feel effective in the short term and those that actually support durable memory. In one study, a researcher claimed that self-quizzing is the latter kind of strategy: it may not yield the best immediate recall, but it yields by far the best long-term retention.",
      ].join("\n"),
      headers: ["Study condition", "Tested after 1 hour", "Tested after 1 week"],
      rows: [
        ["Reread list", "72", "28"],
        ["Self-quiz", "65", "57"],
        ["Summarized", "70", "39"],
      ],
    },
    {
      id: "07201a67-c3ab-427d-9e99-0535455a556a",
      prompt: "Which choice most effectively uses data from the table to support the soil scientist's argument?",
      stimulus: [
        "Tomato Yield (kg per plant) Under Different Watering Schedules",
        "",
        "Schedule Sandy soil Clay soil",
        "Daily, light 3.8 2.1",
        "Every 3 days, moderate 3.1 3.6",
        "Weekly, deep 2.0 3.9",
        "",
        "Horticulturists often recommend infrequent deep watering to encourage deep root growth. A soil scientist argues that this advice does not apply to all soils: in fast-draining sandy soil, the recommended schedule produced the lowest yield of the three tested, while in clay soil it produced the highest.",
      ].join("\n"),
      headers: ["Schedule", "Sandy soil", "Clay soil"],
      rows: [
        ["Daily, light", "3.8", "2.1"],
        ["Every 3 days, moderate", "3.1", "3.6"],
        ["Weekly, deep", "2.0", "3.9"],
      ],
    },
  ];
  const choices = letters([
    "First choice.",
    "Second choice.",
    "Third choice.",
    "Fourth choice.",
  ]);
  for (const item of items) {
    const haystack = `${item.prompt}\n${item.stimulus}`;
    assert.equal(hasUsableQuizTableData(haystack), true, item.id);
    assert.equal(hasRecoveredQuizTable(item.stimulus), true, item.id);
    const table = embeddedQuizTable(item.stimulus);
    assert.ok(table, item.id);
    assert.deepEqual(table?.headers, item.headers, item.id);
    assert.deepEqual(table?.rows, item.rows, item.id);
    assert.equal(
      isStudentAnswerableQuizQuestion({
        prompt: item.prompt,
        stimulus: item.stimulus,
        choices,
        questionType: "mcq",
      }),
      true,
      item.id,
    );
    const rendered = splitQuizRichText(item.stimulus).find((part) => part.type === "table");
    assert.ok(rendered && rendered.type === "table", item.id);
    if (rendered && rendered.type === "table") {
      assert.deepEqual(rendered.headers, item.headers, item.id);
      assert.deepEqual(rendered.rows, item.rows, item.id);
    }
  }
});

test("a complete A–D question that cites an unparsed table is still shown", () => {
  const letters = (texts: string[]) =>
    texts.map((text, index) => ({
      id: "abcd"[index]!,
      label: "ABCD"[index]!,
      text,
    }));
  assert.equal(
    isStudentAnswerableQuizQuestion({
      prompt: "Which choice most effectively uses data from the table to complete the statement?",
      stimulus: "The researcher recorded several measurements, but the grid could not be recovered.",
      choices: letters(["A claim.", "B claim.", "C claim.", "D claim."]),
      questionType: "mcq",
    }),
    true,
  );
  assert.equal(hasUsableQuizTableData("The researcher recorded several measurements, but the grid could not be recovered."), false);
});


const MICHELLE_B1_Q1_BANK_STIMULUS = `Infant Mortality per 1,000 Live Births and Clean-Water Access

District    1995 water access (%)  2015 water access (%)  1995 mortality  2015 mortality
District 1  40                     85                     92              41
District 2  45                     52                     88              79
District 3  38                     81                     95              47

Public-health researchers examining three districts argued that expanding clean-water access was associated with large declines in infant mortality, noting that the district where water access barely changed saw much smaller improvement.`;

const MICHELLE_B1_Q8_BANK_STIMULUS = `Electricity Generation Share (%) in Country X

Source           2010  2015  2020  2025
Coal             48    41    29    17
Natural gas      22    30    34    31
Wind and solar   3     8     19    35
Hydro and other  27    21    18    17

An energy analyst argues that natural gas served as a 'bridge' fuel in Country X: its share rose while coal declined, but it began to lose ground once wind and solar became the largest single source.`;

test("embeddedQuizTable keeps year-prefixed headers on Bundle 1 Q1 and Q8 bank tables", () => {
  const q1 = embeddedQuizTable(MICHELLE_B1_Q1_BANK_STIMULUS);
  assert.ok(q1);
  assert.deepEqual(q1?.headers, [
    "District",
    "1995 water access (%)",
    "2015 water access (%)",
    "1995 mortality",
    "2015 mortality",
  ]);
  assert.deepEqual(q1?.rows, [
    ["District 1", "40", "85", "92", "41"],
    ["District 2", "45", "52", "88", "79"],
    ["District 3", "38", "81", "95", "47"],
  ]);
  assert.match(q1?.before ?? "", /Infant Mortality/);
  assert.match(q1?.after ?? "", /Public-health researchers/);
  const q1Parts = splitQuizRichText(MICHELLE_B1_Q1_BANK_STIMULUS);
  const q1Table = q1Parts.find((part) => part.type === "table");
  assert.ok(q1Table && q1Table.type === "table");
  if (q1Table && q1Table.type === "table") {
    assert.equal(q1Table.headers[1], "1995 water access (%)");
    assert.equal(q1Table.rows[0][0], "District 1");
    assert.equal(q1Table.rows.length, 3);
  }

  const q8 = embeddedQuizTable(MICHELLE_B1_Q8_BANK_STIMULUS);
  assert.ok(q8);
  assert.deepEqual(q8?.headers, ["Source", "2010", "2015", "2020", "2025"]);
  assert.deepEqual(q8?.rows[1], ["Natural gas", "22", "30", "34", "31"]);
  const q8Table = splitQuizRichText(MICHELLE_B1_Q8_BANK_STIMULUS).find((part) => part.type === "table");
  assert.ok(q8Table && q8Table.type === "table");
});

test("embeddedQuizTable keeps the real header on every Michelle × Sophia Lamas aligned table", () => {
  const fixtures = michelleLamasAlignedTableFixtures();
  assert.equal(fixtures.length, 48);
  for (const item of fixtures) {
    const table = embeddedQuizTable(item.stimulus);
    assert.ok(table, `${item.sourceKey} was not detected`);
    assert.deepEqual(table?.headers, item.headers, `${item.sourceKey} header`);
    assert.deepEqual(table?.rows, item.rows, `${item.sourceKey} rows`);
    const variant = embeddedQuizTable(spacedHeaderTabBodyVariant(item.stimulus));
    assert.deepEqual(variant?.headers, item.headers, `${item.sourceKey} blank-line/tab variant header`);
    assert.deepEqual(variant?.rows, item.rows, `${item.sourceKey} blank-line/tab variant rows`);
  }
});

test("IELTS listening plan labels keep the map and the prompt; SAT hide gates stay", () => {
  const audio = "[[audio:/media/ielts-listening/taito-2026-12-04-part2.mp3|Part 2 recording]]";
  const image =
    "![Plan of Sedgemoor Pumping Station with locations marked A to H](/media/ielts-listening/taito-2026-12-04-plan.png)";
  const prompt =
    "Questions 11–15\nLabel the plan below.\nWrite the correct letter, A–H, next to Questions 11–15.";
  const stimulus = `${audio}\n\n${image}\n\n11  Ticket desk\n12  Children’s activity room\n13  Gift shop\n14  Lift\n15  Stairs to viewing gallery`;
  const listening = {
    subject: "IELTS Listening",
    domain: "IELTS Listening",
    examFamily: "ielts",
    section: "listening",
    skill: "Plan labelling",
    presentation: "text" as const,
    questionType: "mcq",
    prompt,
    stimulus,
    choices: ["A", "B", "C", "D", "E", "F", "G", "H"].map((label) => ({
      id: label.toLowerCase(),
      label,
      text: `Location ${label}`,
    })),
  };
  assert.equal(isIeltsListeningQuizItem(listening), true);
  assert.equal(stemCitesVisual("Label the plan below."), true);
  assert.equal(stemCitesVisual("the plan below"), true);
  assert.equal(stemCitesVisual("the map below"), true);
  assert.equal(stemCitesVisual("label the map"), true);
  assert.equal(stemCitesVisual("diagram below"), true);
  assert.equal(stemCitesVisual("the plan shown"), true);
  assert.equal(looksBrokenMathOcr(image), true);
  assert.equal(looksGarbledQuizText(image), true);
  assert.equal(shouldHideQuizOcrStem(listening), false);
  assert.equal(shouldHideMismatchedQuizFigures(listening), false);
  const byWordingOnly = {
    ...listening,
    subject: "English",
    domain: null,
    examFamily: null,
    section: null,
    skill: "Plan labelling",
  };
  assert.equal(isIeltsListeningQuizItem(byWordingOnly), false);
  assert.equal(looksGarbledQuizText(image), true);
  assert.equal(looksBrokenMathOcr(image), true);
  assert.equal(shouldHideQuizOcrStem(byWordingOnly), true);
  assert.equal(shouldHideMismatchedQuizFigures(byWordingOnly), false);
  const listeningWithoutCite = {
    ...listening,
    prompt: "What is the main reason the centre changed its opening time?",
  };
  assert.equal(shouldHideQuizOcrStem(listeningWithoutCite), false);
  assert.equal(shouldHideMismatchedQuizFigures(listeningWithoutCite), false);
  const rendered = splitQuizRichText(`${prompt}\n${stimulus}`);
  assert.equal(rendered.some((part) => part.type === "image"), true);
  assert.equal(rendered.some((part) => part.type === "audio"), true);
  assert.equal(
    rendered.some((part) => part.type === "text" && part.value.includes("Label the plan below")),
    true,
  );

  const satGarbled = {
    examFamily: "sat",
    subject: "SAT Math",
    section: "math",
    presentation: "text" as const,
    prompt: "A right triangle has sides of length 2 2 , 6 2 , and 80 units. What is the area?",
    stimulus:
      "![Question figure region page 38](https://app.acceptedadmissions.org/media/sat-bank/pack/p38-q22-right.png)",
    choices: [
      { id: "a", label: "A", text: "8 2 + 80" },
      { id: "b", label: "B", text: "12" },
      { id: "c", label: "C", text: "24/80" },
      { id: "d", label: "D", text: "24" },
    ],
    questionType: "mcq",
  };
  assert.equal(isIeltsListeningQuizItem(satGarbled), false);
  assert.equal(shouldHideQuizOcrStem(satGarbled), true);
  assert.equal(isStudentAnswerableQuizQuestion(satGarbled), false);

  const satMismatch = {
    examFamily: "sat",
    subject: "SAT Math",
    section: "math",
    presentation: "text" as const,
    prompt:
      "The lengths of two sides of a triangle are 4 centimeters and 6 centimeters. If the perimeter is 18 centimeters, what is the third side?",
    stimulus:
      "![Diagram from page 34](https://app.acceptedadmissions.org/media/sat-bank/pack/p34-draw2.png)",
    choices: [
      { id: "a", label: "A", text: "2" },
      { id: "b", label: "B", text: "8" },
      { id: "c", label: "C", text: "10" },
      { id: "d", label: "D", text: "24" },
    ],
    questionType: "mcq",
  };
  assert.equal(shouldHideMismatchedQuizFigures(satMismatch), true);
  assert.equal(isStudentAnswerableQuizQuestion(satMismatch), true);

  const satFigurePrimary = {
    examFamily: "sat",
    subject: "SAT Math",
    section: "math",
    presentation: "figure_primary" as const,
    prompt:
      "For the linear function f, the table shows three values of x and their corresponding values of f(x). Which equation defines f(x)?",
    stimulus: "![Question region including choices A–D](/media/sat-bank/pack/q-question.png)",
    choices: ["f(x)=3x+29", "f(x)=29x+32", "f(x)=35x+29", "f(x)=32x+35"].map((text, index) => ({
      id: "abcd"[index]!,
      label: "ABCD"[index]!,
      text,
    })),
    questionType: "mcq",
  };
  assert.equal(isStudentAnswerableQuizQuestion(satFigurePrimary), true);
  assert.equal(isFigurePrimaryQuestion(satFigurePrimary), true);
  assert.equal(shouldHideMismatchedQuizFigures(satFigurePrimary), false);
});

test("SAT /media/ figures and grid-ins match main; IELTS relative plan image stays visible", () => {
  const relativeFigure = "![Figure](/media/sat-bank/pack/t6-m1-q14.png)";
  assert.equal(looksBrokenMathOcr(relativeFigure), true);
  assert.equal(looksGarbledQuizText(relativeFigure), true);

  const letters = [
    "ninety loaves were sold across the two days",
    "ninety five loaves were sold across the two days",
    "eighty loaves were sold across the two days",
    "one hundred loaves were sold across the two days",
  ].map((text, index) => ({
    id: "abcd"[index]!,
    label: "ABCD"[index]!,
    text,
  }));
  const satMedia = {
    examFamily: "sat",
    subject: "SAT Math",
    section: "math",
    presentation: "text" as const,
    questionType: "mcq",
    prompt:
      "A bakery sold 40 loaves on Monday and 55 loaves on Tuesday. How many loaves were sold in total?",
    stimulus: relativeFigure,
    choices: letters,
  };
  assert.equal(shouldHideQuizOcrStem(satMedia), true);
  assert.equal(shouldHideMismatchedQuizFigures(satMedia), true);
  assert.equal(isStudentAnswerableQuizQuestion(satMedia), true);
  assert.equal(
    isStudentUsableServedQuestion({
      ...satMedia,
      correctAnswer: "a",
    }),
    false,
  );

  const satGridIn = {
    examFamily: "sat",
    subject: "SAT Math",
    section: "math",
    presentation: "text" as const,
    questionType: "spr",
    prompt:
      "A line in the xy-plane has a slope of 2 and passes through the point (1, 5). What is the y-intercept of the line?",
    stimulus: relativeFigure,
    choices: [] as Array<{ id: string; label: string; text: string }>,
  };
  assert.equal(isAuthoredGridInQuestion(satGridIn), false);
  assert.equal(isStudentAnswerableQuizQuestion(satGridIn), false);
  assert.equal(
    isStudentUsableServedQuestion({
      ...satGridIn,
      correctAnswer: "3",
    }),
    false,
  );

  const ieltsPlan = {
    subject: "IELTS Listening",
    domain: "IELTS Listening",
    examFamily: "ielts",
    section: "listening",
    presentation: "text" as const,
    questionType: "mcq",
    prompt: "Questions 11–15\nLabel the plan below.\nWrite the correct letter, A–H, next to Questions 11–15.",
    stimulus:
      "[[audio:/media/ielts-listening/taito-2026-12-04-part2.mp3|Part 2 recording]]\n\n![Plan of the station](/media/ielts-listening/taito-2026-12-04-plan.png)",
    choices: letters,
  };
  assert.equal(shouldHideQuizOcrStem(ieltsPlan), false);
  assert.equal(shouldHideMismatchedQuizFigures(ieltsPlan), false);
  assert.equal(isStudentAnswerableQuizQuestion(ieltsPlan), true);

  const ieltsSprPlan = {
    subject: "IELTS Listening",
    domain: "IELTS Listening",
    skill: "Plan labelling",
    examFamily: "ielts",
    section: "listening",
    presentation: "text" as const,
    questionType: "spr",
    prompt:
      "Questions 11–15\nLabel the plan below.\nWrite the correct letter, A–H, next to Questions 11–15.",
    stimulus:
      "[[audio:/media/ielts-listening/taito-2026-12-04-part2.mp3|Part 2 recording]]\n\n![Plan of Sedgemoor Pumping Station with locations marked A to H](/media/ielts-listening/taito-2026-12-04-plan.png)\n\n11  Ticket desk",
    choices: [] as Array<{ id: string; label: string; text: string }>,
    correctAnswer: "B",
  };
  assert.equal(isIeltsListeningQuizItem(ieltsSprPlan), true);
  assert.equal(isAuthoredGridInQuestion(ieltsSprPlan), true);
  assert.equal(isStudentAnswerableQuizQuestion(ieltsSprPlan), true);
  assert.equal(isStudentUsableServedQuestion(ieltsSprPlan), true);
  assert.equal(shouldHideQuizOcrStem(ieltsSprPlan), false);
  assert.equal(shouldHideMismatchedQuizFigures(ieltsSprPlan), false);

  const satInsideIeltsQuiz = {
    examFamily: "sat" as const,
    subject: "SAT Math",
    skill: "Algebra",
    assignmentTitle: "IELTS Listening",
    presentation: "text" as const,
    questionType: "mcq",
    prompt:
      "A bakery sold 40 loaves on Monday and 55 loaves on Tuesday. How many loaves were sold in total?",
    stimulus: relativeFigure,
    choices: letters,
  };
  assert.equal(isIeltsListeningQuizItem(satInsideIeltsQuiz), false);
  assert.equal(shouldHideQuizOcrStem(satInsideIeltsQuiz), true);
  assert.equal(shouldHideMismatchedQuizFigures(satInsideIeltsQuiz), true);
  assert.equal(
    isIeltsListeningQuizItem({
      subject: "SAT Math",
      skill: "Algebra",
      assignmentTitle: "IELTS Listening",
    }),
    false,
  );
});
