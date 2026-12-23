export type QuestionKind =
  | "single"
  | "multi"
  | "text"
  | "rating"
  | "date"
  | "ranking"
  | "matrix"
  | "unsupported";

export interface FormOption {
  id: string;
  key: string;
  label: string;
  order: number;
}

export interface FormQuestion {
  id: string;
  title: string;
  kind: QuestionKind;
  required: boolean;
  options: FormOption[];
  rows: FormQuestion[];
  multiline: boolean;
  minRating: number;
  maxRating: number;
  scale?: boolean;
  unsupportedReason?: string;
}

export interface LoadedForm {
  id: string;
  title: string;
  description: string;
  responseUrl: string;
  anonymous: boolean;
  uniqueResponse: boolean;
  questions: FormQuestion[];
  warnings: string[];
}

export type AnswerValue = string | number | string[] | null;

export interface PlannedResponse {
  index: number;
  answers: Record<string, AnswerValue>;
  startDate: string;
  submitDate: string;
  durationSeconds: number;
}

export interface QuotaInput {
  total: number;
  averageSeconds: number;
  options: Record<string, Record<string, number>>;
  texts: Record<string, Array<{ text: string; count: number }>>;
  dates: Record<string, string>;
}
