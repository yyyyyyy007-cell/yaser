import { MAX_AVERAGE_SECONDS, MIN_AVERAGE_SECONDS } from "./limits";

export interface TimedSlot {
  startDate: string;
  submitDate: string;
  durationSeconds: number;
}

export function assertAverageSeconds(value: number): number {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error("متوسط وقت الإجابة يجب أن يكون عدداً صحيحاً بالثواني.");
  }
  if (value < MIN_AVERAGE_SECONDS || value > MAX_AVERAGE_SECONDS) {
    throw new Error(
      `متوسط وقت الإجابة يجب أن يكون بين ${MIN_AVERAGE_SECONDS} و ${MAX_AVERAGE_SECONDS} ثانية.`,
    );
  }
  return value;
}

function clampDuration(seconds: number): number {
  return Math.max(MIN_AVERAGE_SECONDS, Math.min(MAX_AVERAGE_SECONDS, Math.round(seconds)));
}

export function buildSchedule(
  total: number,
  averageSeconds: number,
  random: () => number,
  now = Date.now(),
): TimedSlot[] {
  assertAverageSeconds(averageSeconds);
  if (!Number.isInteger(total) || total < 1) {
    throw new Error("العدد الكلي للاستجابات غير صالح.");
  }

  const durations = Array.from({ length: total }, () => {
    const factor = 0.72 + random() * 0.56;
    return clampDuration(averageSeconds * factor);
  });

  const slots: TimedSlot[] = [];
  let cursor = now - 15_000;
  for (let index = total - 1; index >= 0; index -= 1) {
    const durationSeconds = durations[index];
    const submit = cursor;
    const start = submit - durationSeconds * 1000;
    slots[index] = {
      startDate: new Date(start).toISOString(),
      submitDate: new Date(submit).toISOString(),
      durationSeconds,
    };
    const gapSeconds = 4 + Math.floor(random() * 18);
    cursor = start - gapSeconds * 1000;
  }
  return slots;
}

export function averageDuration(slots: Array<{ durationSeconds: number }>): number {
  if (slots.length === 0) return 0;
  const sum = slots.reduce((total, slot) => total + slot.durationSeconds, 0);
  return Math.round((sum / slots.length) * 10) / 10;
}
