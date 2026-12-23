import type { FormQuestion, LoadedForm } from "./types";

export interface QuestionScore {
  questionId: string;
  title: string;
  percent: number;
  points: number;
  answered: number;
  maxScore: number;
}

export interface ScoreReport {
  questions: QuestionScore[];
  overallPercent: number | null;
}

const OTHER_ID = "__other__";

export function scoredOptions(question: FormQuestion) {
  return question.options.filter((option) => option.id !== OTHER_ID);
}

const SCALE_HINTS = [
  "راض",
  "موافق",
  "أوافق",
  "محايد",
  "دائما",
  "دائمًا",
  "غالبا",
  "غالبًا",
  "أحيانا",
  "أحيانًا",
  "نادرا",
  "نادرًا",
  "أبدا",
  "أبدًا",
  "agree",
  "disagree",
  "satisfied",
  "neutral",
  "always",
  "often",
  "sometimes",
  "rarely",
  "never",
  "strongly",
];

export function looksLikeScale(question: FormQuestion): boolean {
  if (question.scale) return true;
  const labels = scoredOptions(question)
    .map((option) => option.label.toLowerCase())
    .join(" ");
  return SCALE_HINTS.some((hint) => labels.includes(hint));
}

export function isScoredQuestion(question: FormQuestion): boolean {
  if (question.kind === "rating") {
    return question.maxRating - question.minRating + 1 === 5;
  }
  if (question.kind !== "single") return false;
  return scoredOptions(question).length === 5 && looksLikeScale(question);
}

export function scoredQuestions(form: LoadedForm): FormQuestion[] {
  return form.questions.flatMap((question) => {
    if (question.kind === "matrix") return question.rows.filter(isScoredQuestion);
    return isScoredQuestion(question) ? [question] : [];
  });
}

export function optionScore(
  question: FormQuestion,
  optionId: string,
  reverseScale: boolean,
): number | null {
  if (!isScoredQuestion(question)) return null;
  if (question.kind === "rating") {
    const value = Number(optionId);
    if (!Number.isFinite(value)) return null;
    return reverseScale ? question.maxRating + question.minRating - value : value;
  }
  const options = scoredOptions(question);
  const index = options.findIndex((option) => option.id === optionId || option.label === optionId);
  if (index < 0) return null;
  return reverseScale ? index + 1 : options.length - index;
}

export function detectReversedScale(form: LoadedForm): boolean {
  const labels = scoredQuestions(form)
    .flatMap((question) => scoredOptions(question).map((option) => option.label))
    .join(" ")
    .toLowerCase();
  const negativeFirstHints = ["غير راض", "غير موافق", "لا أوافق", "strongly disagree", "very dissatisfied"];
  const positiveFirstHints = ["راض", "موافق", "strongly agree", "very satisfied"];
  const questions = scoredQuestions(form);
  if (questions.length === 0) return false;
  let reverseVotes = 0;
  for (const question of questions) {
    const first = scoredOptions(question)[0]?.label.toLowerCase() ?? "";
    if (negativeFirstHints.some((hint) => first.includes(hint))) reverseVotes += 1;
    else if (positiveFirstHints.some((hint) => first.includes(hint))) reverseVotes -= 1;
  }
  if (reverseVotes !== 0) return reverseVotes > 0;
  return negativeFirstHints.some((hint) => labels.includes(hint)) &&
    !positiveFirstHints.some((hint) => (scoredOptions(questions[0])[0]?.label.toLowerCase() ?? "").includes(hint));
}

export function percentFromCounts(
  question: FormQuestion,
  countsByOptionId: Record<string, number>,
  reverseScale: boolean,
): QuestionScore | null {
  if (!isScoredQuestion(question)) return null;
  let points = 0;
  let answered = 0;
  for (const option of question.options) {
    const count = Number(countsByOptionId[option.id] ?? 0);
    const score = optionScore(question, option.id, reverseScale);
    if (!score || count <= 0) continue;
    points += score * count;
    answered += count;
  }
  const maxScore = 5;
  const percent = answered === 0 ? 0 : (points / (answered * maxScore)) * 100;
  return {
    questionId: question.id,
    title: question.title,
    percent: roundPercent(percent),
    points,
    answered,
    maxScore,
  };
}

export function scoreReport(
  form: LoadedForm,
  options: Record<string, Record<string, number>>,
  reverseScale: boolean,
): ScoreReport {
  const questions = scoredQuestions(form)
    .map((question) => percentFromCounts(question, options[question.id] ?? {}, reverseScale))
    .filter((item): item is QuestionScore => item !== null && item.answered > 0);
  if (questions.length === 0) return { questions, overallPercent: null };
  const overall =
    questions.reduce((sum, question) => sum + question.percent, 0) / questions.length;
  return { questions, overallPercent: roundPercent(overall) };
}

export function roundPercent(value: number): number {
  return Math.round(value * 100) / 100;
}
