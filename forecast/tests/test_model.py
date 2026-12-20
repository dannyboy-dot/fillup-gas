from datetime import date, timedelta

import numpy as np

from fillup_forecast.model import FEATURE_NAMES, build_rows, fit, predict, weekly_wholesale

MON = date(2019, 1, 7)


def weeks(n, start=MON):
    return [start + timedelta(days=7 * i) for i in range(n)]


def test_weekly_wholesale_uses_prior_seven_days():
    daily = [(date(2026, 12, d), float(d)) for d in range(1, 15)]
    w = weekly_wholesale(daily, [date(2026, 12, 15)])
    assert w[date(2026, 12, 15)] == 11.0


def test_weekly_wholesale_skips_weeks_without_data():
    daily = [(date(2026, 12, 1), 2.0)]
    assert date(2026, 12, 22) not in weekly_wholesale(daily, [date(2026, 12, 22)])


def test_features_split_rises_and_falls():
    ws = weeks(10)
    wpath = [2.0] * 10
    wpath[7] = 2.10  # rise at week 7
    wpath[8] = 2.00  # fall at week 8
    wholesale = dict(zip(ws, wpath))
    retail = [(d, 3.0) for d in ws]
    rows = {r.week: r for r in build_rows(retail, wholesale, horizon=1)}
    x = rows[ws[8]].x
    i = FEATURE_NAMES.index
    assert abs(x[i("rise_1")] - 0.10) < 1e-9
    assert x[i("fall_1")] == 0.0
    assert abs(x[i("fall_0")] + 0.10) < 1e-9
    assert x[i("rise_0")] == 0.0
    assert x[i("intercept")] == 1.0


def test_gap_week_is_dropped_not_shifted():
    ws = weeks(12, start=date(2026, 10, 6))  # Mondays through 2026-12-22
    wholesale = {d: 2.0 for d in ws}
    prices = {d: 3.0 + 0.01 * k for k, d in enumerate(ws)}
    missing = date(2026, 11, 24)
    retail = [(d, p) for d, p in prices.items() if d != missing]
    rows = build_rows(retail, wholesale, horizon=2)
    by_week = {r.week: r for r in rows}
    assert missing not in by_week
    row = by_week[date(2026, 12, 1)]
    assert abs(row.y - (prices[date(2026, 12, 15)] - prices[date(2026, 12, 1)])) < 1e-12
    # the newest weeks have no target yet
    assert by_week[date(2026, 12, 22)].y is None


def test_fit_recovers_known_pass_through():
    rng = np.random.default_rng(7)
    n = 400
    ws = weeks(n)
    w = 2.0 + np.cumsum(rng.normal(0, 0.03, n))
    wholesale = dict(zip(ws, w))
    dw = np.diff(w, prepend=w[0])
    r = np.empty(n)
    r[0] = 3.0
    for t in range(n - 1):
        r[t + 1] = r[t] + 0.5 * max(dw[t - 1], 0.0) + rng.normal(0, 0.002)
    retail = list(zip(ws, r))
    rows = build_rows(retail, wholesale, horizon=1)
    model = fit(rows)
    assert abs(model.coef[FEATURE_NAMES.index("rise_1")] - 0.5) < 0.05
    assert model.q10 < 0 < model.q90
    mid, low, high = predict(model, rows[-1])
    assert low < mid < high
