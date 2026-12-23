import { loadForm } from "@/lib/forms-client";
import { assertBrowserWrite, jsonError, readJsonBody } from "@/lib/http";
import { MAX_FORM_URL_LENGTH } from "@/lib/limits";
import { buildPlan, realizedCounts } from "@/lib/plan";
import { randomSeed } from "@/lib/random";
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
    const plan = buildPlan(form, asQuota(body), seed);
    return Response.json({
      seed,
      plan,
      realized: realizedCounts(form, plan),
      averageSeconds: averageDuration(plan),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "تعذر تجهيز الاستجابات.";
    return jsonError(message, 400);
  }
}
