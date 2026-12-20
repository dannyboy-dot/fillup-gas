// Small inline SVG: 8 weeks of actual prices, the 2-week forecast (dashed) and its 80% band.
export function chartSvg({ history = [], forecast = [] }, { width = 320, height = 96 } = {}) {
  const pad = 6;
  const n = history.length + forecast.length;
  const values = [...history.map((h) => h.price), ...forecast.flatMap((f) => [f.low ?? f.price, f.high ?? f.price, f.price])];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const x = (i) => (n <= 1 ? width / 2 : pad + (i * (width - 2 * pad)) / (n - 1));
  const y = (v) => (hi === lo ? height / 2 : pad + ((hi - v) * (height - 2 * pad)) / span);
  const pt = (i, v) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`;

  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Price trend">`];
  const last = history.length - 1;
  if (forecast.length && last >= 0) {
    const top = [pt(last, history[last].price), ...forecast.map((f, i) => pt(last + 1 + i, f.high))];
    const bottom = forecast.map((f, i) => pt(last + 1 + i, f.low)).reverse();
    parts.push(`<polygon class="band" points="${[...top, ...bottom].join(' ')}"/>`);
    const fpts = [pt(last, history[last].price), ...forecast.map((f, i) => pt(last + 1 + i, f.price))];
    parts.push(`<polyline class="forecast" points="${fpts.join(' ')}" fill="none" stroke-dasharray="4 3"/>`);
  }
  if (history.length) parts.push(`<polyline class="actual" points="${history.map((h, i) => pt(i, h.price)).join(' ')}" fill="none"/>`);
  parts.push('</svg>');
  return parts.join('');
}
