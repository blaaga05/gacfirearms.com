import test from 'node:test';
import assert from 'node:assert/strict';
import { zonedToUtc, groupSlots, buildIcs, reasonLabel, fmtWhen } from '../appointments.mjs';

test('shop wall-clock time converts to UTC across daylight saving', () => {
  assert.equal(zonedToUtc('2026-12-17', '10:00', 'America/New_York').toISOString(), '2026-12-17T15:00:00.000Z');
  assert.equal(zonedToUtc('2026-07-01', '10:00', 'America/New_York').toISOString(), '2026-07-01T14:00:00.000Z');
});
test('slots group by shop day, not the viewer day', () => {
  // 03:30 UTC on the 18th is still the evening of the 17th in Georgia.
  const g = groupSlots(['2026-12-17T15:00:00+00:00', '2026-12-18T03:30:00+00:00', '2026-12-18T15:00:00+00:00'], 'America/New_York');
  assert.deepEqual(g.map((d) => [d.day, d.slots.length]), [['2026-12-17', 2], ['2026-12-18', 1]]);
});
test('calendar file carries the confirmed visit time and address', () => {
  const ics = buildIcs({ id: 'a1', reason: 'nfa', starts_at: '2026-12-17T15:00:00Z', ends_at: '2026-12-17T15:30:00Z', contact: { address: '1 Main St, Town', phone: '555' } });
  assert.match(ics, /DTSTART:20261217T150000Z/);
  assert.match(ics, /LOCATION:1 Main St\\, Town/);
  assert.match(ics, /NFA \/ suppressor paperwork/);
});
test('labels and formatting', () => {
  assert.equal(reasonLabel('pickup'), 'Firearm pickup / transfer');
  assert.equal(fmtWhen('2026-12-17T15:00:00Z', 'America/New_York'), 'Thu, Dec 17 · 10:00 AM');
});
import { to12, to24, label12 } from '../appointments.mjs';
test('12-hour conversion keeps AM and PM straight', () => {
  assert.deepEqual(to12('17:30'), { h: 5, m: 30, pm: true });
  assert.deepEqual(to12('00:15'), { h: 12, m: 15, pm: false });
  assert.equal(to24(12, 0, false), '00:00');
  assert.equal(to24(12, 0, true), '12:00');
  assert.equal(to24(5, 30, true), '17:30');
  assert.equal(label12('05:25'), '5:25 AM');
});
import { upcomingForBanner, relativeDay, countdown } from '../appointments.mjs';
test('owner reminder lists confirmed visits in the next week and counts requests', () => {
  const now = Date.parse('2026-12-16T15:00:00Z');
  const list = [
    { status: 'confirmed', starts_at: '2026-12-16T16:00:00Z', ends_at: '2026-12-16T16:30:00Z' },
    { status: 'confirmed', starts_at: '2026-12-30T16:00:00Z', ends_at: '2026-12-30T16:30:00Z' },
    { status: 'confirmed', starts_at: '2026-12-15T16:00:00Z', ends_at: '2026-12-15T16:30:00Z' },
    { status: 'requested', starts_at: '2026-12-18T16:00:00Z', ends_at: '2026-12-18T16:30:00Z' },
    { status: 'cancelled', starts_at: '2026-12-17T16:00:00Z', ends_at: '2026-12-17T16:30:00Z' },
  ];
  const r = upcomingForBanner(list, now);
  assert.equal(r.soon.length, 1); assert.equal(r.waiting, 1);
  assert.equal(relativeDay('2026-12-16T16:00:00Z', 'America/New_York', now), 'Today');
  assert.equal(relativeDay('2026-12-17T16:00:00Z', 'America/New_York', now), 'Tomorrow');
  assert.equal(countdown('2026-12-16T16:00:00Z', now), 'in 1 hr');
  assert.equal(countdown('2026-12-16T15:45:00Z', now), 'in 45 min');
});
import { bookingMissing } from '../appointments.mjs';
test('booking form names the first thing still missing', () => {
  const full = { reason: 'pickup', note: '', day: '2026-12-28', slot: '2026-12-28T22:30:00Z' };
  assert.equal(bookingMissing(full), null);
  assert.equal(bookingMissing({ ...full, reason: '' }).field, 'reason');
  assert.equal(bookingMissing({ ...full, reason: 'other', note: ' a ' }).field, 'note');
  assert.equal(bookingMissing({ ...full, day: null, slot: null }).field, 'day');
  assert.equal(bookingMissing({ ...full, slot: null }).field, 'time');
});
