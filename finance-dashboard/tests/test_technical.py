"""Tests unitaires pour analysis/technical.py (add_indicators + get_signal)."""

import numpy as np
import pandas as pd
import pytest

from analysis.technical import add_indicators, get_signal


# ─────────────────────────────────────────────
# Helper
# ─────────────────────────────────────────────

def _make_ohlcv(n: int = 60, start: float = 100.0, trend: float = 0.2) -> pd.DataFrame:
    """DataFrame OHLCV synthétique déterministe avec n lignes."""
    dates = pd.date_range("2023-01-01", periods=n, freq="B")
    close = pd.Series([start + trend * i for i in range(n)], index=dates)
    return pd.DataFrame({
        "Open":   close * 0.99,
        "High":   close * 1.02,
        "Low":    close * 0.97,
        "Close":  close,
        "Volume": 500_000,
    })


# ─────────────────────────────────────────────
# add_indicators
# ─────────────────────────────────────────────

def test_add_indicators_returns_dataframe():
    df = _make_ohlcv()
    result = add_indicators(df)
    assert isinstance(result, pd.DataFrame)


def test_add_indicators_expected_columns():
    """Toutes les colonnes d'indicateurs attendues sont présentes."""
    df = _make_ohlcv(n=60)
    result = add_indicators(df)
    for col in ("SMA_20", "SMA_50", "EMA_20", "RSI", "BB_upper", "BB_lower", "MACD"):
        assert col in result.columns, f"Colonne manquante : {col}"


def test_add_indicators_does_not_mutate_input():
    """L'entrée ne doit pas être modifiée."""
    df = _make_ohlcv()
    original_cols = set(df.columns)
    add_indicators(df)
    assert set(df.columns) == original_cols


def test_add_indicators_preserves_row_count():
    """Le nombre de lignes ne doit pas changer."""
    df = _make_ohlcv(n=60)
    result = add_indicators(df)
    assert len(result) == len(df)


def test_add_indicators_empty_df_passthrough():
    """DataFrame vide → retourné tel quel sans erreur."""
    empty = pd.DataFrame()
    result = add_indicators(empty)
    assert result.empty


def test_add_indicators_too_short_passthrough():
    """Moins de 20 lignes → retourné sans indicateurs (règle interne)."""
    df = _make_ohlcv(n=10)
    result = add_indicators(df)
    assert "SMA_20" not in result.columns


def test_add_indicators_sma20_values():
    """SMA_20 à la ligne 19 (index 0-based) doit être la moyenne des 20 premières clôtures."""
    df = _make_ohlcv(n=60, start=100.0, trend=1.0)
    result = add_indicators(df)
    expected = df["Close"].iloc[:20].mean()
    assert abs(result["SMA_20"].iloc[19] - expected) < 1e-6


# ─────────────────────────────────────────────
# get_signal
# ─────────────────────────────────────────────

def test_get_signal_valid_signal_value():
    """Le signal global doit être l'une des trois valeurs attendues."""
    df = add_indicators(_make_ohlcv(n=60))
    result = get_signal(df)
    assert result["signal"] in {"Achat", "Neutre", "Vente"}


def test_get_signal_returns_details_list():
    """get_signal retourne un dict avec une clé 'details' de type list."""
    df = add_indicators(_make_ohlcv(n=60))
    result = get_signal(df)
    assert "details" in result
    assert isinstance(result["details"], list)


def test_get_signal_insufficient_data():
    """DataFrame vide ou sans RSI → signal N/A."""
    result = get_signal(pd.DataFrame())
    assert result["signal"] == "N/A"


def test_get_signal_rsi_oversold_triggers_buy():
    """RSI < 30 sur la dernière ligne → au moins un détail 'survendu'."""
    df = add_indicators(_make_ohlcv(n=60))
    df.loc[df.index[-1], "RSI"] = 20.0
    result = get_signal(df)
    assert any("survendu" in d.lower() or "RSI" in d for d in result["details"])


def test_get_signal_rsi_overbought_triggers_sell():
    """RSI > 70 sur la dernière ligne → au moins un détail 'suracheté'."""
    df = add_indicators(_make_ohlcv(n=60))
    df.loc[df.index[-1], "RSI"] = 80.0
    result = get_signal(df)
    assert any("suracheté" in d.lower() or "RSI" in d for d in result["details"])


def test_get_signal_sma_bullish():
    """SMA20 > SMA50 → signal haussier dans les détails."""
    df = add_indicators(_make_ohlcv(n=60))
    df.loc[df.index[-1], "SMA_20"] = 120.0
    df.loc[df.index[-1], "SMA_50"] = 100.0
    result = get_signal(df)
    assert any("haussière" in d or "SMA20" in d for d in result["details"])
