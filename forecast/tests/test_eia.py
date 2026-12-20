from datetime import date
from conftest import load_fixture
from fillup_forecast.eia import parse_response


def test_parse_coerces_strings_and_drops_nulls():
    rows = parse_response(load_fixture("eia_weekly.json"), "EMM_EPMR_PTE_R20_DPG")
    assert rows == [(date(2026, 12, 1), 3.52), (date(2026, 12, 15), 3.41)]


def test_parse_filters_to_requested_series():
    rows = parse_response(load_fixture("eia_weekly.json"), "EMM_EPMR_PTE_R30_DPG")
    assert rows == [(date(2026, 12, 15), 3.01)]


def test_daily_period_parses():
    rows = parse_response(load_fixture("eia_spot.json"), "EER_EPMRU_PF4_RGC_DPG")
    assert rows[-1] == (date(2026, 12, 18), 1.987)
    assert rows[0][0] == date(2026, 12, 17)


def test_steo_month_period_parses():
    js = {"response": {"data": [{"period": "2027-01", "seriesId": "MGRARUS", "value": "3.41"}]}}
    assert parse_response(js, "MGRARUS", facet="seriesId") == [(date(2027, 1, 1), 3.41)]
