"""Regional retail gasoline model: weekly alignment, features, OLS fit and an 80% band."""
from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, timedelta

import numpy as np

LAGS = 6
WEEK = timedelta(days=7)
FEATURE_NAMES = (
    ["intercept"]
    + [n for k in range(LAGS) for n in (f"rise_{k}", f"fall_{k}")]
    + ["sin", "cos", "gap"]  # "gap" is added by fit/predict, using the model's alpha and beta
)


@dataclass
class Row:
    week: date
    x: np.ndarray        # every feature except "gap"
    y: float | None      # r[t + horizon weeks] - r[t]; None when not known yet
    r_now: float
    w_now: float


@dataclass
class Model:
    coef: np.ndarray
    q10: float
    q90: float
    alpha: float
    beta: float


def weekly_wholesale(daily: list[tuple[date, float]], weeks: list[date]) -> dict[date, float]:
    """Mean of the daily values in [week - 7 days, week - 1 day], for each week that has any."""
    by_day = dict(daily)
    out = {}
    for wk in weeks:
        vals = [by_day[d] for d in (wk - timedelta(days=i) for i in range(1, 8)) if d in by_day]
        if vals:
            out[wk] = sum(vals) / len(vals)
    return out


def _season(d: date) -> tuple[float, float]:
    a = 2 * math.pi * d.timetuple().tm_yday / 365.25
    return math.sin(a), math.cos(a)


def build_rows(retail: list[tuple[date, float]], wholesale_by_week: dict[date, float], horizon: int) -> list[Row]:
    r = dict(retail)
    w = wholesale_by_week
    rows = []
    for t, r_now in sorted(r.items()):
        need = [t - WEEK * j for j in range(LAGS + 1)]
        if any(d not in w for d in need):
            continue
        x = [1.0]
        for k in range(LAGS):
            dw = w[t - WEEK * k] - w[t - WEEK * (k + 1)]
            x += [max(dw, 0.0), min(dw, 0.0)]
        x += list(_season(t))
        future = t + WEEK * horizon
        y = r[future] - r_now if future in r else None
        rows.append(Row(t, np.array(x), y, r_now, w[t]))
    # a row whose target week is missing from retail but lies inside the data has no target either way;
    # rows are keyed by calendar week, never by list position.
    return rows


def _full_x(row: Row, alpha: float, beta: float) -> np.ndarray:
    return np.append(row.x, row.r_now - (alpha + beta * row.w_now))


def fit(rows: list[Row]) -> Model:
    train = [r for r in rows if r.y is not None]
    ws = np.array([r.w_now for r in train])
    rs = np.array([r.r_now for r in train])
    beta, alpha = np.polyfit(ws, rs, 1)
    X = np.array([_full_x(r, alpha, beta) for r in train])
    y = np.array([r.y for r in train])
    coef, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ coef
    return Model(coef, float(np.percentile(resid, 10)), float(np.percentile(resid, 90)), float(alpha), float(beta))


def predict(model: Model, row: Row) -> tuple[float, float, float]:
    mid = float(_full_x(row, model.alpha, model.beta) @ model.coef)
    return mid, mid + model.q10, mid + model.q90
