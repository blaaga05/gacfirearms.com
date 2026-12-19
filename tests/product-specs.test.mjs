import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpecText } from '../merch-admin.mjs';

test('pasted distributor spec lines become tidy spec rows', () => {
  const rows = parseSpecText('MANUFACTURER: SIG SAUER\n\nMAGNIFICATION: 1X - 6X X 24mm\nILLUMINATED RETICLE\nWeight: 18.5 oz.');
  assert.deepEqual(rows, [
    { label: 'Manufacturer', value: 'SIG SAUER' },
    { label: 'Magnification', value: '1X - 6X X 24mm' },
    { label: 'Illuminated Reticle', value: '' },
    { label: 'Weight', value: '18.5 oz.' },
  ]);
});
test('values keep colons after the first one', () => {
  assert.deepEqual(parseSpecText('Ratio: 1:7'), [{ label: 'Ratio', value: '1:7' }]);
});
