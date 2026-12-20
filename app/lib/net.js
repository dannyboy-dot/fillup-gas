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
