import assert from "node:assert/strict";
import test from "node:test";
import { assignMultipleChoice, equalSplit, expandSingleChoice, sumCounts } from "../lib/quota.ts";
import { mulberry32 } from "../lib/random.ts";

test("single choice expansion matches requested counts", () => {
  const random = mulberry32(42);
  const picks = expandSingleChoice(10, [4, 6], random, true);
  assert.equal(picks.length, 10);
  assert.equal(picks.filter((pick) => pick === 0).length, 4);
  assert.equal(picks.filter((pick) => pick === 1).length, 6);
});

test("multiple choice assignment matches option totals", () => {
  const random = mulberry32(7);
  const selections = assignMultipleChoice(8, [5, 3, 8], random, true);
  assert.equal(selections.length, 8);
  assert.equal(selections.filter((row) => row.includes(0)).length, 5);
  assert.equal(selections.filter((row) => row.includes(1)).length, 3);
  assert.equal(selections.filter((row) => row.includes(2)).length, 8);
  assert.ok(selections.every((row) => row.length > 0));
});

test("equal split uses the full total", () => {
  assert.deepEqual(equalSplit(10, 3), [4, 3, 3]);
  assert.equal(sumCounts(equalSplit(10, 3)), 10);
});
