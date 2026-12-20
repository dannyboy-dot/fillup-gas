import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { shouldRefetch, fetchStations, geocode } from '../../app/lib/net.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test('shouldRefetch uses a 10-minute rule', () => {
  const now = 1_000_000_000;
  assert.equal(shouldRefetch(now - (9 * 60 + 59) * 1000, now), false);
  assert.equal(shouldRefetch(now - 10 * 60 * 1000, now), true);
  assert.equal(shouldRefetch(null, now), true);
});

test('fetchStations sends passcode and returns stations', async () => {
  let seen;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ stations: [{ id: 'a' }] }), { status: 200 }); };
  const r = await fetchStations({ base: 'https://w.example', lat: 38.6, lng: -90.2, radius: 5, passcode: 'pump' });
  assert.deepEqual(r, { ok: true, stations: [{ id: 'a' }] });
  assert.equal(seen.url, 'https://w.example/stations?lat=38.6&lng=-90.2&radius=5');
  assert.equal(seen.init.headers['X-Fillup-Passcode'], 'pump');
});

test('fetchStations maps HTTP status to reason', async () => {
  for (const [status, reason] of [[401, 'passcode'], [429, 'cap'], [500, 'error'], [502, 'error']]) {
    globalThis.fetch = async () => new Response('{}', { status });
    assert.deepEqual(await fetchStations({ base: 'https://w', lat: 1, lng: 2, radius: 5, passcode: 'p' }), { ok: false, reason });
  }
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  assert.deepEqual(await fetchStations({ base: 'https://w', lat: 1, lng: 2, radius: 5, passcode: 'p' }), { ok: false, reason: 'offline' });
});

test('geocode returns the first Nominatim hit or null', async () => {
  let url;
  globalThis.fetch = async (u) => { url = u; return new Response(JSON.stringify([{ lat: '38.62', lon: '-90.19' }]), { status: 200 }); };
  assert.deepEqual(await geocode('63101'), { lat: 38.62, lng: -90.19 });
  assert.equal(url, 'https://nominatim.openstreetmap.org/search?format=json&countrycodes=us&limit=1&q=63101');
  globalThis.fetch = async () => new Response('[]', { status: 200 });
  assert.equal(await geocode('nowhere'), null);
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  assert.equal(await geocode('x'), null);
});

import { readCachedStations, saveCachedStations } from '../../app/lib/net.js';

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('cached stations survive a reopen for 10 minutes for the same place and radius', () => {
  const s = memStorage();
  const t0 = 1_000_000_000;
  saveCachedStations(s, '38.630,-90.200,5', [{ id: 'a' }], t0);
  assert.deepEqual(readCachedStations(s, '38.630,-90.200,5', t0 + 9 * 60 * 1000), { stations: [{ id: 'a' }], fetchedAt: t0 });
  assert.equal(readCachedStations(s, '38.630,-90.200,5', t0 + 10 * 60 * 1000), null);
  assert.equal(readCachedStations(s, '38.630,-90.200,10', t0 + 1000), null);
  assert.equal(readCachedStations(memStorage(), 'x', t0), null);
});

test('a corrupt cache entry is ignored', () => {
  const s = memStorage();
  s.setItem('fillup.stationsCache', '{not json');
  assert.equal(readCachedStations(s, 'k', 0), null);
});

test('fetchStations maps 503 to busy', async () => {
  globalThis.fetch = async () => new Response('{}', { status: 503 });
  assert.deepEqual(await fetchStations({ base: 'https://w', lat: 1, lng: 2, radius: 5, passcode: 'p' }), { ok: false, reason: 'busy' });
});
