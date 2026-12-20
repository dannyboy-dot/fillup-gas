import json
import urllib.error
from datetime import date, datetime, timezone

from conftest import load_fixture
from fillup_forecast import kalshi
from fillup_forecast.kalshi import append_snapshot, build_market_odds, group_from_events, market_chance

NOW = datetime(2026, 12, 20, 15, 4, tzinfo=timezone.utc)


def test_base_url_is_official_host():
    assert kalshi.BASE_URL == "https://external-api.kalshi.com/trade-api/v2"


def test_chance_uses_mid_of_bid_ask():
    assert market_chance({"yes_bid_dollars": "0.60", "yes_ask_dollars": "0.64"}) == 0.62
    assert market_chance({"yes_bid": 60, "yes_ask": 64}) == 0.62


def test_chance_falls_back_to_last_price():
    assert market_chance({"yes_bid_dollars": "0.0000", "yes_ask_dollars": "0.0000", "last_price_dollars": "0.55"}) == 0.55
    assert market_chance({"last_price": 55}) == 0.55
    assert market_chance({}) is None
    assert market_chance({"yes_bid_dollars": "0", "yes_ask_dollars": "0", "last_price_dollars": "0"}) is None


def test_group_picks_soonest_event_and_four_strikes_nearest_half():
    events = load_fixture("kalshi_events.json")["events"]
    weekly = [e for e in events if e["event_ticker"].startswith("KXAAAGASW")]
    g = group_from_events("weekly", weekly)
    assert g["kind"] == "weekly"
    assert g["label"] == "Mon Dec 21"
    assert [s["price"] for s in g["strikes"]] == [3.32, 3.33, 3.34, 3.35]  # 3.32 and 3.36 tie exactly; first listed wins
    assert g["strikes"][2]["chance"] == 0.425
    monthly = [e for e in events if e["event_ticker"].startswith("KXAAAGASM")]
    m = group_from_events("monthly", monthly)
    assert m["label"] == "Thu Dec 31"
    assert [s["price"] for s in m["strikes"]] == [3.2, 3.3, 3.4, 3.5]


def test_group_skips_inactive_markets_and_empty_events():
    e = {"event_ticker": "X", "strike_date": "2026-12-22T04:59:00Z",
         "markets": [{"status": "initialized", "floor_strike": 3.3, "yes_bid_dollars": "0.5", "yes_ask_dollars": "0.6"}]}
    assert group_from_events("daily", [e]) is None
    assert group_from_events("daily", []) is None


def test_no_markets_gives_empty_groups():
    odds = build_market_odds(NOW, fetch=lambda ticker: [])
    assert odds == {"updated_at": "2026-12-20T15:04:00Z", "groups": [], "year": []}


def test_year_groups_are_labelled():
    events = load_fixture("kalshi_events.json")["events"]
    monthly = [e for e in events if e["event_ticker"].startswith("KXAAAGASM")]
    odds = build_market_odds(NOW, fetch=lambda t: monthly if t in ("KXAAAGASM", "KXAAAGASMAX") else [])
    assert [g["kind"] for g in odds["groups"]] == ["monthly"]
    assert odds["year"][0]["label"] == "Highest in 2026"


def test_fetch_failure_returns_none():
    def boom(ticker):
        raise urllib.error.URLError("down")
    assert build_market_odds(NOW, fetch=boom) is None


def test_append_snapshot_one_line_per_day(tmp_path):
    p = tmp_path / "market_odds.jsonl"
    odds = {"updated_at": "x", "groups": [], "year": []}
    append_snapshot(p, odds, date(2026, 12, 20))
    append_snapshot(p, odds | {"updated_at": "y"}, date(2026, 12, 20))
    lines = p.read_text().splitlines()
    assert len(lines) == 1 and json.loads(lines[0])["updated_at"] == "y"
    append_snapshot(p, odds, date(2026, 12, 21))
    lines = p.read_text().splitlines()
    assert [json.loads(l)["date"] for l in lines] == ["2026-12-20", "2026-12-21"]


def test_empty_order_book_is_not_fifty_percent():
    assert market_chance({"yes_bid_dollars": "0.0000", "yes_ask_dollars": "1.0000", "last_price_dollars": "0.30"}) == 0.30
    assert market_chance({"yes_bid_dollars": "0.0000", "yes_ask_dollars": "1.0000"}) is None
    assert market_chance({"yes_bid_dollars": "0.0000", "yes_ask_dollars": "0.0100", "last_price_dollars": "0.0100"}) == 0.01
