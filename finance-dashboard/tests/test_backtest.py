"""Tests unitaires pour analysis/backtest.py (simulate_trades + compute_metrics)."""

import numpy as np
import pandas as pd
import pytest

from analysis.backtest import simulate_trades, compute_metrics


# ─────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────

def _make_df(n: int = 60, start_price: float = 100.0, trend: float = 0.0) -> pd.DataFrame:
    """DataFrame OHLCV synthétique avec prix déterministe."""
    dates  = pd.date_range("2024-01-01", periods=n, freq="B")
    close  = pd.Series(
        [start_price + trend * i for i in range(n)], index=dates
    )
    return pd.DataFrame({
        "Open":   close * 0.99,
        "High":   close * 1.01,
        "Low":    close * 0.98,
        "Close":  close,
        "Volume": 1_000_000,
    })


def _signals(df: pd.DataFrame, buys: list[int], sells: list[int]) -> pd.Series:
    """Génère une Series de signaux avec des indices d'achat/vente explicites."""
    s = pd.Series(0, index=df.index)
    for i in buys:
        s.iloc[i] = 1
    for i in sells:
        s.iloc[i] = -1
    return s


# ─────────────────────────────────────────────
# simulate_trades
# ─────────────────────────────────────────────

def test_simulate_trades_no_signals():
    """Aucun signal → aucun trade, valeur finale == capital initial."""
    df = _make_df()
    signals = _signals(df, [], [])
    result = simulate_trades(df, signals, initial_capital=10_000.0)

    assert result["trades"].empty
    assert abs(result["final_value"] - 10_000.0) < 1e-6
    assert len(result["equity_curve"]) == len(df)


def test_simulate_trades_single_buy_sell_profitable():
    """Achat à 100, vente à 120 → gain positif, un trade enregistré."""
    df = _make_df(n=50, start_price=100.0, trend=0.5)  # prix croissant
    signals = _signals(df, buys=[5], sells=[25])
    result = simulate_trades(df, signals, initial_capital=10_000.0)

    assert len(result["trades"]) == 1
    trade = result["trades"].iloc[0]
    assert trade["gain_pct"] > 0
    assert result["final_value"] > 10_000.0


def test_simulate_trades_single_buy_sell_loss():
    """Achat à prix élevé, vente à prix bas → perte."""
    df = _make_df(n=50, start_price=100.0, trend=-0.5)  # prix décroissant
    signals = _signals(df, buys=[5], sells=[30])
    result = simulate_trades(df, signals, initial_capital=10_000.0)

    assert len(result["trades"]) == 1
    assert result["trades"].iloc[0]["gain_pct"] < 0
    assert result["final_value"] < 10_000.0


def test_simulate_trades_force_close_at_end():
    """Achat sans signal de vente → position fermée en fin de période."""
    df = _make_df(n=50, start_price=100.0, trend=1.0)
    signals = _signals(df, buys=[40], sells=[])   # achat tard, pas de vente
    result = simulate_trades(df, signals, initial_capital=10_000.0)

    assert len(result["trades"]) == 1
    trade = result["trades"].iloc[0]
    assert trade["date_sortie"] == df.index[-1]
    assert trade["prix_sortie"] is not None


def test_simulate_trades_ignores_second_buy_while_in_position():
    """Un deuxième signal d'achat quand déjà en position doit être ignoré."""
    df = _make_df(n=60, start_price=100.0)
    signals = _signals(df, buys=[5, 15], sells=[40])
    result = simulate_trades(df, signals, initial_capital=10_000.0)

    assert len(result["trades"]) == 1


def test_simulate_trades_equity_curve_length():
    """La courbe d'équité a autant de points que le DataFrame."""
    df = _make_df(n=40)
    signals = _signals(df, buys=[5], sells=[20])
    result = simulate_trades(df, signals)
    assert len(result["equity_curve"]) == len(df)


# ─────────────────────────────────────────────
# compute_metrics
# ─────────────────────────────────────────────

def _result_from_equity(values: list[float], initial: float = 10_000.0) -> dict:
    """Construit un dict résultat minimal pour compute_metrics."""
    dates = pd.date_range("2024-01-01", periods=len(values), freq="B")
    equity = pd.Series(values, index=dates)
    return {
        "equity_curve":    equity,
        "trades":          pd.DataFrame(),
        "final_value":     equity.iloc[-1],
        "initial_capital": initial,
    }


def test_compute_metrics_keys():
    """Le dict retourné contient toutes les clés attendues."""
    result = _result_from_equity([10_000.0] * 30)
    metrics = compute_metrics(result)
    expected_keys = {
        "total_return_pct", "max_drawdown", "sharpe_ratio",
        "nb_trades", "win_rate", "avg_gain_pct", "final_value", "bh_return_pct",
    }
    assert expected_keys.issubset(metrics.keys())


def test_compute_metrics_flat_equity_zero_return():
    """Courbe plate → rendement total = 0, Sharpe = 0."""
    result = _result_from_equity([10_000.0] * 50)
    metrics = compute_metrics(result)
    assert metrics["total_return_pct"] == 0.0
    assert metrics["sharpe_ratio"] == 0.0
    assert metrics["max_drawdown"] == 0.0


def test_compute_metrics_positive_return():
    """Courbe haussière → rendement positif."""
    values = [10_000.0 + i * 100 for i in range(50)]
    result = _result_from_equity(values)
    metrics = compute_metrics(result)
    assert metrics["total_return_pct"] > 0
    assert metrics["final_value"] > 10_000.0


def test_compute_metrics_max_drawdown_negative():
    """Après un pic suivi d'une baisse, max_drawdown doit être négatif."""
    # Monte de 10k à 15k puis redescend à 12k
    up   = [10_000.0 + i * 100 for i in range(50)]
    down = [15_000.0 - i * 60  for i in range(1, 51)]
    result = _result_from_equity(up + down)
    metrics = compute_metrics(result)
    assert metrics["max_drawdown"] < 0


def test_compute_metrics_win_rate_with_trades():
    """win_rate calculé correctement sur des trades avec gain_pct."""
    dates = pd.date_range("2024-01-01", periods=4, freq="B")
    trades = pd.DataFrame({
        "date_entree":  dates[:4],
        "prix_entree":  [100.0] * 4,
        "date_sortie":  dates[:4],
        "prix_sortie":  [110.0, 90.0, 105.0, 95.0],
        "gain_pct":     [10.0, -10.0, 5.0, -5.0],   # 2 gagnants, 2 perdants
    })
    equity_dates = pd.date_range("2024-01-01", periods=20, freq="B")
    result = {
        "equity_curve":    pd.Series([10_000.0] * 20, index=equity_dates),
        "trades":          trades,
        "final_value":     10_000.0,
        "initial_capital": 10_000.0,
    }
    metrics = compute_metrics(result)
    assert abs(metrics["win_rate"] - 50.0) < 1e-6
    assert metrics["nb_trades"] == 4
