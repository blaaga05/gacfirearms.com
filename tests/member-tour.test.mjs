import test from 'node:test';
import assert from 'node:assert/strict';
import { TOUR_STEPS } from '../member-tour.mjs';
test('tour covers every member tab, then How It Works, then ends on Turn on notifications', () => {
  const panels = TOUR_STEPS.map((s) => s.panel).filter(Boolean);
  for (const k of ['collection', 'live', 'messages', 'orders', 'appointments', 'mine', 'awards', 'profile', 'guide']) assert.ok(panels.includes(k), k);
  assert.equal(TOUR_STEPS.at(-2).panel, 'guide');
  assert.equal(TOUR_STEPS.at(-1).notify, true);
  assert.equal(TOUR_STEPS.filter((s) => s.notify).length, 1);
});
test('Current collection tab comes first, then the group picker', () => {
  const k = TOUR_STEPS.findIndex((s) => s.panel === 'collection');
  assert.equal(TOUR_STEPS[k + 1].target, '#collectionPickButton');
  assert.equal(TOUR_STEPS[k + 1].panel, undefined);
  assert.equal(TOUR_STEPS[k + 2].target, '#collectionDetailsLink');
});
