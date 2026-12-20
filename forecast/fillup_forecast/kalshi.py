"""Kalshi gas price markets (AAA national regular average): odds for the market odds card."""
from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

BASE_URL = "https://external-api.kalshi.com/trade-api/v2"
SERIES = {"daily": "KXAAAGASD", "weekly": "KXAAAGASW", "monthly": "KXAAAGASM", "max": "KXAAAGASMAX", "min": "KXAAAGASMIN"}
GROUP_KINDS = ("daily", "weekly", "monthly")
YEAR_KINDS = ("max", "min")
MAX_STRIKES = 4


def fetch_events(series_ticker: str) -> list[dict]:
    q = urllib.parse.urlencode({"series_ticker": series_ticker, "status": "open", "with_nested_markets": "true"})
    with urllib.request.urlopen(f"{BASE_URL}/events?{q}", timeout=20) as res:
        return json.load(res).get("events", [])


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _price(m: dict, name: str):
    d = _num(m.get(f"{name}_dollars"))
    if d is not None:
        return d
    c = _num(m.get(name))
    return c / 100 if c is not None else None


def market_chance(m: dict) -> float | None:
    bid, ask = _price(m, "yes_bid"), _price(m, "yes_ask")
    # Kalshi encodes "no bids" as 0 and "no asks" as 1; only a two-sided book has a meaningful midpoint.
    if bid is not None and ask is not None and 0 < bid <= ask < 1:
        return round((bid + ask) / 2, 4)
    last = _price(m, "last_price")
    if last is not None and 0 < last < 1:
        return round(last, 4)
    return None


def _strike_date(e: dict) -> date:
    # Kalshi puts the settlement day in strike_date's UTC date; converting to ET lands a day early.
    return datetime.fromisoformat(e["strike_date"].replace("Z", "+00:00")).date()


def _strikes(e: dict) -> list[dict]:
    out = []
    for m in e.get("markets", []):
        if m.get("status") != "active" or m.get("floor_strike") is None:
            continue
        c = market_chance(m)
        if c is not None:
            out.append({"price": round(float(m["floor_strike"]), 3), "chance": c})
    if not out:
        return []
    center = min(out, key=lambda s: abs(s["chance"] - 0.5))["price"]
    picked = sorted(out, key=lambda s: (abs(s["chance"] - 0.5), abs(s["price"] - center)))[:MAX_STRIKES]
    return sorted(picked, key=lambda s: s["price"])


def group_from_events(kind: str, events: list[dict], tz: str = "America/New_York") -> dict | None:
    for e in sorted(events, key=_strike_date):
        strikes = _strikes(e)
        if strikes:
            d = _strike_date(e)
            return {"kind": kind, "label": f"{d:%a %b} {d.day}", "strikes": strikes}
    return None


def build_market_odds(now: datetime, fetch=fetch_events) -> dict | None:
    try:
        groups = [g for k in GROUP_KINDS if (g := group_from_events(k, fetch(SERIES[k])))]
        year = []
        for k in YEAR_KINDS:
            events = fetch(SERIES[k])
            g = group_from_events(k, events)
            if g:
                yr = _strike_date(sorted(events, key=_strike_date)[0]).year
                g["label"] = f"{'Highest' if k == 'max' else 'Lowest'} in {yr}"
                year.append(g)
    except (urllib.error.URLError, TimeoutError, ValueError, KeyError):
        return None
    return {"updated_at": now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "groups": groups, "year": year}


def append_snapshot(path, odds: dict, today: date) -> None:
    p = Path(path)
    lines = p.read_text().splitlines() if p.exists() else []
    lines = [l for l in lines if l.strip() and json.loads(l).get("date") != today.isoformat()]
    lines.append(json.dumps({"date": today.isoformat(), **odds}, separators=(",", ":")))
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text("\n".join(lines) + "\n")
