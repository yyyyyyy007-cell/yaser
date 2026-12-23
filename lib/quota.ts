import { shuffleInPlace } from "./random";

export function sumCounts(counts: number[]): number {
  return counts.reduce((total, count) => total + count, 0);
}

export function assertNonNegativeIntegers(counts: number[], label: string): void {
  for (const count of counts) {
    if (!Number.isInteger(count) || count < 0) {
      throw new Error(`${label}: الأعداد يجب أن تكون أعداداً صحيحة غير سالبة.`);
    }
  }
}

export function expandSingleChoice(
  total: number,
  counts: number[],
  random: () => number,
  required: boolean,
): Array<number | null> {
  assertNonNegativeIntegers(counts, "سؤال اختيار");
  const assigned = sumCounts(counts);
  if (required && assigned !== total) {
    throw new Error(`مجموع أعداد الخيارات يجب أن يساوي العدد الكلي (${total}). المجموع الحالي ${assigned}.`);
  }
  if (!required && assigned > total) {
    throw new Error(`مجموع أعداد الخيارات (${assigned}) أكبر من العدد الكلي (${total}).`);
  }

  const bag: Array<number | null> = [];
  counts.forEach((count, optionIndex) => {
    for (let copy = 0; copy < count; copy += 1) {
      bag.push(optionIndex);
    }
  });
  while (bag.length < total) {
    bag.push(null);
  }
  return shuffleInPlace(bag, random);
}

export function assignMultipleChoice(
  total: number,
  counts: number[],
  random: () => number,
  required: boolean,
): number[][] {
  assertNonNegativeIntegers(counts, "سؤال اختيار متعدد");
  for (const count of counts) {
    if (count > total) {
      throw new Error("عدد أي خيار في الاختيار المتعدد لا يتجاوز العدد الكلي.");
    }
  }

  const selections: number[][] = Array.from({ length: total }, () => []);
  counts.forEach((count, optionIndex) => {
    const order = shuffleInPlace(
      Array.from({ length: total }, (_, index) => index),
      random,
    );
    for (let pick = 0; pick < count; pick += 1) {
      selections[order[pick]].push(optionIndex);
    }
  });

  if (required) {
    for (let index = 0; index < total; index += 1) {
      if (selections[index].length > 0) continue;
      const donor = selections.findIndex(
        (chosen, donorIndex) => donorIndex !== index && chosen.length >= 2,
      );
      if (donor < 0) {
        throw new Error(
          "تعذر توزيع الاختيار المتعدد بحيث تحصل كل استجابة على خيار واحد على الأقل. زد أعداد الخيارات أو اجعل السؤال اختياراً واحداً.",
        );
      }
      const moved = selections[donor].pop();
      if (moved === undefined) {
        throw new Error("تعذر إكمال توزيع الاختيار المتعدد.");
      }
      selections[index].push(moved);
    }
  }

  return selections.map((chosen) => chosen.sort((left, right) => left - right));
}

export function equalSplit(total: number, parts: number): number[] {
  if (parts <= 0) return [];
  const base = Math.floor(total / parts);
  const remainder = total % parts;
  return Array.from({ length: parts }, (_, index) => base + (index < remainder ? 1 : 0));
}
