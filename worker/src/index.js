// Fill Up station proxy: holds the Google key, checks the friends' passcode and the daily cap.
import { buildNearbyRequest, trimPlaces, FIELD_MASK } from './places.js';
import { takeSlot } from './limit.js';

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

function json(status, body, origin) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return new Response(JSON.stringify(body), { status, headers });
}

function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function parseParams(url) {
  const lat = Number(url.searchParams.get('lat'));
  const lng = Number(url.searchParams.get('lng'));
  const radius = Number(url.searchParams.get('radius'));
  const rawLat = url.searchParams.get('lat');
  const rawLng = url.searchParams.get('lng');
  if (!rawLat || !rawLng || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (radius !== 5 && radius !== 10) return null;
  return { lat, lng, radius };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (!origin || !allowedOrigins(env).includes(origin)) return json(403, { error: 'origin' });

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'X-Fillup-Passcode',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        },
      });
    }

    const url = new URL(request.url);
    if (request.method !== 'GET' || url.pathname !== '/stations') return json(404, { error: 'not_found' }, origin);

    if (!sameSecret(request.headers.get('X-Fillup-Passcode'), env.PASSCODE)) return json(401, { error: 'passcode' }, origin);

    const params = parseParams(url);
    if (!params) return json(400, { error: 'bad_request' }, origin);

    const cap = Number(env.DAILY_CAP ?? 30);
    if (!(await takeSlot(env.COUNTER, new Date(), cap))) return json(429, { error: 'cap' }, origin);

    const { url: placesUrl, body } = buildNearbyRequest(params.lat, params.lng, params.radius);
    let res;
    try {
      res = await fetch(placesUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_API_KEY, 'X-Goog-FieldMask': FIELD_MASK },
        body: JSON.stringify(body),
      });
    } catch {
      return json(502, { error: 'upstream' }, origin);
    }
    if (res.status === 429) return json(503, { error: 'busy' }, origin);
    if (!res.ok) return json(502, { error: 'upstream' }, origin);
    return json(200, trimPlaces(await res.json()), origin);
  },
};
