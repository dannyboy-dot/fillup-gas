import json
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone

import numpy as np
import pytest

from fillup_forecast.build import build

NOW = datetime(2026, 12, 20, 15, 5, tzinfo=timezone.utc)
AREAS = {
    "states": {"MO": "R20", "TX": "STX"},
    "areas": {
        "NUS": {"name": "the U.S.", "retail": "RET_NUS", "hub": "gulf"},
        "R20": {"name": "the Midwest", "retail": "RET_R20", "hub": "gulf"},
        "STX": {"name": "Texas", "retail": "RET_STX", "hub": "gulf"},
    },
    "hubs": {"gulf": "SPOT_GULF", "ny": "SPOT_NY", "la": "SPOT_LA"},
}


def make_fake(empty=()):
    rng = np.random.default_rng(11)
    days = [date(2014, 12, 1) + timedelta(days=i) for i in range((date(2026, 12, 19) - date(2014, 12, 1)).days + 1)]
    spot = 2.0 + np.cumsum(rng.normal(0, 0.01, len(days)))
    daily = list(zip(days, spot))
    by_day = dict(daily)
    mondays = [date(2015, 1, 5) + timedelta(days=7 * i) for i in range(((date(2026, 12, 15) - date(2015, 1, 5)).days // 7) + 1)]
    def weekly(offset):
        out = []
        for m in mondays:
            w = np.mean([by_day[m - timedelta(days=k)] for k in range(8, 15)])
            out.append((m, round(float(w) + 1.2 + offset, 3)))
        return out
    series = {"RET_NUS": weekly(0.0), "RET_R20": weekly(-0.1), "RET_STX": weekly(-0.3), "SPOT_GULF": daily,
              "MGRARUS": [(date(2026, 12, 1), 3.44)] + [(date(2027, m, 1), 3.40 + 0.02 * m) for m in range(1, 13)]}
    calls = []
    def fetch(route, series_id, frequency, start, facet="series"):
        calls.append((route, series_id, frequency, facet))
        if series_id in empty:
            return []
        return series.get(series_id, [])
    fetch.calls = calls
    return fetch


@pytest.fixture(scope="module")
def built():
    return build(AREAS, make_fake(), NOW, odds_fn=lambda now: {"updated_at": "t", "groups": [], "year": []})


def test_build_matches_schema(built):
    assert set(built) == {"generated_at", "areas", "outlook", "market_odds"}
    assert built["generated_at"] == "2026-12-20T15:05:00Z"
    a = built["areas"]["R20"]
    assert a["name"] == "the Midwest"
    assert len(a["history"]) == 8 and a["history"][-1]["week"] == "2026-12-14"
    assert [f["week"] for f in a["forecast"]] == ["2026-12-21", "2026-12-28"]
    for f in a["forecast"]:
        assert f["low"] <= f["price"] <= f["high"]
    assert isinstance(a["change_cents"], int)
    assert a["decision"] in ("fill", "wait", "steady", None)
    assert a["reason"].startswith("Wholesale gas")
    assert set(a["accuracy"]) == {"right", "of", "beats_no_change", "mae_model", "mae_naive"}
    json.dumps(built)  # serialisable


def test_area_without_data_is_skipped():
    out = build(AREAS, make_fake(empty=("RET_STX",)), NOW, odds_fn=lambda now: None)
    assert "STX" not in out["areas"]
    assert "R20" in out["areas"] and "NUS" in out["areas"]


def test_decision_null_when_model_loses():
    lose = lambda retail, w: {"right": 3, "of": 10, "beats_no_change": False, "mae_model": 6.0, "mae_naive": 5.0}
    out = build(AREAS, make_fake(), NOW, odds_fn=lambda now: None, backtest_fn=lose)
    for a in out["areas"].values():
        assert a["decision"] is None
        assert a["low_confidence"] is False


def test_outlook_next_six_months(built):
    o = built["outlook"]
    assert o["label"] == "U.S. average (EIA forecast)"
    assert [m["month"] for m in o["months"]] == ["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"]
    assert o["months"][0]["price"] == 3.42
    assert o["today"] == built["areas"]["NUS"]["history"][-1]["price"]


def test_outlook_converts_cents():
    fake = make_fake()
    def cents(route, series_id, frequency, start, facet="series"):
        rows = fake(route, series_id, frequency, start, facet)
        return [(d, v * 100) for d, v in rows] if series_id == "MGRARUS" else rows
    out = build(AREAS, cents, NOW, odds_fn=lambda now: None)
    assert out["outlook"]["months"][0]["price"] == 3.42


def test_kalshi_failure_keeps_market_odds_null():
    out = build(AREAS, make_fake(), NOW, odds_fn=lambda now: None)
    assert out["market_odds"] is None
    assert out["areas"]


def test_cli_exits_nonzero_without_any_area(tmp_path):
    areas = tmp_path / "areas.json"
    areas.write_text(json.dumps({"states": {}, "areas": {}, "hubs": {}}))
    r = subprocess.run([sys.executable, "-m", "fillup_forecast.build", "--areas", str(areas),
                        "--out", str(tmp_path / "f.json"), "--odds-history", str(tmp_path / "h.jsonl")],
                       capture_output=True, text=True, env={"EIA_API_KEY": "x", "PATH": ""},
                       cwd=str(__import__("pathlib").Path(__file__).resolve().parents[1]))
    assert r.returncode != 0
