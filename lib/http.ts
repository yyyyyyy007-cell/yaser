export function jsonError(message: string, status = 400): Response {
  return Response.json({ error: message }, { status });
}

export function assertBrowserWrite(request: Request): void {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new Error("رُفض الطلب لأنه قادم من موقع آخر.");
  }
  if (!site) {
    const origin = request.headers.get("origin");
    if (origin === "null") {
      throw new Error("رُفض الطلب.");
    }
  }
}

export async function readJsonBody(request: Request, maxBytes = 200_000): Promise<unknown> {
  const text = await request.text();
  if (text.length > maxBytes) {
    throw new Error("حجم الطلب أكبر من المسموح.");
  }
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("تعذر قراءة بيانات الطلب.");
  }
}
