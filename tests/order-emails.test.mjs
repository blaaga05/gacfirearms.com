import test from 'node:test';
import assert from 'node:assert/strict';
import { orderEmail } from '../supabase/functions/gac-order-emails/order-emails.mjs';
const store = { reference: 'AK1', items: [{ name: 'Tee <b>', size: 'S', quantity: 2, unit_cents: 3000 }], shipping_cents: 0, tax_cents: 420, total_cents: 6420, shipping_address: { name: 'Pat', address1: '1 Main', city: 'Town', state: 'GA', postal_code: '30000' }, carrier: 'USPS', tracking_number: '9400', tracking_url: 'https://tools.usps.com/x' };
const gun = { reference: 'GAF1', firearm_name: 'Pistol', firearm_price_cents: 50000, shipping_cents: 3500, tax_cents: 0, total_cents: 53500, transfer_method: 'destination_ffl', destination_ffl_name: 'Shop', destination_ffl_city: 'Town', destination_ffl_state: 'TN', destination_ffl_phone: '555' };
const KINDS = [['store_confirmed', store], ['store_shipped', store], ['store_delivered', store], ['firearm_received', gun], ['firearm_approved', gun], ['firearm_denied', gun], ['firearm_shipped', gun], ['firearm_delivered', gun]];
test('every email thanks the customer, links the logo home and has no blanks', () => {
  for (const [k, o] of KINDS) {
    const m = orderEmail(k, o);
    assert.match(m.html, /Thank(s| you)/, k);
    assert.match(m.html, /<a href="https:\/\/gacfirearms\.com"[^>]*><img/, k);
    assert.doesNotMatch(m.html + m.subject, /undefined|NaN|null|\[object/, k);
  }
});
test('customer text is escaped and totals are right', () => {
  const { html } = orderEmail('store_confirmed', store);
  assert.match(html, /Tee &lt;b&gt; \(S\) × 2/); assert.match(html, /\$64\.20/); assert.match(html, /1 Main<br>Town, GA 30000/);
});
test('no transfer instructions in emails for orders shipped to a dealer', () => {
  for (const [k] of KINDS.filter(x => x[0].startsWith('firearm'))) assert.doesNotMatch(orderEmail(k, gun).html, /photo ID|background check|transfer fee/, k);
});
test('tracking button needs a secure link and a number', () => {
  assert.match(orderEmail('store_shipped', store).html, /Track your package/);
  assert.doesNotMatch(orderEmail('store_shipped', { ...store, tracking_url: 'javascript:alert(1)' }).html, /Track your package|javascript/);
  assert.doesNotMatch(orderEmail('store_shipped', { ...store, tracking_number: null }).html, /Track your package|null/);
});
test('unknown email type is refused', () => assert.throws(() => orderEmail('digital_logo', store)));
