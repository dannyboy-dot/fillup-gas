# Fill Up: cheap gas nearby + "fill now or wait?" forecast

*Design doc, 2026-12-19. Working name "Fill Up". Background research: `../../gas-price-app-research.md`.*

## Intent

A small, personal US app for the owner and a handful of friends (about 5–10 people). When you open it, it answers two questions:

1. **Where's the cheapest gas near me right now?**
2. **Should I fill up now, or wait a few days?**

It is not a product for the public. Success means friends actually use it instead of GasBuddy, it costs about $0/month to run, and the "fill now / wait" advice is right more often than not.

## Goals

- A list of nearby stations sorted by price for the chosen fuel grade, each with distance and how old the price is.
- A "fill now / wait" card for the user's region, with a short reason and a 2-week chart.
- A longer outlook (about 6 months) from EIA's official forecast.
- Installable on iPhone and Android (home-screen web app).
- Running cost stays inside the free tiers (Google, Cloudflare, GitHub, EIA).

## Non-goals (v1)

- Accounts, profiles, saved favorites synced across devices.
- User-reported prices.
- Forecasts for individual stations, or detecting local price cycles (needs daily local history we won't have).
- Price-drop push notifications (possible later).
- Using prediction-market odds as a forecast input (later, once enough daily history is saved).
- App Store / Play Store release.

## Anti-goals (would make it a failure even if it works)

- **A surprise Google bill.** Spending must be impossible above the free tier.
- **The Google key leaking** to anyone with "View Source".
- Advice that sounds certain when it isn't. The app must show how sure it is and how accurate it has been.
- Ads, sign-up walls, clutter.

## Constraints

- **Data source for station prices:** Google Places API (New), Nearby Search, `fuelOptions` field. Billed at "Nearby Search Enterprise + Atmosphere": **1,000 free requests/month, then $40 per 1,000** (checked 2026-12-19). One request returns up to 20 stations.
- **Google terms:** Places content (prices, names) generally may not be stored or cached beyond what Google permits, and must not be shown on a non-Google map. Place IDs may be stored.
- **Forecast data:** EIA Open Data API v2 (free key): weekly retail gasoline by grade for US, 5 regions (PADDs), sub-regions, 9 states, 10 cities; daily wholesale spot prices (NY Harbor and Gulf Coast conventional gasoline, LA RBOB); Brent and WTI; monthly STEO forecast.
- **Hosting:** same pattern as the owner's other apps: static site on **GitHub Pages** (public repo), installable web app with a service worker. Bump `?v=` on CSS/JS and the service worker cache name on every release.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | The app calls Google directly with a key locked to the site and a daily cap | Simplest. No server. But the key is visible in the page |
| **B (chosen)** | **A small Cloudflare Worker sits between the app and Google and holds the key** | Key stays secret, friends-only access, request limits enforced in one place. One more piece to deploy |
| C | Friends report prices themselves, no Google | Free, but with ~10 people most prices would be days old. Dropped |

**The owner picked B.**

## Design

### Pieces

```
Phone (web app on GitHub Pages)
   │  GET /stations?lat&lng&grade      (with friends' passcode)
   ▼
Cloudflare Worker (free plan)  ── holds Google key ──►  Google Places Nearby Search
   │
   └ enforces passcode, origin, per-day request cap

GitHub Action (daily) ── EIA API ──► builds forecast.json ──► committed to the repo, served by Pages
```

### 1. The web app (what you see)

```
┌──────────────────────────────────┐
│  ⛽ Fill Up        Regular ▾      │
├──────────────────────────────────┤
│  WAIT                             │
│  Expect about 8¢ lower within a   │
│  week in the Midwest.             │
│  Wholesale gas fell 15¢ last week │
│  ▁▂▃▃▂▂▁▁ (2-week chart)          │
│  Right 7 of the last 10 weeks     │
├──────────────────────────────────┤
│  $3.19  Speedway       0.8 mi  2h │
│  $3.22  Costco         3.1 mi  5h │
│  $3.27  Shell          0.4 mi 1d  │
│  …                                │
├──────────────────────────────────┤
│  [ Nearby ]   [ Outlook ]         │
└──────────────────────────────────┘
```

- **Top card:** one of three answers, **Fill up now**, **Wait**, or **No big change expected**, plus the expected change in cents, a one-line reason, a small chart (the last 8 weeks of actual retail plus the next 2 weeks forecast, with a shaded range), and a line on recent accuracy.
- **Market odds card:** a separate card under the fill/wait card, titled "What traders expect (national)". It shows the chance that AAA's national regular average is above a few price points on tomorrow's date, next Monday, and month-end, taken from Kalshi's gas price markets (see the forecast job). It is labeled as national, not your area, and it says when the odds were last updated. Kalshi odds don't drive the fill/wait decision in v1.
- **Station list:** sorted by price for the chosen grade (Regular / Midgrade / Premium / Diesel). Each row: price, station name, distance, price age ("2h", "1d"). Stations with no price for that grade go at the bottom. Tapping a row opens directions in the phone's maps app (Apple Maps on iOS, Google Maps elsewhere).
- **Map:** not in v1. Google's terms forbid showing Places data on non-Google maps, and a Google map is another key to manage. The list plus directions covers the need.
- **Outlook tab:** EIA's monthly STEO forecast for the user's region (or national if no regional series), for the next 6 months, with today's price marked.
- **Location:** from the phone's GPS on open, with a manual "search near…" fallback (ZIP or city) if location is denied. Search radius 5 miles, with a 10-mile option.
- **Which stations:** one search per open returns the **20 stations nearest you** (`rankPreference: DISTANCE`), and the app sorts those by price. In a dense area that's not every station within 5 miles, but it's the ones you'd realistically drive to, and it keeps it to one Google request per open. The list header says "Cheapest of the 20 nearest stations". *(My call. Covering every station would take several requests per open and break the free-tier math.)*
- **First run:** asks for the friends' passcode once and stores it on the device.
- **Refresh:** prices load when the app opens and on pull-to-refresh. If the last load was under 10 minutes ago, it doesn't call again.
- **Offline:** the app shell and the latest forecast work offline. The station list says it needs a connection.

### 2. The Cloudflare Worker (station prices)

- One endpoint: `GET /stations?lat=&lng=&radius=`.
- Calls Google Places **Nearby Search (New)** with `includedTypes: ["gas_station"]`, `maxResultCount: 20`, and a field mask limited to `places.id, places.displayName, places.location, places.formattedAddress, places.fuelOptions`. Every extra field must stay inside the same billing tier.
- Returns a trimmed JSON list: id, name, address, lat/lng, and for each fuel type the price and `updateTime`.
- **Security:**
  - The Google key is a Worker secret, never sent to the browser.
  - Requests must carry the friends' passcode (a header). Wrong passcode returns 401.
  - CORS only allows the GitHub Pages origin.
- **Cost guardrails (three layers):**
  1. **Worker cap (main guard).** The Worker counts requests per day (Cloudflare KV or a Durable Object, reset at midnight US Eastern) and refuses past **30/day** (about 900/month, under the 1,000 free). Since only the Worker knows the key, the Worker is the only thing that can spend.
  2. **Google rate limit.** In Cloud Console → Google Maps Platform → Quotas, set Places API (New) Nearby Search to the lowest per-minute value allowed (aim for 2/min). If a daily cap is offered for this API, set it to 30/day too. *(As of 2026-12-19, Google documents per-minute quotas for Places API (New). A per-day cap wasn't confirmed, so a daily cap can't be the only guard.)*
  3. **Billing kill switch.** A Cloud Billing budget of **$1** on the project, with Pub/Sub notifications to a small Cloud Function that **turns off billing for the project** when spend goes over (Google's documented "cap costs" pattern). At worst the bill is around a dollar, then everything stops until the owner turns billing back on.
  - Use a **dedicated Google Cloud project on its own new billing account** (see Decided by the owner), so the free allowance, budget and kill switch affect nothing else.
- **No shared caching of Google results**, to stay inside Google's terms. The 10-minute rule above happens on each phone.
- When the cap is hit, the app shows "Station prices are paused until tomorrow" and still shows the forecast.

### 3. The forecast job (GitHub Action, daily)

- Runs once a day (morning ET, after EIA's daily spot prices update), plus on demand. The EIA key is a GitHub secret.
- **Pulls:** about 10 years of weekly retail regular, midgrade, premium and diesel for every EIA area; daily wholesale spot (NY Harbor, Gulf Coast, LA RBOB; ULSD for diesel); Brent; the latest STEO monthly forecast.
- **Area mapping:** each US state maps to the most specific EIA retail series that covers it: its own state series if it is one of EIA's 9 states, otherwise its PADD sub-region or region. Each area maps to its closest wholesale hub (East/Midwest → NY Harbor or Gulf Coast, West Coast → LA). The app turns GPS into a state, then into an area.
- **Model (v1):** for each area, predict the change in retail price 1 and 2 weeks ahead from:
  - lagged weekly changes in its wholesale price (last 1–6 weeks), with **separate terms for rises and falls** (prices rise faster than they fall),
  - the gap between current retail and "normal" retail for the current wholesale price,
  - week-of-year (seasonal blend changes).

  Fit a linear regression on the history, refit weekly. Use the spread of past errors to give a range (about an 80% band).
- **Decision rule:** expected change over the next 2 weeks:
  - **+5¢ or more** → "Fill up now"
  - **−5¢ or less** → "Wait"
  - otherwise → "No big change expected"
  - If the 80% range crosses zero by a lot, add "low confidence".
- **Grades:** the forecast and the fill/wait card are for **regular gasoline only** in v1, and the card says "Regular gas trend". Midgrade and premium move almost in step with regular, so the card stays useful when those are picked. Diesel has its own wholesale price and fewer EIA areas, so diesel forecasting is left for later. When Diesel is selected the card says "Forecast covers regular gas". *(My call.)*
- **Honesty check:** the job backtests the last 52 weeks against a "price stays the same" forecast and records:
  - **Call accuracy** (the "Right 7 of the last 10 weeks" line). Compare today's price with the next two weekly prices:
    - **"Wait"** is right if either of the next two weekly prices is lower than today.
    - **"Fill up now"** is right if neither is lower.
    - **"No big change"** is right if the price 2 weeks later is within ±5¢ of today.
  - **Beats "no change"**: the model's average absolute error on the 2-week-ahead price, in cents, is lower than that of simply forecasting today's price.

  If the model doesn't beat "no change" for an area, that area shows the trend chart but no fill/wait advice. *(Definitions are my call.)*
- **Output:** `forecast.json` committed to the repo, holding per area: last 8 weeks actual, 2-week forecast with range, decision, reason text, accuracy, and the STEO monthly outlook. It also stores a generated time.
- **Market odds:** the same daily job reads Kalshi's public gas price markets (AAA national regular average; daily, weekly, monthly and year-end contracts). No Kalshi key is needed for reads. It saves the current odds as `market_odds` in `forecast.json` and appends one daily snapshot to a history file, so the model can use the odds later. The base URL is confirmed in Kalshi's docs at build time, since sources disagree. If Kalshi is unreachable, the card shows "odds unavailable today" and the rest of the app works as before. The app shows "forecast from Dec 19" and warns if it's more than 3 days old.

### Daily-life numbers

- 10 friends × a few opens a week ≈ 100–400 Google requests/month: free.
- Cloudflare Workers free plan: 100k requests/day, far above need.
- GitHub Actions: one short daily job on a public repo: free.

## Decided by the owner

- US only.
- For the owner and friends, not the public.
- Option B: Cloudflare Worker holds the Google key.
- **Own Google Cloud billing account.** The owner already uses Maps/Places on an existing Google Cloud account, so Fill Up gets a **new billing account** with its own free 1,000 Nearby Search requests a month. A project alone would share the existing free allowance. The owner sets up the billing account and payment method; the build plan will say which steps are manual.
- **Market odds shown as a card, not used in the model, for v1.** Odds are recorded daily from the start so they can be backtested later.

## My calls (owner can override)

- Installable web app on GitHub Pages, like the owner's other apps.
- Friends-only via one shared passcode, not accounts.
- No map in v1: list + "Directions". Forecast is per region, not per station.
- 30 requests/day cap, 5-mile default radius, 10-minute refresh rule.
- ±5¢ thresholds for the fill/wait decision.
- No shared caching of Google results.
- 20 nearest stations per search, sorted by price.
- Three cost guards: Worker cap, Google per-minute quota, $1 budget that turns off billing. Dedicated Google Cloud project.
- Forecast covers regular gas only. Definitions of "right" and "beats no change" as written above.

## Left to the builder

- Front-end framework or none (plain JS is fine and matches the other apps).
- Chart drawing (small inline SVG is enough).
- Exact regression setup and which lags to keep, as long as the backtest and "beat no-change" rule are honored.
- Worker storage for the daily counter (KV vs Durable Object).
- Repo layout, naming, visual styling.
