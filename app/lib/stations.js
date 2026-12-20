// Station list helpers: ranking by price, distance, price age and directions links.
export const GRADES = { regular: 'REGULAR_UNLEADED', midgrade: 'MIDGRADE', premium: 'PREMIUM', diesel: 'DIESEL' };

const EARTH_MILES = 3958.8;
const rad = (d) => (d * Math.PI) / 180;

export function milesBetween(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_MILES * Math.asin(Math.sqrt(h));
}

export function ageLabel(iso, now) {
  if (!iso) return null;
  const mins = Math.max(0, Math.floor((now - new Date(iso)) / 60000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function rankStations(stations, gradeKey, origin, now) {
  const type = GRADES[gradeKey];
  const rows = stations.map((s) => {
    const p = s.prices?.[type];
    return {
      id: s.id, name: s.name, address: s.address, lat: s.lat, lng: s.lng,
      price: p ? p.price : null,
      miles: milesBetween(origin, { lat: s.lat, lng: s.lng }),
      age: p ? ageLabel(p.updated, now) : null,
    };
  });
  return rows.sort((a, b) => {
    if ((a.price == null) !== (b.price == null)) return a.price == null ? 1 : -1;
    if (a.price != null && a.price !== b.price) return a.price - b.price;
    return a.miles - b.miles;
  });
}

export function directionsUrl(lat, lng, userAgent = '') {
  if (/iPhone|iPad|iPod|Macintosh/.test(userAgent)) return `https://maps.apple.com/?daddr=${lat},${lng}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

// Like a pump sign: $3.199 reads as $3.19, never rounded up.
export function formatPrice(p) {
  if (p == null) return '—';
  return `$${(Math.floor(Math.round(p * 1000) / 10) / 100).toFixed(2)}`;
}
