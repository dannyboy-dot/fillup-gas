// Google Places (New) Nearby Search: request building and response trimming.
export const PLACES_URL = 'https://places.googleapis.com/v1/places:searchNearby';
export const FIELD_MASK = 'places.id,places.displayName,places.location,places.formattedAddress,places.fuelOptions';

const METERS_PER_MILE = 1609.344;

export function buildNearbyRequest(lat, lng, radiusMiles) {
  return {
    url: PLACES_URL,
    body: {
      includedTypes: ['gas_station'],
      maxResultCount: 20,
      rankPreference: 'DISTANCE',
      locationRestriction: {
        circle: { center: { latitude: lat, longitude: lng }, radius: Math.round(radiusMiles * METERS_PER_MILE * 100) / 100 },
      },
    },
  };
}

export function moneyToNumber(m) {
  const units = Number(m?.units ?? 0);
  const nanos = Number(m?.nanos ?? 0);
  return Math.round((units + nanos / 1e9) * 1000) / 1000;
}

export function trimPlaces(googleJson) {
  const places = Array.isArray(googleJson?.places) ? googleJson.places : [];
  return {
    stations: places.map((p) => {
      const prices = {};
      for (const fp of p.fuelOptions?.fuelPrices ?? []) {
        if (!fp?.type || !fp.price) continue;
        prices[fp.type] = { price: moneyToNumber(fp.price), updated: fp.updateTime ?? null };
      }
      return {
        id: p.id,
        name: p.displayName?.text ?? '',
        address: p.formattedAddress ?? '',
        lat: p.location?.latitude,
        lng: p.location?.longitude,
        prices,
      };
    }),
  };
}
