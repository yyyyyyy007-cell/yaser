const ALLOWED_HOSTS = new Set([
  "forms.office.com",
  "forms.cloud.microsoft",
  "forms.microsoft.com",
]);

const FORM_ID_PATTERN = /^[A-Za-z0-9_-]{20,200}$/;
const SHORT_CODE_PATTERN = /^[A-Za-z0-9]{6,32}$/;

export function isAllowedFormsHost(hostname: string): boolean {
  return ALLOWED_HOSTS.has(hostname.toLowerCase());
}

export function assertAllowedFormsUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("رابط النموذج غير صالح.");
  }
  if (url.protocol !== "https:") {
    throw new Error("يُقبل رابط النموذج عبر HTTPS فقط.");
  }
  if (!isAllowedFormsHost(url.hostname)) {
    throw new Error("الرابط يجب أن يكون من Microsoft Forms.");
  }
  return url;
}

export function normalizeFormInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("أدخل رابط النموذج.");
  }
  if (trimmed.length > 2000) {
    throw new Error("رابط النموذج طويل جداً.");
  }

  if (FORM_ID_PATTERN.test(trimmed) && !trimmed.includes(".")) {
    return `https://forms.cloud.microsoft/Pages/ResponsePage.aspx?id=${encodeURIComponent(trimmed)}`;
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = assertAllowedFormsUrl(withProtocol.replace(/^http:\/\//i, "https://"));
  const path = url.pathname.toLowerCase();

  if (path.includes("designpage")) {
    throw new Error("هذا رابط تعديل النموذج. استخدم رابط الرد الذي يبدأ بصفحة الاستجابة.");
  }

  const shortMatch = url.pathname.match(/^\/r\/([^/]+)\/?$/i);
  if (shortMatch) {
    if (!SHORT_CODE_PATTERN.test(shortMatch[1])) {
      throw new Error("الرابط المختصر غير صالح.");
    }
    return `https://${url.hostname}/r/${shortMatch[1]}`;
  }

  const formId =
    url.searchParams.get("id") ??
    url.searchParams.get("FormId") ??
    url.searchParams.get("formId");
  if (!formId || !FORM_ID_PATTERN.test(formId)) {
    throw new Error("رابط النموذج يجب أن يحتوي على معرّف النموذج.");
  }

  return `https://forms.cloud.microsoft/Pages/ResponsePage.aspx?id=${encodeURIComponent(formId)}`;
}

export function assertAllowedApiUrl(rawUrl: string): URL {
  const url = assertAllowedFormsUrl(rawUrl);
  if (!url.pathname.toLowerCase().startsWith("/formapi/")) {
    throw new Error("عنوان واجهة النموذج غير مسموح.");
  }
  return url;
}
