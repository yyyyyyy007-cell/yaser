import { loadForm } from "@/lib/forms-client";
import { assertBrowserWrite, jsonError, readJsonBody } from "@/lib/http";
import { MAX_FORM_URL_LENGTH } from "@/lib/limits";
import { buildPlan, realizedCounts } from "@/lib/plan";
import { equalSplit } from "@/lib/quota";
import { mulberry32, randomSeed } from "@/lib/random";
import { isScoredQuestion, scoreReport } from "@/lib/score";
import { distributeForTarget } from "@/lib/target";
import { averageDuration } from "@/lib/timing";
import type { QuotaInput } from "@/lib/types";

export const runtime = "nodejs";

function asQuota(body: Record<string, unknown>): QuotaInput {
  return {
    total: Number(body.total),
    averageSeconds: Number(body.averageSeconds),
    options: (body.options ?? {}) as QuotaInput["options"],
    texts: (body.texts ?? {}) as QuotaInput["texts"],
    dates: (body.dates ?? {}) as QuotaInput["dates"],
  };
}

export async function POST(request: Request) {
  try {
    assertBrowserWrite(request);
    const body = (await readJsonBody(request)) as Record<string, unknown>;
    const url = typeof body.url === "string" ? body.url : "";
    if (!url || url.length > MAX_FORM_URL_LENGTH) {
      return jsonError("أدخل رابط نموذج صالح.");
    }
    const form = await loadForm(url);
    const seed = Number.isInteger(body.seed) ? Number(body.seed) : randomSeed();
    const reverseScale = body.reverseScale === true;
    const quotas = asQuota(body);
    if (body.mode === "target") {
      const generated = distributeForTarget(
        form,
        quotas.total,
        Number(body.targetPercent),
        reverseScale,
        mulberry32(seed),
      );
      quotas.options = { ...quotas.options, ...generated };
      const fillable = form.questions.flatMap((question) =>
        question.kind === "matrix" ? question.rows : [question],
      );
      for (const question of fillable) {
        if (isScoredQuestion(question)) continue;
        if (question.kind === "single" || question.kind === "rating") {
          const current = quotas.options[question.id] ?? {};
          const sum = question.options.reduce((total, option) => total + Number(current[option.id] ?? 0), 0);
          if (sum !== quotas.total) {
            const split = equalSplit(quotas.total, question.options.length);
            quotas.options[question.id] = Object.fromEntries(
              question.options.map((option, index) => [option.id, split[index] ?? 0]),
            );
          }
        }
        if (question.kind === "multi" && question.required) {
          const current = quotas.options[question.id] ?? {};
          const sum = question.options.reduce((total, option) => total + Number(current[option.id] ?? 0), 0);
          if (sum < quotas.total && question.options[0]) {
            quotas.options[question.id] = {
              ...Object.fromEntries(question.options.map((option) => [option.id, 0])),
              [question.options[0].id]: quotas.total,
            };
          }
        }
        if (question.kind === "text" && question.required) {
          const rows = quotas.texts[question.id] ?? [];
          const sum = rows.reduce((total, row) => total + Number(row.count || 0), 0);
          if (sum !== quotas.total) {
            quotas.texts[question.id] = [{ text: "إجابة", count: quotas.total }];
          }
        }
        if (question.kind === "date" && question.required && !quotas.dates[question.id]) {
          quotas.dates[question.id] = new Date().toISOString().slice(0, 10);
        }
      }
    }
    const plan = buildPlan(form, quotas, seed);
    return Response.json({
      seed,
      plan,
      options: quotas.options,
      realized: realizedCounts(form, plan),
      averageSeconds: averageDuration(plan),
      scores: scoreReport(form, quotas.options, reverseScale),
      targetPercent: body.mode === "target" ? Number(body.targetPercent) : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "تعذر تجهيز الاستجابات.";
    return jsonError(message, 400);
  }
}
