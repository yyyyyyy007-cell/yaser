import assert from "node:assert/strict";
import test from "node:test";
import { mulberry32 } from "../lib/random.ts";
import { optionScore, percentFromCounts, scoreReport } from "../lib/score.ts";
import { distributeForTarget } from "../lib/target.ts";
import type { FormQuestion, LoadedForm } from "../lib/types.ts";

function likertQuestion(id: string, title: string): FormQuestion {
  return {
    id,
    title,
    kind: "single",
    required: true,
    multiline: false,
    minRating: 1,
    maxRating: 5,
    rows: [],
    scale: true,
    options: ["راض بشدة", "راض", "محايد", "غير راض", "غير راض بشدة"].map((label, index) => ({
      id: String(index + 1),
      key: String(index + 1),
      label,
      order: index,
    })),
  };
}

function formWith(questions: FormQuestion[]): LoadedForm {
  return {
    id: "form",
    title: "استبانة",
    description: "",
    responseUrl: "https://forms.cloud.microsoft/Pages/ResponsePage.aspx?id=abcdefghijklmnopqrstuvwxyz123456",
    anonymous: true,
    uniqueResponse: false,
    questions,
    warnings: [],
  };
}

test("first likert option scores 5 and last scores 1", () => {
  const question = likertQuestion("q1", "الرضا");
  assert.equal(optionScore(question, "1", false), 5);
  assert.equal(optionScore(question, "5", false), 1);
  assert.equal(optionScore(question, "1", true), 1);
  assert.equal(optionScore(question, "5", true), 5);
});

test("question percent uses score totals over the maximum", () => {
  const question = likertQuestion("q1", "الرضا");
  const score = percentFromCounts(question, { "1": 2, "2": 2, "3": 0, "4": 0, "5": 0 }, false);
  assert.ok(score);
  assert.equal(score?.points, 18);
  assert.equal(score?.percent, 90);
});

test("target distribution stays near the requested overall percent", () => {
  const form = formWith([likertQuestion("q1", "س1"), likertQuestion("q2", "س2"), likertQuestion("q3", "س3")]);
  const counts = distributeForTarget(form, 326, 85, false, mulberry32(85));
  const report = scoreReport(form, counts, false);
  assert.equal(report.questions.length, 3);
  assert.ok(report.overallPercent !== null);
  assert.ok(Math.abs((report.overallPercent ?? 0) - 85) < 0.2);
  for (const question of form.questions) {
    const sum = Object.values(counts[question.id]).reduce((total, count) => total + count, 0);
    assert.equal(sum, 326);
    assert.ok(Object.values(counts[question.id]).some((count) => count > 0));
  }
});
