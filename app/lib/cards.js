// What the two cards say: the fill/wait card and the national market odds card.
const TZ = 'America/New_York';
const DAY = 86400000;
const STALE_DAYS = 3;
const TITLES = { fill: 'Fill up now', wait: 'Wait', steady: 'No big change expected' };
const ODDS_TITLE = 'What traders expect (national)';

const clean = (s) => s.replace(/ /g, ' ');
const monthDay = (d) => clean(d.toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }));
const clock = (d) => clean(d.toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }));

// Sentence without its closing period; the caller decides how it ends.
function headlineBody(a) {
  const n = Math.abs(Math.round(a.change_cents));
  switch (a.decision) {
    case 'wait': return `Expect about ${n}¢ lower over the next 2 weeks in ${a.name}`;
    case 'fill': return `Expect about ${n}¢ higher over the next 2 weeks in ${a.name}`;
    case 'steady': return `Prices should stay within about 5¢ over the next 2 weeks in ${a.name}`;
    default: return `Not enough of a track record in ${a.name} for advice yet`;
  }
}

const sentence = (body) => (body.endsWith('.') ? body : `${body}.`);

export function fillCardModel(forecast, areaCode, gradeKey, now) {
  const a = forecast?.areas?.[areaCode] ?? forecast?.areas?.NUS;
  if (!a) return null;
  const generated = new Date(forecast.generated_at);
  const lowConfidence = Boolean(a.decision && a.low_confidence);
  const body = headlineBody(a);
  const headline = lowConfidence ? `${body} (low confidence)` : sentence(body);
  return {
    title: TITLES[a.decision] ?? 'Trend only',
    headline,
    reason: a.reason,
    accuracy: a.decision && a.accuracy?.of ? `Right ${a.accuracy.right} of the last ${a.accuracy.of} weeks` : null,
    note: gradeKey === 'diesel' ? 'Forecast covers regular gas' : 'Regular gas trend',
    asOf: `Forecast from ${monthDay(generated)}`,
    stale: now - generated > STALE_DAYS * DAY ? `Forecast is from ${monthDay(generated)} and may be out of date` : null,
    lowConfidence,
    chart: { history: a.history ?? [], forecast: a.forecast ?? [] },
  };
}

function money(p) {
  return `$${Math.round(p * 1000) % 10 ? p.toFixed(3) : p.toFixed(2)}`;
}

function percent(c) {
  const v = Math.round(c * 100);
  if (c < 0.01) return '<1%';
  if (c > 0.99) return '>99%';
  return `${v}%`;
}

const lines = (g) => ({ label: g.label, lines: g.strikes.map((s) => `Above ${money(s.price)} · ${percent(s.chance)}`) });

export function oddsCardModel(marketOdds, now) {
  if (!marketOdds?.groups?.length) return { unavailable: true, title: ODDS_TITLE, text: 'Odds unavailable today', year: (marketOdds?.year ?? []).map(lines) };
  const u = new Date(marketOdds.updated_at);
  return {
    unavailable: false,
    title: ODDS_TITLE,
    updated: `Updated ${monthDay(u)}, ${clock(u)}`,
    groups: marketOdds.groups.map(lines),
    year: (marketOdds.year ?? []).map(lines),
  };
}
