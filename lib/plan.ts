import { MAX_RESPONSES, MAX_TEXT_ANSWER_LENGTH, MAX_TEXT_CHOICES } from "./limits";
import { assignMultipleChoice, expandSingleChoice, sumCounts } from "./quota";
import { mulberry32, shuffleInPlace } from "./random";
import { assertAverageSeconds, buildSchedule } from "./timing";
import type { AnswerValue, FormQuestion, LoadedForm, PlannedResponse, QuotaInput } from "./types";

function fillableQuestions(form: LoadedForm): FormQuestion[] {
  return form.questions.flatMap((question) => {
    if (question.kind === "matrix") return question.rows;
    if (question.kind === "unsupported") return [];
    return [question];
  });
}

function optionCounts(question: FormQuestion, quotas: QuotaInput): number[] {
  const stored = quotas.options[question.id] ?? {};
  return question.options.map((option) => {
    const value = stored[option.id] ?? stored[option.label] ?? 0;
    return Number(value);
  });
}

function rankingFor(question: FormQuestion, random: () => number): string[] {
  return shuffleInPlace(
    question.options.map((option) => option.label),
    random,
  );
}

export function assertQuotaInput(form: LoadedForm, quotas: QuotaInput): void {
  if (!Number.isInteger(quotas.total) || quotas.total < 1 || quotas.total > MAX_RESPONSES) {
    throw new Error(`العدد الكلي يجب أن يكون بين 1 و ${MAX_RESPONSES}.`);
  }
  assertAverageSeconds(quotas.averageSeconds);

  for (const question of fillableQuestions(form)) {
    if (question.kind === "single" || question.kind === "rating") {
      const counts = optionCounts(question, quotas);
      const assigned = sumCounts(counts);
      if (question.required && assigned !== quotas.total) {
        throw new Error(`"${question.title}": مجموع الأعداد يجب أن يساوي ${quotas.total}.`);
      }
      if (!question.required && assigned > quotas.total) {
        throw new Error(`"${question.title}": مجموع الأعداد أكبر من العدد الكلي.`);
      }
    }
    if (question.kind === "multi") {
      const counts = optionCounts(question, quotas);
      if (counts.some((count) => count > quotas.total)) {
        throw new Error(`"${question.title}": عدد الخيار لا يتجاوز العدد الكلي.`);
      }
      if (question.required && sumCounts(counts) < quotas.total) {
        throw new Error(`"${question.title}": مجموع أعداد الاختيار المتعدد يجب ألا يقل عن العدد الكلي.`);
      }
    }
    if (question.kind === "text") {
      const rows = quotas.texts[question.id] ?? [];
      if (rows.length > MAX_TEXT_CHOICES) {
        throw new Error(`"${question.title}": عدد النصوص أكبر من المسموح.`);
      }
      const counts = rows.map((row) => row.count);
      const assigned = sumCounts(counts);
      for (const row of rows) {
        if (!row.text.trim() && row.count > 0) throw new Error(`"${question.title}": يوجد نص فارغ.`);
        if (row.text.length > MAX_TEXT_ANSWER_LENGTH) {
          throw new Error(`"${question.title}": النص أطول من المسموح.`);
        }
      }
      if (question.required && assigned !== quotas.total) {
        throw new Error(`"${question.title}": مجموع أعداد النصوص يجب أن يساوي ${quotas.total}.`);
      }
      if (!question.required && assigned > quotas.total) {
        throw new Error(`"${question.title}": مجموع أعداد النصوص أكبر من العدد الكلي.`);
      }
    }
    if (question.kind === "date" && question.required) {
      const value = quotas.dates[question.id] ?? "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new Error(`"${question.title}": أدخل تاريخاً بصيغة سنة-شهر-يوم.`);
      }
    }
  }

  const unsupportedRequired = form.questions.filter(
    (question) => question.kind === "unsupported" && question.required,
  );
  if (unsupportedRequired.length > 0) {
    throw new Error(`يوجد سؤال مطلوب غير مدعوم: ${unsupportedRequired[0].title}`);
  }
}

export function buildPlan(form: LoadedForm, quotas: QuotaInput, seed: number): PlannedResponse[] {
  assertQuotaInput(form, quotas);
  const random = mulberry32(seed);
  const schedule = buildSchedule(quotas.total, quotas.averageSeconds, random);
  const columns = new Map<string, AnswerValue[]>();

  for (const question of fillableQuestions(form)) {
    if (question.kind === "single" || question.kind === "rating") {
      const picks = expandSingleChoice(
        quotas.total,
        optionCounts(question, quotas),
        random,
        question.required,
      );
      columns.set(
        question.id,
        picks.map((pick) => {
          if (pick === null) return null;
          const option = question.options[pick];
          return question.kind === "rating" ? Number(option.label) : option.label;
        }),
      );
    } else if (question.kind === "multi") {
      const picks = assignMultipleChoice(
        quotas.total,
        optionCounts(question, quotas),
        random,
        question.required,
      );
      columns.set(
        question.id,
        picks.map((chosen) => chosen.map((index) => question.options[index].label)),
      );
    } else if (question.kind === "text") {
      const rows = (quotas.texts[question.id] ?? []).filter((row) => row.count > 0 || row.text.trim());
      const counts = rows.map((row) => row.count);
      const picks = expandSingleChoice(quotas.total, counts, random, question.required);
      columns.set(
        question.id,
        picks.map((pick) => (pick === null ? null : rows[pick].text.trim())),
      );
    } else if (question.kind === "date") {
      const value = quotas.dates[question.id] || null;
      columns.set(
        question.id,
        Array.from({ length: quotas.total }, () => value),
      );
    } else if (question.kind === "ranking") {
      columns.set(
        question.id,
        Array.from({ length: quotas.total }, () =>
          question.required || question.options.length > 0 ? rankingFor(question, random) : null,
        ),
      );
    }
  }

  return schedule.map((slot, index) => {
    const answers: Record<string, AnswerValue> = {};
    for (const [questionId, values] of columns.entries()) {
      answers[questionId] = values[index] ?? null;
    }
    return {
      index: index + 1,
      answers,
      startDate: slot.startDate,
      submitDate: slot.submitDate,
      durationSeconds: slot.durationSeconds,
    };
  });
}

export function realizedCounts(
  form: LoadedForm,
  plan: PlannedResponse[],
): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {};
  for (const question of fillableQuestions(form)) {
    if (!["single", "multi", "rating"].includes(question.kind)) continue;
    const counts: Record<string, number> = {};
    for (const option of question.options) counts[option.label] = 0;
    for (const response of plan) {
      const answer = response.answers[question.id];
      if (Array.isArray(answer)) {
        for (const label of answer) counts[label] = (counts[label] ?? 0) + 1;
      } else if (answer !== null && answer !== undefined && answer !== "") {
        const label = String(answer);
        counts[label] = (counts[label] ?? 0) + 1;
      }
    }
    result[question.id] = counts;
  }
  return result;
}
