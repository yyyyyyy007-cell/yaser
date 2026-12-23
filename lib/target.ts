import { scoredOptions, scoredQuestions } from "./score";
import { shuffleInPlace } from "./random";
import type { FormQuestion, LoadedForm } from "./types";

function optionIdForScore(question: FormQuestion, score: number, reverseScale: boolean): string {
  if (question.kind === "rating") {
    const value = reverseScale ? question.maxRating + question.minRating - score : score;
    const option = question.options.find((item) => item.id === String(value));
    if (!option) {
      throw new Error(`تعذر مطابقة الدرجة ${score} في السؤال: ${question.title}`);
    }
    return option.id;
  }
  const options = scoredOptions(question);
  const index = reverseScale ? score - 1 : options.length - score;
  const option = options[index];
  if (!option) {
    throw new Error(`تعذر مطابقة الدرجة ${score} في السؤال: ${question.title}`);
  }
  return option.id;
}

function sampleScore(random: () => number, targetMean: number): number {
  const spread = 0.85;
  const weights = [1, 2, 3, 4, 5].map((score) =>
    Math.exp(-((score - targetMean) ** 2) / (2 * spread ** 2)),
  );
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  let ticket = random() * totalWeight;
  for (let index = 0; index < weights.length; index += 1) {
    ticket -= weights[index];
    if (ticket <= 0) return index + 1;
  }
  return 5;
}

function adjustScores(scores: number[], targetPoints: number, random: () => number): void {
  let points = scores.reduce((sum, score) => sum + score, 0);
  let guard = 0;
  while (points !== targetPoints && guard < scores.length * 12) {
    guard += 1;
    const index = Math.floor(random() * scores.length);
    if (points < targetPoints && scores[index] < 5) {
      scores[index] += 1;
      points += 1;
    } else if (points > targetPoints && scores[index] > 1) {
      scores[index] -= 1;
      points -= 1;
    }
  }
  if (points !== targetPoints) {
    throw new Error("تعذر الوصول إلى النسبة المطلوبة بهذه الأعداد.");
  }
}

export function distributeForTarget(
  form: LoadedForm,
  total: number,
  targetPercent: number,
  reverseScale: boolean,
  random: () => number,
): Record<string, Record<string, number>> {
  if (!Number.isFinite(targetPercent) || targetPercent < 20 || targetPercent > 100) {
    throw new Error("النسبة المطلوبة يجب أن تكون بين 20 و 100.");
  }
  const questions = scoredQuestions(form);
  if (questions.length === 0) {
    throw new Error("لا توجد أسئلة ذات تدرج من 5 إلى 1 في هذا النموذج.");
  }

  const targetPoints = Math.round(total * 5 * (targetPercent / 100));
  const generated: Record<string, Record<string, number>> = {};

  for (const question of questions) {
    const scores = Array.from({ length: total }, () =>
      sampleScore(random, 5 * (targetPercent / 100)),
    );
    adjustScores(scores, targetPoints, random);
    shuffleInPlace(scores, random);
    const counts: Record<string, number> = {};
    for (const option of question.options) counts[option.id] = 0;
    for (const score of scores) {
      const optionId = optionIdForScore(question, score, reverseScale);
      counts[optionId] = (counts[optionId] ?? 0) + 1;
    }
    generated[question.id] = counts;
  }

  return generated;
}
