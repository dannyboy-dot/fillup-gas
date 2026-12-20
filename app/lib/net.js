// Network: the station server (Worker), the 10-minute refresh rule, and place search.
const REFRESH_MS = 10 * 60 * 1000;

export function shouldRefetch(lastMs, nowMs) {
  return lastMs == null || nowMs - lastMs >= REFRESH_MS;
}

export async function fetchStations({ base, lat, lng, radius, passcode }) {
  const url = `${base}/stations?lat=${lat}&lng=${lng}&radius=${radius}`;
  let res;
  try {
    res = await fetch(url, { headers: { 'X-Fillup-Passcode': passcode } });
  } catch {
    return { ok: false, reason: 'offline' };
  }
  if (res.status === 401) return { ok: false, reason: 'passcode' };
  if (res.status === 429) return { ok: false, reason: 'cap' };
  if (res.status === 503) return { ok: false, reason: 'busy' };
  if (!res.ok) return { ok: false, reason: 'error' };
  const body = await res.json();
  return { ok: true, stations: body.stations ?? [] };
}

export async function geocode(query) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=us&limit=1&q=${encodeURIComponent(query)}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const [hit] = await res.json();
    return hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null;
  } catch {
    return null;
  }
}

// Per-device copy of the last station list, so reopening the app within 10 minutes doesn't call the server.
const CACHE_KEY = 'fillup.stationsCache';

export function readCachedStations(storage, key, nowMs) {
  try {
    const c = JSON.parse(storage.getItem(CACHE_KEY) ?? 'null');
    if (!c || c.key !== key || shouldRefetch(c.fetchedAt, nowMs)) return null;
    return { stations: c.stations, fetchedAt: c.fetchedAt };
  } catch {
    return null;
  }
}

export function saveCachedStations(storage, key, stations, nowMs) {
  try {
    storage.setItem(CACHE_KEY, JSON.stringify({ key, stations, fetchedAt: nowMs }));
  } catch {
    // storage full or blocked: the cache is only a saving
  }
}
