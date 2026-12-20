import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stateFromAddress, areaFor } from '../../app/lib/place.js';

const areas = JSON.parse(readFileSync(new URL('../../app/data/areas.json', import.meta.url)));

test('stateFromAddress', () => {
  assert.equal(stateFromAddress('1 Main St, St. Louis, MO 63101, USA'), 'MO');
  assert.equal(stateFromAddress('9 Elm, Austin, TX 78701-1234, USA'), 'TX');
  assert.equal(stateFromAddress('Somewhere, USA'), null);
  assert.equal(stateFromAddress(undefined), null);
});

test('areaFor maps states and falls back to NUS', () => {
  assert.equal(areaFor('MO', areas, { R20: {}, NUS: {} }), 'R20');
  assert.equal(areaFor('MO', areas, { NUS: {} }), 'NUS');
  assert.equal(areaFor(null, areas, { R20: {}, NUS: {} }), 'NUS');
  assert.equal(areaFor('CA', areas, { SCA: {}, NUS: {} }), 'SCA');
});
