"""Walk-forward backtest, the fill/wait decision, call accuracy and the reason line."""
from __future__ import annotations

from datetime import date

from .model import WEEK, build_rows, fit, predict

THRESHOLD = 0.05  # $ over 2 weeks
MIN_TRAIN = 52    # rows needed before a backtest origin counts


def decide(change2: float, low2: float, high2: float) -> tuple[str, bool]:
    c = round(change2, 6)
    if c >= THRESHOLD:
        decision = "fill"
    elif c <= -THRESHOLD:
        decision = "wait"
    else:
        decision = "steady"
    low_confidence = round(low2, 6) <= -THRESHOLD and round(high2, 6) >= THRESHOLD
    return decision, low_confidence


def call_was_right(decision: str, p0: float, p1: float | None, p2: float) -> bool:
    nxt = [p for p in (p1, p2) if p is not None]
    if decision == "wait":
        return min(nxt) < p0
    if decision == "fill":
        return all(p >= p0 for p in nxt)
    return abs(round(p2 - p0, 6)) <= THRESHOLD


def backtest_details(retail: list[tuple[date, float]], wholesale_by_week: dict[date, float], weeks: int = 52) -> list[dict]:
    r = dict(retail)
    rows = build_rows(retail, wholesale_by_week, horizon=2)
    origins = [row for row in rows if row.y is not None][-weeks:]
    out = []
    for row in origins:
        train = [x for x in rows if x.y is not None and x.week + 2 * WEEK <= row.week]
        if len(train) < MIN_TRAIN:
            continue
        model = fit(train)
        mid, low, high = predict(model, row)
        decision, _ = decide(mid, low, high)
        p1 = r.get(row.week + WEEK)
        p2 = r[row.week + 2 * WEEK]
        out.append({
            "week": row.week, "mid": mid, "low": low, "high": high, "actual": row.y,
            "decision": decision, "right": call_was_right(decision, row.r_now, p1, p2),
        })
    return out


def backtest(retail: list[tuple[date, float]], wholesale_by_week: dict[date, float], weeks: int = 52) -> dict:
    d = backtest_details(retail, wholesale_by_week, weeks)
    if not d:
        return {"right": 0, "of": 0, "beats_no_change": False, "mae_model": None, "mae_naive": None}
    last10 = d[-10:]
    mae_model = sum(abs(x["mid"] - x["actual"]) for x in d) / len(d) * 100
    mae_naive = sum(abs(x["actual"]) for x in d) / len(d) * 100
    return {
        "right": sum(1 for x in last10 if x["right"]),
        "of": len(last10),
        "beats_no_change": bool(mae_model < mae_naive),
        "mae_model": round(mae_model, 1),
        "mae_naive": round(mae_naive, 1),
    }


def reason_text(dw_last: float) -> str:
    cents = round(abs(dw_last) * 100)
    if cents == 0:
        return "Wholesale gas was steady last week"
    return f"Wholesale gas {'rose' if dw_last > 0 else 'fell'} {cents}¢ last week"
