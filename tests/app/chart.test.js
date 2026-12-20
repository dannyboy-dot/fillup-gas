import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartSvg } from '../../app/lib/chart.js';

const history = Array.from({ length: 8 }, (_, i) => ({ week: `w${i}`, price: 3.4 - i * 0.01 }));
const forecast = [{ week: 'f1', price: 3.3, low: 3.25, high: 3.35 }, { week: 'f2', price: 3.28, low: 3.2, high: 3.36 }];
const points = (svg, cls) => new RegExp(`<polyline class="${cls}" points="([^"]+)"`).exec(svg)[1].trim().split(/\s+/);

test('chartSvg draws actual, dashed forecast and band', () => {
  const svg = chartSvg({ history, forecast });
  assert.ok(svg.startsWith('<svg'));
  assert.match(svg, /viewBox="0 0 320 96"/);
  assert.equal(points(svg, 'actual').length, 8);
  assert.equal(points(svg, 'forecast').length, 3);
  assert.match(svg, /stroke-dasharray/);
  assert.equal((svg.match(/<polygon/g) ?? []).length, 1);
});

test('chartSvg without forecast has no band', () => {
  const svg = chartSvg({ history, forecast: [] }, { width: 200, height: 50 });
  assert.match(svg, /viewBox="0 0 200 50"/);
  assert.equal((svg.match(/<polygon/g) ?? []).length, 0);
  assert.equal((svg.match(/class="forecast"/g) ?? []).length, 0);
});

test('chartSvg with flat prices does not divide by zero', () => {
  const flat = history.map((h) => ({ ...h, price: 3 }));
  assert.ok(!chartSvg({ history: flat, forecast: [] }).includes('NaN'));
});
