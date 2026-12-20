import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNearbyRequest, moneyToNumber, trimPlaces, FIELD_MASK, PLACES_URL } from '../../worker/src/places.js';

test('buildNearbyRequest uses distance ranking and exact field mask', () => {
  const { url, body } = buildNearbyRequest(38.63, -90.2, 5);
  assert.equal(url, PLACES_URL);
  assert.equal(PLACES_URL, 'https://places.googleapis.com/v1/places:searchNearby');
  assert.deepEqual(body.includedTypes, ['gas_station']);
  assert.equal(body.maxResultCount, 20);
  assert.equal(body.rankPreference, 'DISTANCE');
  assert.deepEqual(body.locationRestriction.circle.center, { latitude: 38.63, longitude: -90.2 });
  assert.equal(body.locationRestriction.circle.radius, 8046.72);
  assert.equal(FIELD_MASK, 'places.id,places.displayName,places.location,places.formattedAddress,places.fuelOptions');
  assert.equal(buildNearbyRequest(38.63, -90.2, 10).body.locationRestriction.circle.radius, 16093.44);
});

test('moneyToNumber handles string units and missing units', () => {
  assert.equal(moneyToNumber({ units: '3', nanos: 190000000 }), 3.19);
  assert.equal(moneyToNumber({ nanos: 990000000 }), 0.99);
  assert.equal(moneyToNumber({ units: 4 }), 4);
});

test('trimPlaces maps fuel prices and tolerates missing fuelOptions', () => {
  const google = {
    places: [
      {
        id: 'a', displayName: { text: 'Speedway', languageCode: 'en' },
        formattedAddress: '1 Main St, St. Louis, MO 63101, USA',
        location: { latitude: 38.6, longitude: -90.2 },
        fuelOptions: { fuelPrices: [{ type: 'REGULAR_UNLEADED', price: { currencyCode: 'USD', units: '3', nanos: 190000000 }, updateTime: '2026-12-20T13:00:00Z' }] },
      },
      { id: 'b', displayName: { text: 'Shell' }, formattedAddress: '2 Elm St, St. Louis, MO 63102, USA', location: { latitude: 38.61, longitude: -90.21 } },
    ],
  };
  const { stations } = trimPlaces(google);
  assert.equal(stations.length, 2);
  assert.deepEqual(stations[0], {
    id: 'a', name: 'Speedway', address: '1 Main St, St. Louis, MO 63101, USA', lat: 38.6, lng: -90.2,
    prices: { REGULAR_UNLEADED: { price: 3.19, updated: '2026-12-20T13:00:00Z' } },
  });
  assert.equal(stations[1].name, 'Shell');
  assert.deepEqual(stations[1].prices, {});
});

test('trimPlaces handles empty Google response', () => {
  assert.deepEqual(trimPlaces({}), { stations: [] });
});
