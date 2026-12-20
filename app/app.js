// Fill Up: wiring for the page. Logic lives in lib/ and is unit tested there.
import { rankStations, directionsUrl, formatPrice } from './lib/stations.js?v=1';
import { stateFromAddress, areaFor } from './lib/place.js?v=1';
import { shouldRefetch, fetchStations, geocode, readCachedStations, saveCachedStations } from './lib/net.js?v=1';
import { fillCardModel, oddsCardModel } from './lib/cards.js?v=1';
import { chartSvg } from './lib/chart.js?v=1';

// Set at deploy (Task 12): the Cloudflare Worker's URL, no trailing slash.
const WORKER_URL = 'https://fillup-stations.REPLACE.workers.dev';
const DEMO = new URLSearchParams(location.search).has('demo');
const DEMO_ORIGIN = { lat: 38.627, lng: -90.199 };

const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d = null) => localStorage.getItem(`fillup.${k}`) ?? d,
  set: (k, v) => localStorage.setItem(`fillup.${k}`, v),
  del: (k) => localStorage.removeItem(`fillup.${k}`),
};

const state = {
  grade: store.get('grade', 'regular'),
  radius: Number(store.get('radius', '5')),
  areas: null,
  forecast: null,
  origin: null,
  stations: [],
  lastFetch: null,
  lastKey: null,
};

/* ---------- forecast cards ---------- */

function renderVerdict() {
  const el = $('verdict');
  const code = areaFor(store.get('state'), state.areas, state.forecast?.areas);
  const m = fillCardModel(state.forecast, code, state.grade, new Date());
  if (!m) {
    el.dataset.decision = 'trend';
    $('verdict-word').textContent = 'No forecast';
    $('verdict-headline').textContent = "The forecast hasn't loaded. Connect to the internet and refresh.";
    for (const id of ['verdict-reason', 'verdict-accuracy', 'verdict-note', 'verdict-asof']) $(id).textContent = '';
    $('chart').innerHTML = '';
    $('verdict-stale').hidden = true;
    return;
  }
  const decision = state.forecast.areas[code]?.decision ?? null;
  el.dataset.decision = decision ?? 'trend';
  $('verdict-word').textContent = m.title;
  $('verdict-headline').textContent = m.headline;
  $('verdict-reason').textContent = m.reason ?? '';
  $('verdict-accuracy').textContent = m.accuracy ?? '';
  $('verdict-note').textContent = m.note;
  $('verdict-asof').textContent = m.asOf;
  $('chart').innerHTML = chartSvg(m.chart);
  $('verdict-stale').hidden = !m.stale;
  $('verdict-stale').textContent = m.stale ?? '';
}

function oddsGroupsHtml(groups) {
  return groups.map((g) => `
    <div class="odds-group">
      <h3>${esc(g.label)}</h3>
      <ul>${g.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    </div>`).join('');
}

function renderOdds() {
  const m = oddsCardModel(state.forecast?.market_odds ?? null, new Date());
  $('odds-title').textContent = m.title;
  $('odds-body').innerHTML = m.unavailable ? `<p class="odds-empty">${esc(m.text)}</p>` : oddsGroupsHtml(m.groups);
  $('odds-updated').textContent = m.unavailable ? '' : `${m.updated}. This is the national AAA average, not your area.`;
  $('year-odds').hidden = !m.year.length;
  $('year-body').innerHTML = oddsGroupsHtml(m.year);
}

function renderOutlook() {
  const o = state.forecast?.outlook;
  const list = $('months');
  if (!o?.months?.length) {
    list.innerHTML = '';
    $('outlook-label').textContent = '';
    $('outlook-status').textContent = "EIA's outlook isn't available right now.";
    return;
  }
  $('outlook-status').textContent = '';
  $('outlook-label').textContent = o.label;
  const fmt = (ym) => new Date(`${ym}-15T12:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const today = o.today != null ? `<li class="today"><span>Today</span><span class="m-price">$${o.today.toFixed(2)}</span></li>` : '';
  list.innerHTML = today + o.months.map((m) => `<li><span>${fmt(m.month)}</span><span class="m-price">$${m.price.toFixed(2)}</span></li>`).join('');
}

/* ---------- stations ---------- */

function setStatus(text, alert = false) {
  const s = $('stations-status');
  s.textContent = text;
  s.classList.toggle('alert', alert);
}

function renderStations() {
  if (!state.origin) return;
  const rows = rankStations(state.stations, state.grade, state.origin, new Date());
  $('station-list').innerHTML = rows.map((r) => `
    <li><a class="station" href="${directionsUrl(r.lat, r.lng, navigator.userAgent)}" target="_blank" rel="noopener">
      <span class="price${r.price == null ? ' none' : ''}">${formatPrice(r.price)}</span>
      <span class="station-name">${esc(r.name)}</span>
      <span class="station-meta">${r.miles.toFixed(1)} mi${r.age ? `<br>${r.age} ago` : ''}</span>
      <span class="station-addr">${esc(r.address)}</span>
    </a></li>`).join('');
  if (state.stations.length && !rows.some((r) => r.price != null)) setStatus('None of these stations list a price for this grade.');
}

function learnState() {
  for (const s of state.stations) {
    const st = stateFromAddress(s.address);
    if (st) {
      if (st !== store.get('state')) {
        store.set('state', st);
        renderVerdict();
      }
      return;
    }
  }
}

async function loadStations({ force = false } = {}) {
  if (!state.origin) return;
  const key = `${state.origin.lat.toFixed(3)},${state.origin.lng.toFixed(3)},${state.radius}`;
  if (!force && key === state.lastKey && !shouldRefetch(state.lastFetch, Date.now())) return;

  if (DEMO) {
    const res = await fetch('data/demo-stations.json');
    state.stations = (await res.json()).stations;
    state.lastFetch = Date.now();
    state.lastKey = key;
    setStatus('');
    learnState();
    renderStations();
    return;
  }

  const cached = readCachedStations(localStorage, key, Date.now());
  if (cached) {
    state.stations = cached.stations;
    state.lastFetch = cached.fetchedAt;
    state.lastKey = key;
    setStatus('');
    learnState();
    renderStations();
    return;
  }

  const passcode = store.get('passcode');
  if (!passcode) return askPasscode();
  setStatus('Loading station prices…');
  const r = await fetchStations({ base: WORKER_URL, lat: state.origin.lat, lng: state.origin.lng, radius: state.radius, passcode });
  if (r.ok) {
    state.stations = r.stations;
    state.lastFetch = Date.now();
    state.lastKey = key;
    saveCachedStations(localStorage, key, r.stations, state.lastFetch);
    setStatus(r.stations.length ? '' : 'No gas stations found nearby. Try 10 mi.');
    learnState();
    renderStations();
    return;
  }
  if (r.reason === 'passcode') {
    store.del('passcode');
    setStatus('');
    return askPasscode(true);
  }
  if (r.reason === 'cap') return setStatus('Station prices are paused until tomorrow', true);
  if (r.reason === 'busy') return setStatus('Too many searches right now. Try again in a minute.', true);
  if (r.reason === 'offline') return setStatus('Station prices need a connection', true);
  setStatus("Couldn't load station prices. Try again in a minute.", true);
}

function askPasscode(wrong = false) {
  const d = $('passcode');
  $('passcode-error').hidden = !wrong;
  $('passcode-input').value = '';
  if (!d.open) d.showModal();
}

function locate() {
  if (DEMO) {
    state.origin = DEMO_ORIGIN;
    return loadStations({ force: true });
  }
  if (!('geolocation' in navigator)) return showSearch('Location isn\'t available. Search near a ZIP code or city instead.');
  setStatus('Finding your location…');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.origin = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      loadStations({ force: true });
    },
    () => showSearch('Location is off for Fill Up. Search near a ZIP code or city instead.'),
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
  );
}

function showSearch(message) {
  $('search').hidden = false;
  if (message) setStatus(message);
  $('search-q').focus();
}

/* ---------- small helpers ---------- */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function loadJson(path) {
  try {
    const res = await fetch(path, { cache: 'no-cache' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function setupPullToRefresh() {
  let startY = null;
  const pull = $('pull');
  addEventListener('touchstart', (e) => { startY = scrollY === 0 ? e.touches[0].clientY : null; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (startY == null) return;
    pull.classList.toggle('on', e.touches[0].clientY - startY >= 60);
  }, { passive: true });
  addEventListener('touchend', () => {
    if (pull.classList.contains('on')) {
      pull.classList.remove('on');
      refreshAll();
    }
    startY = null;
  });
}

async function refreshAll() {
  const f = await loadJson('data/forecast.json');
  if (f) state.forecast = f;
  renderVerdict();
  renderOdds();
  renderOutlook();
  if (state.origin) loadStations();
  else locate();
}

/* ---------- events ---------- */

function bind() {
  $('grade').value = state.grade;
  $('grade').addEventListener('change', (e) => {
    state.grade = e.target.value;
    store.set('grade', state.grade);
    renderVerdict();
    renderStations();
  });

  for (const b of document.querySelectorAll('.radius button')) {
    b.setAttribute('aria-pressed', String(Number(b.dataset.radius) === state.radius));
    b.addEventListener('click', () => {
      state.radius = Number(b.dataset.radius);
      store.set('radius', String(state.radius));
      for (const o of document.querySelectorAll('.radius button')) o.setAttribute('aria-pressed', String(o === b));
      loadStations();
    });
  }

  $('refresh').addEventListener('click', () => (state.origin ? loadStations() : locate()));
  $('search-toggle').addEventListener('click', () => showSearch());
  $('search').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('search-q').value.trim();
    if (!q) return;
    setStatus('Searching…');
    const hit = await geocode(q);
    if (!hit) return setStatus(`Couldn't find "${q}". Try a ZIP code.`, true);
    state.origin = hit;
    loadStations({ force: true });
  });

  $('passcode-form').addEventListener('submit', () => {
    const v = $('passcode-input').value.trim();
    if (!v) return;
    store.set('passcode', v);
    loadStations({ force: true });
  });

  for (const b of document.querySelectorAll('.tabs button')) {
    b.addEventListener('click', () => {
      for (const o of document.querySelectorAll('.tabs button')) {
        if (o === b) o.setAttribute('aria-current', 'page');
        else o.removeAttribute('aria-current');
      }
      $('tab-nearby').hidden = b.dataset.tab !== 'nearby';
      $('tab-outlook').hidden = b.dataset.tab !== 'outlook';
      scrollTo(0, 0);
    });
  }
}

async function main() {
  $('demo-banner').hidden = !DEMO;
  bind();
  setupPullToRefresh();
  const [areas, forecast] = await Promise.all([loadJson('data/areas.json'), loadJson('data/forecast.json')]);
  state.areas = areas;
  state.forecast = forecast;
  renderVerdict();
  renderOdds();
  renderOutlook();
  locate();
  if ('serviceWorker' in navigator && !DEMO) navigator.serviceWorker.register('sw.js').catch(() => {});
}

main();
