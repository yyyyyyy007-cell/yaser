import assert from "node:assert/strict";
import test from "node:test";
import { mulberry32 } from "../lib/random.ts";
import { averageDuration, buildSchedule } from "../lib/timing.ts";

test("schedule durations stay near the requested average", () => {
  const slots = buildSchedule(20, 40, mulberry32(99), Date.parse("2026-12-23T12:00:00.000Z"));
  assert.equal(slots.length, 20);
  for (const slot of slots) {
    assert.ok(slot.durationSeconds >= 28 && slot.durationSeconds <= 52);
    assert.equal(Date.parse(slot.submitDate) - Date.parse(slot.startDate), slot.durationSeconds * 1000);
  }
  const average = averageDuration(slots);
  assert.ok(average >= 34 && average <= 46);
});
