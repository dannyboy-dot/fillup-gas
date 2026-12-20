from datetime import date, timedelta

import numpy as np

from fillup_forecast.backtest import backtest, backtest_details, call_was_right, decide, reason_text

MON = date(2019, 1, 7)


def synthetic(n=300, noise=0.0, seed=3):
    rng = np.random.default_rng(seed)
    ws = [MON + timedelta(days=7 * i) for i in range(n)]
    w = 2.0 + np.cumsum(rng.normal(0, 0.04, n))
    dw = np.diff(w, prepend=w[0])
    r = np.empty(n)
    r[0] = 3.0
    for t in range(n - 1):
        r[t + 1] = r[t] + 0.5 * max(dw[t - 1], 0.0) + 0.3 * min(dw[t - 1], 0.0) + rng.normal(0, noise)
    return list(zip(ws, r)), dict(zip(ws, w))


def test_decide_thresholds():
    assert decide(0.05, 0.0, 0.08) == ("fill", False)
    assert decide(-0.05, -0.08, 0.0) == ("wait", False)
    assert decide(0.049, 0.0, 0.04)[0] == "steady"
    assert decide(-0.049, -0.04, 0.0)[0] == "steady"
    assert decide(0.0, -0.05, 0.05) == ("steady", True)
    assert decide(0.0, -0.049, 0.05)[1] is False


def test_call_was_right_rules():
    assert call_was_right("wait", 3.00, 3.01, 2.99) is True
    assert call_was_right("wait", 3.00, 3.01, 3.02) is False
    assert call_was_right("fill", 3.00, 3.00, 3.05) is True
    assert call_was_right("fill", 3.00, 2.99, 3.05) is False
    assert call_was_right("steady", 3.00, 3.10, 3.05) is True
    assert call_was_right("steady", 3.00, 3.00, 3.051) is False


def test_backtest_never_peeks():
    retail, w = synthetic(noise=0.003)
    jumped = retail[:-1] + [(retail[-1][0], retail[-1][1] + 1.0)]
    a = [d["mid"] for d in backtest_details(retail, w)]
    b = [d["mid"] for d in backtest_details(jumped, w)]
    assert len(a) == 52
    assert np.allclose(a, b)


def test_backtest_counts_last_10_calls_and_mae():
    retail, w = synthetic(noise=0.0)
    res = backtest(retail, w)
    assert res["of"] == 10
    assert 0 <= res["right"] <= 10
    assert res["beats_no_change"] is True
    assert res["mae_model"] < res["mae_naive"]


def test_reason_text():
    assert reason_text(-0.15) == "Wholesale gas fell 15¢ last week"
    assert reason_text(0.03) == "Wholesale gas rose 3¢ last week"
    assert reason_text(0.004) == "Wholesale gas was steady last week"


def test_backtest_short_history_gives_no_advice():
    retail, w = synthetic(n=30, noise=0.003)
    res = backtest(retail, w)
    assert res["beats_no_change"] is False
    assert res["of"] == 0
