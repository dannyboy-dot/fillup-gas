"""Assemble app/data/forecast.json from EIA and Kalshi data."""
from __future__ import annotations

import argparse
import functools
import json
import os
import sys
import urllib.error
from datetime import date, datetime, timedelta, timezone

from .backtest import backtest, decide, reason_text
from .eia import fetch_series
from .kalshi import append_snapshot, build_market_odds
from .model import WEEK, build_rows, fit, predict, weekly_wholesale

RETAIL_START = "2015-01-01"
SPOT_START = "2014-11-01"
MIN_ROWS = 52
NET_ERRORS = (urllib.error.URLError, TimeoutError, ValueError)


def _mondays(first: date, last: date) -> list[date]:
    start = first - timedelta(days=first.weekday()) - WEEK * 8
    out, d = [], start
    while d <= last:
        out.append(d)
        d += WEEK
    return out


def _area(code, info, retail, daily, backtest_fn):
    weeks = _mondays(retail[0][0], retail[-1][0])
    w = weekly_wholesale(daily, weeks)
    rows1, rows2 = build_rows(retail, w, 1), build_rows(retail, w, 2)
    if not rows2 or rows2[-1].week != retail[-1][0] or sum(r.y is not None for r in rows2) < MIN_ROWS:
        return None
    newest1, newest2 = rows1[-1], rows2[-1]
    mid1, lo1, hi1 = predict(fit(rows1), newest1)
    mid2, lo2, hi2 = predict(fit(rows2), newest2)
    acc = backtest_fn(retail, w)
    decision, low_conf = decide(mid2, lo2, hi2)
    if not acc["beats_no_change"]:
        decision, low_conf = None, False
    t, r_now = newest2.week, newest2.r_now
    return {
        "name": info["name"],
        "history": [{"week": d.isoformat(), "price": round(p, 3)} for d, p in retail[-8:]],
        "forecast": [
            {"week": (t + WEEK).isoformat(), "price": round(r_now + mid1, 3), "low": round(r_now + lo1, 3), "high": round(r_now + hi1, 3)},
            {"week": (t + 2 * WEEK).isoformat(), "price": round(r_now + mid2, 3), "low": round(r_now + lo2, 3), "high": round(r_now + hi2, 3)},
        ],
        "change_cents": int(round(100 * mid2)),
        "decision": decision,
        "low_confidence": bool(low_conf),
        "reason": reason_text(w[t] - w[t - WEEK]),
        "accuracy": acc,
    }


def _outlook(fetch, now, today):
    this_month = date(now.year, now.month, 1)
    try:
        rows = fetch("steo", "MGRARUS", "monthly", this_month.strftime("%Y-%m"), "seriesId")
    except NET_ERRORS:
        return None
    future = [(d, v / 100 if v > 20 else v) for d, v in rows if d > this_month][:6]
    if not future:
        return None
    return {"label": "U.S. average (EIA forecast)", "today": today,
            "months": [{"month": d.strftime("%Y-%m"), "price": round(v, 3)} for d, v in future]}


def build(areas: dict, fetch, now: datetime, odds_fn=build_market_odds, backtest_fn=backtest) -> dict:
    daily_by_hub: dict[str, list] = {}
    out_areas = {}
    for code, info in areas["areas"].items():
        try:
            retail = fetch("petroleum/pri/gnd", info["retail"], "weekly", RETAIL_START, "series")
            hub = info["hub"]
            if hub not in daily_by_hub:
                daily_by_hub[hub] = fetch("petroleum/pri/spt", areas["hubs"][hub], "daily", SPOT_START, "series")
        except NET_ERRORS as e:
            print(f"skip {code}: {e}", file=sys.stderr)
            continue
        if not retail or not daily_by_hub[hub]:
            print(f"skip {code}: no data", file=sys.stderr)
            continue
        a = _area(code, info, retail, daily_by_hub[hub], backtest_fn)
        if a:
            out_areas[code] = a
        else:
            print(f"skip {code}: not enough history", file=sys.stderr)
    today = out_areas["NUS"]["history"][-1]["price"] if "NUS" in out_areas else None
    return {
        "generated_at": now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "areas": out_areas,
        "outlook": _outlook(fetch, now, today) if out_areas else None,
        "market_odds": odds_fn(now) if out_areas else None,
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Build Fill Up's forecast.json")
    ap.add_argument("--areas", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--odds-history", required=True)
    args = ap.parse_args(argv)
    key = os.environ.get("EIA_API_KEY")
    if not key:
        print("EIA_API_KEY is not set", file=sys.stderr)
        return 2
    areas = json.loads(open(args.areas).read())
    now = datetime.now(timezone.utc)
    result = build(areas, functools.partial(fetch_series, api_key=key), now)
    if not result["areas"]:
        print("no area could be built; leaving the old forecast in place", file=sys.stderr)
        return 1
    with open(args.out, "w") as f:
        json.dump(result, f, indent=1)
        f.write("\n")
    if result["market_odds"] is not None:
        append_snapshot(args.odds_history, result["market_odds"], now.date())
    print(f"wrote {args.out}: {len(result['areas'])} areas, odds={'yes' if result['market_odds'] else 'no'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
