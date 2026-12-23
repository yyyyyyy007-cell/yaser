import { submitOneResponse } from "@/lib/forms-client";
import { assertBrowserWrite, jsonError, readJsonBody } from "@/lib/http";
import { MAX_FORM_URL_LENGTH } from "@/lib/limits";
import type { AnswerValue } from "@/lib/types";

export const runtime = "nodejs";

function isIsoDate(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}

export async function POST(request: Request) {
  try {
    assertBrowserWrite(request);
    const body = (await readJsonBody(request, 80_000)) as Record<string, unknown>;
    const url = typeof body.url === "string" ? body.url : "";
    const startDate = typeof body.startDate === "string" ? body.startDate : "";
    const submitDate = typeof body.submitDate === "string" ? body.submitDate : "";
    const confirmed = body.confirmed === true;
    if (!confirmed) {
      return jsonError("أكد أن النموذج ملكك قبل الإرسال.");
    }
    if (!url || url.length > MAX_FORM_URL_LENGTH) {
      return jsonError("أدخل رابط نموذج صالح.");
    }
    if (!isIsoDate(startDate) || !isIsoDate(submitDate)) {
      return jsonError("توقيت الاستجابة غير صالح.");
    }
    const duration = Date.parse(submitDate) - Date.parse(startDate);
    if (duration < 1000 || duration > 3_600_000) {
      return jsonError("مدة الإجابة خارج النطاق المسموح.");
    }
    if (!body.answers || typeof body.answers !== "object") {
      return jsonError("إجابات الاستجابة ناقصة.");
    }
    const result = await submitOneResponse(
      url,
      body.answers as Record<string, AnswerValue>,
      startDate,
      submitDate,
    );
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "تعذر إرسال الاستجابة.";
    return jsonError(message, 400);
  }
}
