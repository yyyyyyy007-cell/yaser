"use client";

import { useMemo, useState } from "react";
import { MAX_RESPONSES } from "@/lib/limits";
import { equalSplit } from "@/lib/quota";
import {
  detectReversedScale,
  isScoredQuestion,
  optionScore,
  scoreReport,
  type ScoreReport,
} from "@/lib/score";
import type { FormQuestion, LoadedForm, PlannedResponse, QuotaInput } from "@/lib/types";

type TextRow = { text: string; count: number };

function fillable(form: LoadedForm): FormQuestion[] {
  return form.questions.flatMap((question) => {
    if (question.kind === "matrix") return question.rows;
    if (question.kind === "unsupported") return [];
    return [question];
  });
}

function questionSum(
  question: FormQuestion,
  options: Record<string, Record<string, number>>,
  texts: Record<string, TextRow[]>,
): number {
  if (question.kind === "text") {
    return (texts[question.id] ?? []).reduce((sum, row) => sum + (Number(row.count) || 0), 0);
  }
  return question.options.reduce(
    (sum, option) => sum + (Number(options[question.id]?.[option.id]) || 0),
    0,
  );
}

function QuestionCounter({
  sum,
  total,
  multi,
  required,
}: {
  sum: number;
  total: number;
  multi: boolean;
  required: boolean;
}) {
  const matches = multi ? (required ? sum >= total : true) : required ? sum === total : sum <= total;
  return (
    <div className={`counter ${matches ? "match" : "mismatch"}`}>
      المجموع: {sum} من {total}
    </div>
  );
}

function LiveQuestionPercent({
  form,
  questionId,
  options,
  reverseScale,
}: {
  form: LoadedForm;
  questionId: string;
  options: Record<string, Record<string, number>>;
  reverseScale: boolean;
}) {
  const report = scoreReport(form, options, reverseScale).questions.find(
    (question) => question.questionId === questionId,
  );
  if (!report) return null;
  return <p className="small">نسبة السؤال: {report.percent}%</p>;
}

function kindLabel(question: FormQuestion): string {
  if (question.kind === "single") return "اختيار واحد";
  if (question.kind === "multi") return "اختيار متعدد";
  if (question.kind === "text") return "نص";
  if (question.kind === "rating") return "تقييم";
  if (question.kind === "date") return "تاريخ";
  if (question.kind === "ranking") return "ترتيب";
  return "غير مدعوم";
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || "حدث خطأ.");
  }
  return data;
}

export default function HomePage() {
  const [url, setUrl] = useState("");
  const [form, setForm] = useState<LoadedForm | null>(null);
  const [total, setTotal] = useState(10);
  const [averageSeconds, setAverageSeconds] = useState(45);
  const [fillMode, setFillMode] = useState<"manual" | "percent">("manual");
  const [targetPercent, setTargetPercent] = useState(85);
  const [reverseScale, setReverseScale] = useState(false);
  const [scores, setScores] = useState<ScoreReport | null>(null);
  const [options, setOptions] = useState<Record<string, Record<string, number>>>({});
  const [texts, setTexts] = useState<Record<string, TextRow[]>>({});
  const [dates, setDates] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<PlannedResponse[] | null>(null);
  const [realized, setRealized] = useState<Record<string, Record<string, number>>>({});
  const [planAverage, setPlanAverage] = useState<number | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [sent, setSent] = useState(0);
  const [failed, setFailed] = useState<string[]>([]);

  const questions = useMemo(() => (form ? fillable(form) : []), [form]);

  function seedDefaults(nextForm: LoadedForm, nextTotal: number) {
    const nextOptions: Record<string, Record<string, number>> = {};
    const nextTexts: Record<string, TextRow[]> = {};
    const nextDates: Record<string, string> = {};
    for (const question of fillable(nextForm)) {
      if (question.kind === "single" || question.kind === "rating" || question.kind === "multi") {
        const split =
          question.kind === "multi"
            ? question.options.map(() => nextTotal)
            : equalSplit(nextTotal, question.options.length);
        nextOptions[question.id] = Object.fromEntries(
          question.options.map((option, index) => [option.id, split[index] ?? 0]),
        );
      }
      if (question.kind === "text") {
        nextTexts[question.id] = [
          { text: question.required ? "إجابة" : "", count: question.required ? nextTotal : 0 },
        ];
      }
      if (question.kind === "date") {
        nextDates[question.id] = new Date().toISOString().slice(0, 10);
      }
    }
    setOptions(nextOptions);
    setTexts(nextTexts);
    setDates(nextDates);
  }

  async function openForm() {
    setBusy(true);
    setError("");
    setStatus("");
    setPlan(null);
    setSent(0);
    setFailed([]);
    try {
      const data = await postJson<{ form: LoadedForm }>("/api/form", { url });
      setForm(data.form);
      seedDefaults(data.form, total);
      setReverseScale(detectReversedScale(data.form));
      setScores(null);
      setStatus(`تم فتح النموذج: ${data.form.title}`);
    } catch (err) {
      setForm(null);
      setError(err instanceof Error ? err.message : "تعذر فتح النموذج.");
    } finally {
      setBusy(false);
    }
  }

  function applyEqualSplit() {
    if (!form) return;
    seedDefaults(form, total);
    setPlan(null);
  }

  function quotaPayload(): QuotaInput {
    return { total, averageSeconds, options, texts, dates };
  }

  async function previewPlan(mode: "counts" | "target" = "counts") {
    if (!form) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const data = await postJson<{
        plan: PlannedResponse[];
        realized: Record<string, Record<string, number>>;
        averageSeconds: number;
        options: Record<string, Record<string, number>>;
        scores: ScoreReport;
      }>("/api/plan", {
        url,
        ...quotaPayload(),
        mode,
        targetPercent,
        reverseScale,
      });
      if (mode === "target") setOptions(data.options);
      setPlan(data.plan);
      setRealized(data.realized);
      setPlanAverage(data.averageSeconds);
      setScores(data.scores);
      setStatus(
        mode === "target"
          ? "تم توزيع الاستجابات عشوائياً حسب النسبة المطلوبة."
          : "تم تجهيز الاستجابات العشوائية حسب الأعداد.",
      );
    } catch (err) {
      setPlan(null);
      setError(err instanceof Error ? err.message : "تعذر تجهيز الاستجابات.");
    } finally {
      setBusy(false);
    }
  }

  async function submitPlan() {
    if (!plan || !confirmed) return;
    setBusy(true);
    setError("");
    setFailed([]);
    setSent(0);
    const failures: string[] = [];
    for (const response of plan) {
      setStatus(`جارٍ إرسال الاستجابة ${response.index} من ${plan.length}...`);
      try {
        await postJson("/api/submit", {
          url,
          confirmed: true,
          answers: response.answers,
          startDate: response.startDate,
          submitDate: response.submitDate,
        });
        setSent((value) => value + 1);
      } catch (err) {
        failures.push(
          `الاستجابة ${response.index}: ${err instanceof Error ? err.message : "فشل الإرسال"}`,
        );
        setFailed([...failures]);
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    setBusy(false);
    setStatus(
      failures.length === 0
        ? `تم إرسال ${plan.length} استجابة.`
        : `اكتمل الإرسال مع ${failures.length} حالة فشل.`,
    );
  }

  return (
    <main>
      <h1>تعبئة نماذج Microsoft Forms</h1>
      <p className="lead">
        هذه الأداة تعمل على جهازك فقط. الصق رابط نموذجك، وحدد العدد الكلي ومتوسط وقت الإجابة
        بالثواني. بعدها اختر إما إدخال أعداد خيارات الأسئلة بنفسك، أو إدخال النسبة الكلية للاستبانة.
      </p>

      <section className="card">
        <label htmlFor="form-url">رابط النموذج</label>
        <input
          id="form-url"
          type="url"
          dir="ltr"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://forms.office.com/r/..."
        />
        <div className="actions">
          <button type="button" onClick={openForm} disabled={busy || !url.trim()}>
            فتح النموذج وقراءة الأسئلة
          </button>
        </div>
      </section>

      {form && (
        <section className="card">
          <h2>{form.title}</h2>
          {form.description && <p className="lead">{form.description}</p>}
          <div className="row">
            <div>
              <label htmlFor="total">العدد الكلي للاستجابات</label>
              <input
                id="total"
                type="number"
                min={1}
                max={MAX_RESPONSES}
                value={total}
                onChange={(event) => setTotal(Number(event.target.value))}
              />
            </div>
            <div>
              <label htmlFor="average">متوسط وقت الإجابة بالثواني</label>
              <input
                id="average"
                type="number"
                min={3}
                max={3600}
                value={averageSeconds}
                onChange={(event) => setAverageSeconds(Number(event.target.value))}
              />
            </div>
          </div>
          <p className="small">
            كل استجابة تأخذ مدة قريبة من هذا المتوسط، مع اختلاف بسيط حتى لا تتساوى الأزمنة.
          </p>
          <div className="actions">
            <button
              type="button"
              className={fillMode === "manual" ? "" : "secondary"}
              onClick={() => {
                setFillMode("manual");
                setPlan(null);
              }}
            >
              إدخال أعداد الخيارات
            </button>
            <button
              type="button"
              className={fillMode === "percent" ? "" : "secondary"}
              onClick={() => {
                setFillMode("percent");
                setPlan(null);
              }}
            >
              النسبة الكلية للاستبانة
            </button>
          </div>
          {fillMode === "percent" && (
            <>
              <div className="row" style={{ marginTop: 12 }}>
                <div>
                  <label htmlFor="target">النسبة المطلوبة للاستبانة %</label>
                  <input
                    id="target"
                    type="number"
                    min={20}
                    max={100}
                    value={targetPercent}
                    onChange={(event) => setTargetPercent(Number(event.target.value))}
                  />
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={reverseScale}
                    onChange={(event) => setReverseScale(event.target.checked)}
                  />
                  <span>عكس الدرجات: الخيار الأول = 1 والأخير = 5</span>
                </label>
              </div>
              <p className="small">
                أسئلة التدرج من 5 إلى 1 تُحسب بهذا الشكل: نسبة السؤال = مجموع الدرجات ÷ (عدد
                الاستجابات × 5) × 100، والنسبة العامة هي متوسط نسب الأسئلة.
              </p>
            </>
          )}
          {fillMode === "manual" && (
            <div className="actions">
              <button type="button" className="secondary" onClick={applyEqualSplit}>
                توزيع العدد بالتساوي على الخيارات
              </button>
            </div>
          )}
          {form.warnings.length > 0 && (
            <div className="warnings">
              {form.warnings.map((warning) => (
                <div key={warning}>{warning}</div>
              ))}
            </div>
          )}
        </section>
      )}

      {form &&
        questions.map((question, index) => (
          <section className="card question" key={question.id}>
            <h3>
              {index + 1}. {question.title}
            </h3>
            <div className="meta">
              {kindLabel(question)} · {question.required ? "مطلوب" : "اختياري"}
            </div>

            {(question.kind === "single" || question.kind === "multi" || question.kind === "rating") &&
              question.options.map((option) => (
                <div className="option" key={option.id}>
                  <span>
                    {option.label}
                    {isScoredQuestion(question) && optionScore(question, option.id, reverseScale)
                      ? ` · درجة ${optionScore(question, option.id, reverseScale)}`
                      : ""}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={total}
                    readOnly={fillMode === "percent"}
                    value={options[question.id]?.[option.id] ?? 0}
                    onChange={(event) =>
                      setOptions((current) => ({
                        ...current,
                        [question.id]: {
                          ...(current[question.id] ?? {}),
                          [option.id]: Number(event.target.value),
                        },
                      }))
                    }
                  />
                </div>
              ))}

            {question.kind === "text" &&
              (texts[question.id] ?? []).map((row, rowIndex) => (
                <div className="option" key={`${question.id}-${rowIndex}`}>
                  <input
                    type="text"
                    value={row.text}
                    placeholder="نص الإجابة"
                    onChange={(event) =>
                      setTexts((current) => {
                        const next = [...(current[question.id] ?? [])];
                        next[rowIndex] = { ...next[rowIndex], text: event.target.value };
                        return { ...current, [question.id]: next };
                      })
                    }
                  />
                  <input
                    type="number"
                    min={0}
                    max={total}
                    value={row.count}
                    onChange={(event) =>
                      setTexts((current) => {
                        const next = [...(current[question.id] ?? [])];
                        next[rowIndex] = { ...next[rowIndex], count: Number(event.target.value) };
                        return { ...current, [question.id]: next };
                      })
                    }
                  />
                </div>
              ))}

            {question.kind === "text" && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  setTexts((current) => ({
                    ...current,
                    [question.id]: [...(current[question.id] ?? []), { text: "", count: 0 }],
                  }))
                }
              >
                إضافة نص إجابة
              </button>
            )}

            {question.kind === "date" && (
              <input
                type="date"
                value={dates[question.id] ?? ""}
                onChange={(event) =>
                  setDates((current) => ({ ...current, [question.id]: event.target.value }))
                }
              />
            )}

            {question.kind === "ranking" && (
              <p className="small">يُعاد ترتيب الخيارات عشوائياً في كل استجابة.</p>
            )}

            {(question.kind === "single" ||
              question.kind === "multi" ||
              question.kind === "rating" ||
              question.kind === "text") && (
              <QuestionCounter
                sum={questionSum(question, options, texts)}
                total={total}
                multi={question.kind === "multi"}
                required={question.required}
              />
            )}
            {form && isScoredQuestion(question) && (
              <LiveQuestionPercent
                form={form}
                questionId={question.id}
                options={options}
                reverseScale={reverseScale}
              />
            )}
          </section>
        ))}

      {form && scoreReport(form, options, reverseScale).overallPercent !== null && (
        <section className="card">
          <strong>
            النسبة العامة الحالية: {scoreReport(form, options, reverseScale).overallPercent}%
          </strong>
          <p className="small">المطلوب: {targetPercent}%</p>
        </section>
      )}

      {form && (
        <section className="card">
          <div className="actions">
            {fillMode === "manual" ? (
              <button type="button" onClick={() => previewPlan("counts")} disabled={busy}>
                معاينة التوزيع العشوائي
              </button>
            ) : (
              <button type="button" onClick={() => previewPlan("target")} disabled={busy}>
                توزيع عشوائي حسب النسبة
              </button>
            )}
          </div>
        </section>
      )}

      {plan && form && (
        <section className="card">
          <h2>المعاينة</h2>
          <p>
            عدد الاستجابات: {plan.length} · متوسط المدة المحسوب: {planAverage} ثانية
          </p>
          {scores?.overallPercent !== null && scores && (
            <div className="preview-item">
              <strong>نسب الأسئلة قبل الإرسال</strong>
              {scores.questions.map((question) => (
                <div className="small" key={question.questionId}>
                  {question.title}: {question.percent}%
                </div>
              ))}
              <p>
                متوسط النسب: {scores.overallPercent}% · المطلوب: {targetPercent}%
              </p>
            </div>
          )}
          {questions
            .filter((question) => realized[question.id])
            .map((question) => (
              <div className="preview-item" key={question.id}>
                <strong>{question.title}</strong>
                <div className="small">
                  {Object.entries(realized[question.id]).map(([label, count]) => (
                    <div key={label}>
                      {label}: {count}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          <div className="preview-item">
            <strong>عينة من أول استجابتين</strong>
            {plan.slice(0, 2).map((response) => (
              <p className="small" key={response.index}>
                الاستجابة {response.index}: المدة {response.durationSeconds} ثانية
              </p>
            ))}
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <span>أؤكد أن هذا النموذج ملكي أو لدي إذن بتعبئته، وأوافق على إرسال هذه الاستجابات.</span>
          </label>
          <div className="actions">
            <button type="button" onClick={submitPlan} disabled={busy || !confirmed}>
              إرسال الاستجابات
            </button>
          </div>
          {(busy || sent > 0) && (
            <div className="progress">
              <span style={{ width: `${Math.round((sent / plan.length) * 100)}%` }} />
            </div>
          )}
        </section>
      )}

      {status && <div className="ok">{status}</div>}
      {error && <div className="error">{error}</div>}
      {failed.length > 0 && (
        <div className="error">
          {failed.map((item) => (
            <div key={item}>{item}</div>
          ))}
        </div>
      )}
    </main>
  );
}
