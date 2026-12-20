"""EIA Open Data API v2 client: fetch one series and parse it into sorted (date, value) pairs."""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from datetime import date

API = "https://api.eia.gov/v2/{route}/data/"


def _parse_period(p: str) -> date:
    parts = [int(x) for x in p.split("-")]
    if len(parts) == 2:
        return date(parts[0], parts[1], 1)
    return date(parts[0], parts[1], parts[2])


def _to_float(v):
    if v is None:
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def parse_response(js: dict, facet_value: str, facet: str = "series") -> list[tuple[date, float]]:
    rows = []
    for r in js.get("response", {}).get("data", []):
        if r.get(facet) != facet_value:
            continue
        v = _to_float(r.get("value"))
        if v is None:
            continue
        rows.append((_parse_period(r["period"]), v))
    rows.sort(key=lambda t: t[0])
    return rows


def fetch_series(route: str, series_id: str, frequency: str, start: str, api_key: str,
                 facet: str = "series") -> list[tuple[date, float]]:
    params = [
        ("api_key", api_key), ("frequency", frequency), ("data[0]", "value"),
        (f"facets[{facet}][]", series_id), ("start", start),
        ("sort[0][column]", "period"), ("sort[0][direction]", "asc"), ("length", "5000"),
    ]
    url = API.format(route=route) + "?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(url, timeout=30) as res:
        js = json.load(res)
    return parse_response(js, series_id, facet)
