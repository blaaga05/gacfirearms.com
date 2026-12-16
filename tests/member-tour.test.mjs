import test from 'node:test';
import assert from 'node:assert/strict';
import { TOUR_STEPS } from '../member-tour.mjs';
test('tour covers every member tab and ends at How It Works', () => {
  const panels = TOUR_STEPS.map((s) => s.panel).filter(Boolean);
  for (const k of ['collection', 'live', 'messages', 'orders', 'appointments', 'mine', 'awards', 'profile', 'guide']) assert.ok(panels.includes(k), k);
  assert.equal(TOUR_STEPS.at(-1).panel, 'guide');
  assert.equal(TOUR_STEPS.filter((s) => s.last).length, 1);
});
