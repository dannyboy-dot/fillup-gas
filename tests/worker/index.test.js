import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/src/index.js';
import { dayKey, takeSlot } from '../../worker/src/limit.js';
import { FIELD_MASK } from '../../worker/src/places.js';

const ORIGIN = 'https://dannyboy-dot.github.io';

function kvStub(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, String(v)); },
  };
}

function env(overrides = {}) {
  return {
    GOOGLE_API_KEY: 'secret-key-123',
    PASSCODE: 'pump-pals',
    ALLOWED_ORIGINS: `${ORIGIN},http://localhost:5179`,
    DAILY_CAP: '30',
    COUNTER: kvStub(),
    ...overrides,
  };
}

function req(path = '/stations?lat=38.63&lng=-90.2&radius=5', { method = 'GET', origin = ORIGIN, passcode = 'pump-pals' } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (passcode) headers['X-Fillup-Passcode'] = passcode;
  return new Request(`https://fillup.example.workers.dev${path}`, { method, headers });
}

let calls;
let googleResponse;
const realFetch = globalThis.fetch;
beforeEach(() => {
  calls = [];
  googleResponse = () => new Response(JSON.stringify({ places: [{ id: 'a', displayName: { text: 'Speedway' }, formattedAddress: 'x, MO 63101, USA', location: { latitude: 1, longitude: 2 } }] }), { status: 200 });
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return googleResponse(); };
});
afterEach(() => { globalThis.fetch = realFetch; });

test('dayKey uses New York midnight', () => {
  assert.equal(dayKey(new Date('2026-12-21T04:30:00Z')), '2026-12-20');
  assert.equal(dayKey(new Date('2026-12-21T05:30:00Z')), '2026-12-21');
});

test('takeSlot counts up to the cap then refuses', async () => {
  const kv = kvStub();
  const now = new Date('2026-12-20T15:00:00Z');
  assert.equal(await takeSlot(kv, now, 2), true);
  assert.equal(await takeSlot(kv, now, 2), true);
  assert.equal(await takeSlot(kv, now, 2), false);
  assert.equal(kv.store.get('count:2026-12-20'), '2');
});

test('rejects wrong passcode with 401', async () => {
  const res = await worker.fetch(req(undefined, { passcode: 'nope' }), env());
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'passcode' });
  assert.equal(calls.length, 0);
});

test('rejects unknown origin with 403', async () => {
  const res = await worker.fetch(req(undefined, { origin: 'https://evil.example' }), env());
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'origin' });
  assert.equal(calls.length, 0);
});

test('OPTIONS preflight from allowed origin returns 204', async () => {
  const res = await worker.fetch(req(undefined, { method: 'OPTIONS', passcode: null }), env());
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.match(res.headers.get('Access-Control-Allow-Headers'), /X-Fillup-Passcode/);
});

test('rejects radius other than 5 or 10 and non-numeric lat/lng with 400', async () => {
  for (const path of ['/stations?lat=38.63&lng=-90.2&radius=7', '/stations?lat=abc&lng=-90.2&radius=5', '/stations?lng=-90.2&radius=5', '/stations?lat=95&lng=-90.2&radius=5']) {
    const res = await worker.fetch(req(path), env());
    assert.equal(res.status, 400, path);
    assert.deepEqual(await res.json(), { error: 'bad_request' });
  }
  assert.equal(calls.length, 0);
});

test('unknown path returns 404', async () => {
  const res = await worker.fetch(req('/other'), env());
  assert.equal(res.status, 404);
});

test('happy path calls Google with key and field mask headers', async () => {
  const e = env();
  const res = await worker.fetch(req(), e);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://places.googleapis.com/v1/places:searchNearby');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['X-Goog-Api-Key'], 'secret-key-123');
  assert.equal(calls[0].init.headers['X-Goog-FieldMask'], FIELD_MASK);
  assert.equal(JSON.parse(calls[0].init.body).locationRestriction.circle.radius, 8046.72);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  const text = await res.text();
  assert.ok(!text.includes('secret-key-123'));
  assert.equal(JSON.parse(text).stations[0].name, 'Speedway');
});

test('31st request of the day returns 429 cap without calling Google', async () => {
  const key = `count:${dayKey(new Date())}`;
  const res = await worker.fetch(req(), env({ COUNTER: kvStub({ [key]: '30' }) }));
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: 'cap' });
  assert.equal(calls.length, 0);
});

test('Google 500 maps to 502 upstream', async () => {
  googleResponse = () => new Response('{}', { status: 500 });
  const res = await worker.fetch(req(), env());
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'upstream' });
});

test('Google 429 (per-minute quota) maps to 503 busy, not the daily cap', async () => {
  googleResponse = () => new Response('{}', { status: 429 });
  const res = await worker.fetch(req(), env());
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: 'busy' });
});
