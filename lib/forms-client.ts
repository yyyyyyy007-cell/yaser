import { assertAllowedApiUrl, assertAllowedFormsUrl, normalizeFormInput } from "./forms-url";
import { normalizeLoadedForm } from "./normalize";
import type { AnswerValue, FormQuestion, LoadedForm } from "./types";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const FETCH_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 6;

interface FormsSession {
  responseUrl: string;
  prefetchUrl: string;
  antiForgeryToken: string;
  serverSessionId: string;
  cookieHeader: string;
  ownerTenantId: string;
  ownerId: string;
  formId: string;
  formsHost: string;
}

function mergeCookies(existing: string, response: Response): string {
  const jar = new Map<string, string>();
  for (const part of existing.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) jar.set(trimmed.slice(0, eq), trimmed.slice(eq + 1));
  }
  const setCookies =
    typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  for (const cookie of setCookies) {
    const pair = cookie.split(";")[0];
    const eq = pair.indexOf("=");
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function fetchAllowed(
  rawUrl: string,
  init: RequestInit,
  kind: "page" | "api",
): Promise<{ response: Response; finalUrl: string; cookieHeader: string }> {
  let current =
    kind === "api" ? assertAllowedApiUrl(rawUrl).toString() : assertAllowedFormsUrl(rawUrl).toString();
  let cookieHeader = "";
  if (init.headers) {
    const headers = new Headers(init.headers);
    cookieHeader = headers.get("Cookie") ?? "";
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const headers = new Headers(init.headers);
      headers.set("User-Agent", USER_AGENT);
      if (cookieHeader) headers.set("Cookie", cookieHeader);
      const response = await fetch(current, {
        ...init,
        headers,
        redirect: "manual",
        signal: controller.signal,
      });
      cookieHeader = mergeCookies(cookieHeader, response);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) throw new Error("أعاد النموذج تحويلاً بدون وجهة.");
        const next = new URL(location, current);
        current =
          kind === "api"
            ? assertAllowedApiUrl(next.toString()).toString()
            : assertAllowedFormsUrl(next.toString()).toString();
        continue;
      }
      return { response, finalUrl: current, cookieHeader };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("تجاوز النموذج عدد التحويلات المسموح.");
}

function extractServerInfo(html: string): Record<string, unknown> {
  const match = html.match(/window\.OfficeFormServerInfo\s*=\s*(\{.*?\});/s);
  if (!match) {
    throw new Error("تعذر فتح صفحة النموذج. تأكد أن الرابط رابط رد وليس رابط تعديل.");
  }
  try {
    return JSON.parse(match[1]) as Record<string, unknown>;
  } catch {
    throw new Error("تعذر قراءة إعدادات صفحة النموذج.");
  }
}

function parsePrefetch(prefetchUrl: string): {
  formsHost: string;
  ownerTenantId: string;
  ownerId: string;
  formId: string;
} {
  const url = assertAllowedApiUrl(prefetchUrl);
  const match = url.pathname.match(
    /^\/formapi\/api\/([^/]+)\/users\/([^/]+)\/light\/runtimeForms\('([^']+)'\)/i,
  );
  if (!match) {
    throw new Error("عنوان قراءة النموذج غير معروف.");
  }
  return {
    formsHost: url.origin,
    ownerTenantId: decodeURIComponent(match[1]),
    ownerId: decodeURIComponent(match[2]),
    formId: decodeURIComponent(match[3]),
  };
}

async function readFormsError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string; code?: string } };
    const message = parsed.error?.message ?? "";
    if (/login/i.test(message) || parsed.error?.code === "701") {
      return "النموذج يطلب تسجيل الدخول. من إعدادات النموذج اختر: يمكن لأي شخص الرد.";
    }
    if (/ended/i.test(message) || parsed.error?.code === "5003") {
      return "انتهى وقت استقبال الردود على هذا النموذج.";
    }
    if (message) return message;
  } catch {
    // Fall through to the status text.
  }
  return `تعذر الاتصال بالنموذج (${response.status}).`;
}

export async function openFormsSession(rawUrl: string): Promise<FormsSession> {
  const responseUrl = normalizeFormInput(rawUrl);
  const page = await fetchAllowed(responseUrl, { method: "GET" }, "page");
  if (!page.response.ok) {
    throw new Error("تعذر فتح صفحة النموذج.");
  }
  const html = await page.response.text();
  const info = extractServerInfo(html);
  const prefetchUrl = typeof info.prefetchFormUrl === "string" ? info.prefetchFormUrl : "";
  const antiForgeryToken = typeof info.antiForgeryToken === "string" ? info.antiForgeryToken : "";
  const serverSessionId = typeof info.serverSessionId === "string" ? info.serverSessionId : "";
  if (!prefetchUrl || !antiForgeryToken) {
    throw new Error("صفحة النموذج لم تُرجع بيانات كافية للقراءة.");
  }
  const parsed = parsePrefetch(prefetchUrl);
  return {
    responseUrl: page.finalUrl,
    prefetchUrl,
    antiForgeryToken,
    serverSessionId,
    cookieHeader: page.cookieHeader,
    ...parsed,
  };
}

async function formsApi(
  session: FormsSession,
  url: string,
  init: RequestInit = {},
): Promise<unknown> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  headers.set("__RequestVerificationToken", session.antiForgeryToken);
  headers.set("Cookie", session.cookieHeader);
  if (session.serverSessionId) headers.set("X-UserSessionId", session.serverSessionId);
  const muid = session.cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith("MUID="));
  if (muid) headers.set("X-Ms-Form-Muid", muid.slice(5));

  const result = await fetchAllowed(url, { ...init, headers }, "api");
  session.cookieHeader = result.cookieHeader;
  if (!result.response.ok) {
    throw new Error(await readFormsError(result.response));
  }
  const text = await result.response.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error("أعاد النموذج بيانات غير مفهومة.");
  }
}

export async function loadForm(rawUrl: string): Promise<LoadedForm> {
  const session = await openFormsSession(rawUrl);
  const payload = await formsApi(session, session.prefetchUrl);
  return normalizeLoadedForm(payload, session.responseUrl);
}

function allQuestions(form: LoadedForm): FormQuestion[] {
  return form.questions.flatMap((question) => [question, ...question.rows]);
}

function findOption(question: FormQuestion, value: string) {
  return question.options.find(
    (option) => option.label === value || option.id === value || option.key === value,
  );
}

function serializeAnswer(question: FormQuestion, answer: AnswerValue): unknown {
  if (answer === null || answer === "") {
    if (question.kind === "ranking") return [];
    return null;
  }
  switch (question.kind) {
    case "text":
    case "date":
      return String(answer);
    case "rating":
      return Number(answer);
    case "single": {
      const option = findOption(question, String(answer));
      if (!option) throw new Error(`خيار غير معروف في السؤال: ${question.title}`);
      return option.label;
    }
    case "multi": {
      const values = Array.isArray(answer) ? answer : [String(answer)];
      const labels = values.map((value) => {
        const option = findOption(question, value);
        if (!option) throw new Error(`خيار غير معروف في السؤال: ${question.title}`);
        return option.label;
      });
      return JSON.stringify(labels);
    }
    case "ranking": {
      if (!Array.isArray(answer) || answer.length !== question.options.length) {
        throw new Error(`الترتيب غير مكتمل في السؤال: ${question.title}`);
      }
      return answer.map((value, answerOrder) => {
        const option = findOption(question, value);
        if (!option) throw new Error(`خيار ترتيب غير معروف في السؤال: ${question.title}`);
        return { id: Number(option.id) || option.id, order: option.order, answerOrder };
      });
    }
    default:
      throw new Error(`لا يمكن إرسال السؤال: ${question.title}`);
  }
}

function serializeMatrix(
  question: FormQuestion,
  answer: AnswerValue,
): { id: string | number; key: string } {
  const option = findOption(question, String(answer ?? ""));
  if (!option) throw new Error(`خيار غير معروف في الصف: ${question.title}`);
  const numericId = Number(option.id);
  return {
    id: Number.isFinite(numericId) ? numericId : option.id,
    key: option.key,
  };
}

export function serializeResponse(form: LoadedForm, answers: Record<string, AnswerValue>) {
  const serialized: Array<{ questionId: string; answer1: unknown }> = [];
  const matrixRowIds = new Set(form.questions.flatMap((question) => question.rows.map((row) => row.id)));

  for (const question of allQuestions(form)) {
    if (question.kind === "matrix") continue;
    if (question.kind === "unsupported") {
      if (question.required) {
        throw new Error(`السؤال مطلوب وغير مدعوم: ${question.title}`);
      }
      continue;
    }

    const answer = answers[question.id];
    const empty =
      answer === undefined ||
      answer === null ||
      answer === "" ||
      (Array.isArray(answer) && answer.length === 0);
    if (question.required && empty) {
      throw new Error(`السؤال مطلوب بلا إجابة: ${question.title}`);
    }

    if (matrixRowIds.has(question.id)) {
      serialized.push({
        questionId: question.id,
        answer1: empty ? null : serializeMatrix(question, answer ?? null),
      });
      continue;
    }

    serialized.push({
      questionId: question.id,
      answer1: empty
        ? question.kind === "ranking"
          ? []
          : null
        : serializeAnswer(question, answer ?? null),
    });
  }
  return serialized;
}

export async function submitOneResponse(
  rawUrl: string,
  answers: Record<string, AnswerValue>,
  startDate: string,
  submitDate: string,
): Promise<{ responseId: string }> {
  const session = await openFormsSession(rawUrl);
  const payload = await formsApi(session, session.prefetchUrl);
  const form = normalizeLoadedForm(payload, session.responseUrl);
  if (form.uniqueResponse) {
    throw new Error("النموذج يسمح باستجابة واحدة فقط لكل شخص. عطّل هذا الخيار ثم أعد المحاولة.");
  }
  const serialized = serializeResponse(form, answers);
  const submitUrl = `${session.formsHost}/formapi/api/${encodeURIComponent(session.ownerTenantId)}/users/${encodeURIComponent(session.ownerId)}/forms('${encodeURIComponent(session.formId)}')/responses`;
  const result = (await formsApi(session, submitUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json;charset=UTF-8" },
    body: JSON.stringify({
      startDate,
      submitDate,
      answers: JSON.stringify(serialized),
    }),
  })) as { id?: string | number };
  const responseId = String(result.id ?? "");
  if (!responseId) {
    throw new Error("قبل النموذج الطلب دون إرجاع رقم الاستجابة.");
  }
  return { responseId };
}
