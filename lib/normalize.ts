import type { FormOption, FormQuestion, LoadedForm, QuestionKind } from "./types";

interface RawChoice {
  id?: string | number;
  key?: string | number;
  order?: number;
  description?: string | null;
  displayText?: string | null;
  Description?: string | null;
  DisplayText?: string | null;
}

interface RawQuestion {
  id?: string;
  groupId?: string | null;
  order?: number;
  title?: string;
  type?: string;
  required?: boolean;
  isRequired?: boolean;
  questionInfo?: string | Record<string, unknown>;
  deserializedQuestionInfo?: Record<string, unknown>;
  choices?: RawChoice[];
}

function decodeText(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function parseInfo(question: RawQuestion): Record<string, unknown> {
  if (question.deserializedQuestionInfo && typeof question.deserializedQuestionInfo === "object") {
    return question.deserializedQuestionInfo;
  }
  if (question.questionInfo && typeof question.questionInfo === "object") {
    return question.questionInfo;
  }
  if (typeof question.questionInfo === "string" && question.questionInfo.trim()) {
    try {
      const parsed = JSON.parse(question.questionInfo) as unknown;
      if (parsed && typeof parsed === "object") {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function choiceLabel(choice: RawChoice): string {
  return decodeText(
    String(choice.description ?? choice.Description ?? choice.displayText ?? choice.DisplayText ?? ""),
  );
}

function normalizeOptions(question: RawQuestion, info: Record<string, unknown>): FormOption[] {
  const configured = Array.isArray(info.Choices) ? (info.Choices as RawChoice[]) : [];
  const source = configured.length > 0 ? configured : (question.choices ?? []);
  return source
    .map((choice, index) => {
      const label = choiceLabel(choice) || `خيار ${index + 1}`;
      const id = String(choice.id ?? index + 1);
      const key = String(choice.key ?? id);
      return {
        id,
        key,
        label,
        order: typeof choice.order === "number" ? choice.order : index,
      };
    })
    .sort((left, right) => left.order - right.order);
}

function kindFor(type: string, info: Record<string, unknown>): QuestionKind {
  if (type === "Question.Choice") {
    return Number(info.ChoiceType) === 2 ? "multi" : "single";
  }
  if (type === "Question.TextField") return "text";
  if (type === "Question.Rating" || type === "Question.NPS") return "rating";
  if (type === "Question.DateTime") return "date";
  if (type === "Question.Ranking") return "ranking";
  if (type === "Question.MatrixChoiceGroup" || type === "Question.MatrixChoice") return "matrix";
  return "unsupported";
}

function ratingBounds(type: string, info: Record<string, unknown>): { min: number; max: number } {
  if (type === "Question.NPS") return { min: 0, max: 10 };
  const min = Number(info.MinRating ?? 1);
  const length = Number(info.Length ?? 5);
  const safeMin = Number.isFinite(min) ? min : 1;
  const safeLength = Number.isFinite(length) && length > 0 ? length : 5;
  return { min: safeMin, max: safeMin + safeLength - 1 };
}

function ratingOptions(min: number, max: number): FormOption[] {
  const options: FormOption[] = [];
  for (let value = min; value <= max; value += 1) {
    options.push({
      id: String(value),
      key: String(value),
      label: String(value),
      order: value,
    });
  }
  return options;
}

function unsupportedReason(type: string): string | undefined {
  if (type === "Question.FileUpload") {
    return "رفع الملفات غير مدعوم في التعبئة التلقائية.";
  }
  if (type.startsWith("Question.")) {
    return `نوع السؤال غير مدعوم: ${type.replace("Question.", "")}`;
  }
  return "نوع السؤال غير مدعوم.";
}

function toQuestion(raw: RawQuestion, inheritedOptions?: FormOption[]): FormQuestion {
  const type = raw.type ?? "";
  const info = parseInfo(raw);
  const kind = kindFor(type, info);
  const bounds = ratingBounds(type, info);
  let options = inheritedOptions ?? normalizeOptions(raw, info);
  if (kind === "rating") {
    options = ratingOptions(bounds.min, bounds.max);
  }
  if (Boolean(info.AllowOtherAnswer) && (kind === "single" || kind === "multi")) {
    options = [
      ...options,
      { id: "__other__", key: "__other__", label: "أخرى", order: options.length + 1000 },
    ];
  }

  return {
    id: String(raw.id ?? ""),
    title: decodeText(raw.title ?? "") || "سؤال بدون عنوان",
    kind,
    required: Boolean(raw.required ?? raw.isRequired ?? info.Required ?? info.IsRequired),
    options,
    rows: [],
    multiline: Boolean(info.Multiline),
    minRating: bounds.min,
    maxRating: bounds.max,
    unsupportedReason: kind === "unsupported" ? unsupportedReason(type) : undefined,
  };
}

function parseSettings(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "object") return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

function hasBranching(questions: RawQuestion[]): boolean {
  return questions.some((question) => {
    const info = parseInfo(question);
    const choices = [
      ...(Array.isArray(info.Choices) ? (info.Choices as Array<Record<string, unknown>>) : []),
      ...((question.choices ?? []) as Array<Record<string, unknown>>),
    ];
    return choices.some((choice) => {
      const branch = choice.BranchInfo as { TargetQuestionId?: string } | undefined;
      return Boolean(branch?.TargetQuestionId);
    });
  });
}

export function normalizeLoadedForm(payload: unknown, responseUrl: string): LoadedForm {
  if (!payload || typeof payload !== "object") {
    throw new Error("تعذر قراءة بيانات النموذج.");
  }
  const root = payload as Record<string, unknown>;
  const form = (root.form && typeof root.form === "object" ? root.form : root) as Record<
    string,
    unknown
  >;
  const rawQuestions = Array.isArray(form.questions) ? (form.questions as RawQuestion[]) : [];
  const settings = parseSettings(form.settings);
  const byId = new Map<string, FormQuestion>();
  const topLevel: FormQuestion[] = [];

  const sorted = [...rawQuestions].sort((left, right) => (left.order ?? 0) - (right.order ?? 0));
  for (const raw of sorted) {
    if (!raw.id) continue;
    const question = toQuestion(raw);
    byId.set(question.id, question);
    if (!raw.groupId) topLevel.push(question);
  }

  for (const raw of sorted) {
    if (!raw.id || !raw.groupId) continue;
    const parent = byId.get(raw.groupId);
    const child = byId.get(raw.id);
    if (!parent || !child) continue;
    child.options = parent.options;
    child.required = parent.required || child.required;
    child.kind = "single";
    child.scale = true;
    parent.rows.push(child);
  }

  const warnings: string[] = [];
  if (settings.RequiresUniqueResponse === true) {
    warnings.push("النموذج مضبوط على استجابة واحدة لكل شخص. عطّل هذا الخيار قبل الإرسال المتكرر.");
  }
  if (settings.IsAnonymous === false) {
    warnings.push("النموذج قد يطلب تسجيل الدخول. اضبطه على: يمكن لأي شخص الرد.");
  }
  if (hasBranching(rawQuestions)) {
    warnings.push("النموذج يحتوي على تفريع. التعبئة تفترض ظهور كل الأسئلة في كل استجابة.");
  }
  for (const question of topLevel) {
    if (question.kind === "unsupported") {
      warnings.push(`${question.title}: ${question.unsupportedReason}`);
    }
  }

  return {
    id: String(form.id ?? ""),
    title: decodeText(String(form.title ?? "")) || "نموذج بدون عنوان",
    description: decodeText(String(form.description ?? "")),
    responseUrl,
    anonymous: settings.IsAnonymous !== false,
    uniqueResponse: settings.RequiresUniqueResponse === true,
    questions: topLevel,
    warnings,
  };
}
