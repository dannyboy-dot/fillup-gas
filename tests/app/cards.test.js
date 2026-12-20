import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillCardModel, oddsCardModel } from '../../app/lib/cards.js';

const NOW = new Date('2026-12-20T18:00:00Z');
const hist = Array.from({ length: 8 }, (_, i) => ({ week: `2026-10-${26 + i}`, price: 3.4 }));
function area(over = {}) {
  return {
    name: 'the Midwest', history: hist,
    forecast: [{ week: '2026-12-21', price: 3.36, low: 3.3, high: 3.42 }, { week: '2026-12-28', price: 3.32, low: 3.25, high: 3.4 }],
    change_cents: -8, decision: 'wait', low_confidence: false, reason: 'Wholesale gas fell 15¢ last week',
    accuracy: { right: 7, of: 10, beats_no_change: true, mae_model: 4.2, mae_naive: 5 }, ...over,
  };
}
function fc(areas, generated_at = '2026-12-20T15:05:00Z') {
  return { generated_at, areas, outlook: null, market_odds: null };
}

test('wait card copy', () => {
  const m = fillCardModel(fc({ R20: area(), NUS: area({ name: 'the U.S.' }) }), 'R20', 'regular', NOW);
  assert.equal(m.title, 'Wait');
  assert.equal(m.headline, 'Expect about 8¢ lower over the next 2 weeks in the Midwest.');
  assert.equal(m.reason, 'Wholesale gas fell 15¢ last week');
  assert.equal(m.accuracy, 'Right 7 of the last 10 weeks');
  assert.equal(m.note, 'Regular gas trend');
  assert.equal(m.asOf, 'Forecast from Dec 20');
  assert.equal(m.stale, null);
  assert.equal(m.lowConfidence, false);
  assert.equal(m.chart.history.length, 8);
  assert.equal(m.chart.forecast.length, 2);
});

test('fill, steady and trend-only copy', () => {
  assert.deepEqual(
    (({ title, headline }) => ({ title, headline }))(fillCardModel(fc({ R20: area({ decision: 'fill', change_cents: 6 }) }), 'R20', 'regular', NOW)),
    { title: 'Fill up now', headline: 'Expect about 6¢ higher over the next 2 weeks in the Midwest.' });
  const steady = fillCardModel(fc({ R20: area({ decision: 'steady', change_cents: 2 }) }), 'R20', 'premium', NOW);
  assert.equal(steady.title, 'No big change expected');
  assert.equal(steady.headline, 'Prices should stay within about 5¢ over the next 2 weeks in the Midwest.');
  assert.equal(steady.note, 'Regular gas trend');
  const trend = fillCardModel(fc({ R20: area({ decision: null }) }), 'R20', 'midgrade', NOW);
  assert.equal(trend.title, 'Trend only');
  assert.equal(trend.headline, 'Not enough of a track record in the Midwest for advice yet.');
});

test('diesel note, stale warning and low confidence', () => {
  const m = fillCardModel(fc({ R20: area({ low_confidence: true }) }, '2026-12-16T15:05:00Z'), 'R20', 'diesel', NOW);
  assert.equal(m.note, 'Forecast covers regular gas');
  assert.equal(m.stale, 'Forecast is from Dec 16 and may be out of date');
  assert.equal(m.lowConfidence, true);
  assert.equal(m.headline, 'Expect about 8¢ lower over the next 2 weeks in the Midwest (low confidence)');
});

test('fillCardModel falls back to NUS', () => {
  const m = fillCardModel(fc({ NUS: area({ name: 'the U.S.' }) }), 'R20', 'regular', NOW);
  assert.equal(m.headline, 'Expect about 8¢ lower over the next 2 weeks in the U.S.');
  assert.equal(fillCardModel(fc({}), 'R20', 'regular', NOW), null);
  assert.equal(fillCardModel(null, 'R20', 'regular', NOW), null);
});

test('accuracy line is empty when there is no backtest', () => {
  const m = fillCardModel(fc({ R20: area({ decision: null, accuracy: { right: 0, of: 0, beats_no_change: false, mae_model: null, mae_naive: null } }) }), 'R20', 'regular', NOW);
  assert.equal(m.accuracy, null);
});

test('oddsCardModel unavailable when no groups', () => {
  for (const odds of [null, { updated_at: '2026-12-20T15:04:00Z', groups: [], year: [] }]) {
    const m = oddsCardModel(odds, NOW);
    assert.equal(m.unavailable, true);
    assert.equal(m.title, 'What traders expect (national)');
    assert.equal(m.text, 'Odds unavailable today');
  }
});

test('oddsCardModel formats lines and update time', () => {
  const m = oddsCardModel({
    updated_at: '2026-12-20T15:04:00Z',
    groups: [{ kind: 'weekly', label: 'Mon Dec 21', strikes: [{ price: 3.4, chance: 0.62 }, { price: 3.305, chance: 0.004 }, { price: 3.2, chance: 0.995 }] }],
    year: [{ kind: 'max', label: 'Highest in 2026', strikes: [{ price: 4.6, chance: 0.02 }] }],
  }, NOW);
  assert.equal(m.unavailable, false);
  assert.equal(m.title, 'What traders expect (national)');
  assert.equal(m.updated, 'Updated Dec 20, 10:04 AM');
  assert.deepEqual(m.groups, [{ label: 'Mon Dec 21', lines: ['Above $3.40 · 62%', 'Above $3.305 · <1%', 'Above $3.20 · >99%'] }]);
  assert.deepEqual(m.year, [{ label: 'Highest in 2026', lines: ['Above $4.60 · 2%'] }]);
});

test('low confidence keeps the U.S. abbreviation intact', () => {
  const m = fillCardModel(fc({ NUS: area({ name: 'the U.S.', low_confidence: true }) }), 'NUS', 'regular', NOW);
  assert.equal(m.headline, 'Expect about 8¢ lower over the next 2 weeks in the U.S. (low confidence)');
});

test('no accuracy line when the card gives no advice', () => {
  const m = fillCardModel(fc({ R20: area({ decision: null, accuracy: { right: 3, of: 10, beats_no_change: false, mae_model: 6, mae_naive: 5 } }) }), 'R20', 'regular', NOW);
  assert.equal(m.title, 'Trend only');
  assert.equal(m.accuracy, null);
});
