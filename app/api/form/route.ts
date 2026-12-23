import { loadForm } from "@/lib/forms-client";
import { MAX_FORM_URL_LENGTH } from "@/lib/limits";
import { assertBrowserWrite, jsonError, readJsonBody } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertBrowserWrite(request);
    const body = (await readJsonBody(request, 8_000)) as { url?: unknown };
    const url = typeof body.url === "string" ? body.url : "";
    if (!url || url.length > MAX_FORM_URL_LENGTH) {
      return jsonError("أدخل رابط نموذج صالح.");
    }
    const form = await loadForm(url);
    return Response.json({ form });
  } catch (error) {
    const message = error instanceof Error ? error.message : "تعذر فتح النموذج.";
    return jsonError(message, 400);
  }
}
