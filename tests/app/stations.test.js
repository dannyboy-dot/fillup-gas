import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRADES, rankStations, ageLabel, milesBetween, directionsUrl } from '../../app/lib/stations.js';

const NOW = new Date('2026-12-20T15:00:00Z');
const ORIGIN = { lat: 38.63, lng: -90.2 };
const st = (id, lat, price, updated = '2026-12-20T13:00:00Z', grade = 'REGULAR_UNLEADED') => ({
  id, name: id, address: `${id} St, St. Louis, MO 63101, USA`, lat, lng: -90.2,
  prices: price == null ? {} : { [grade]: { price, updated } },
});

test('GRADES maps to Google fuel types', () => {
  assert.deepEqual(GRADES, { regular: 'REGULAR_UNLEADED', midgrade: 'MIDGRADE', premium: 'PREMIUM', diesel: 'DIESEL' });
});

test('rankStations sorts by price then distance', () => {
  const rows = rankStations([st('far-cheap', 38.70, 3.10), st('near', 38.631, 3.25), st('tie-far', 38.66, 3.10)], 'regular', ORIGIN, NOW);
  assert.deepEqual(rows.map((r) => r.id), ['tie-far', 'far-cheap', 'near']);
  assert.equal(rows[0].price, 3.10);
  assert.equal(rows[2].age, '2h');
  assert.ok(Math.abs(rows[2].miles - 0.07) < 0.01);
});

test('rankStations puts unpriced stations last', () => {
  const noFuel = { id: 'nofuel', name: 'x', address: '', lat: 38.632, lng: -90.2 };
  const rows = rankStations([noFuel, st('diesel-only', 38.631, 3.9, undefined, 'DIESEL'), st('priced', 38.7, 3.5)], 'regular', ORIGIN, NOW);
  assert.deepEqual(rows.map((r) => r.id), ['priced', 'diesel-only', 'nofuel']);
  assert.equal(rows[1].price, null);
  assert.equal(rows[1].age, null);
  assert.equal(rows[2].price, null);
});

test('ageLabel', () => {
  assert.equal(ageLabel(new Date(NOW - 44 * 60000).toISOString(), NOW), '44m');
  assert.equal(ageLabel(new Date(NOW - 2.5 * 3600000).toISOString(), NOW), '2h');
  assert.equal(ageLabel(new Date(NOW - 30 * 3600000).toISOString(), NOW), '1d');
  assert.equal(ageLabel(null, NOW), null);
});

test('milesBetween one degree of longitude at the equator', () => {
  assert.ok(Math.abs(milesBetween({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) - 69.09) < 0.05);
});

test('directionsUrl picks Apple Maps on iPhone', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';
  assert.equal(directionsUrl(38.6, -90.2, iphone), 'https://maps.apple.com/?daddr=38.6,-90.2');
  assert.equal(directionsUrl(38.6, -90.2, 'Mozilla/5.0 (Linux; Android 14)'), 'https://www.google.com/maps/dir/?api=1&destination=38.6,-90.2');
});

import { formatPrice } from '../../app/lib/stations.js';

test('formatPrice truncates to cents like a pump sign', () => {
  assert.equal(formatPrice(3.199), '$3.19');
  assert.equal(formatPrice(3.1), '$3.10');
  assert.equal(formatPrice(3.19), '$3.19');
  assert.equal(formatPrice(null), '—');
});
