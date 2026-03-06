"""Tests unitaires pour analysis/options.py (Black-Scholes + volatilité implicite)."""

import math
import pytest
from analysis.options import bs_price, implied_vol


# ─────────────────────────────────────────────
# Paramètres de référence
# ─────────────────────────────────────────────
S, K, T, r, sigma = 100.0, 100.0, 1.0, 0.05, 0.20  # ATM, 1 an, 5%, 20%


# ─────────────────────────────────────────────
# bs_price
# ─────────────────────────────────────────────

def test_bs_call_put_parity():
    """Put-call parity : C - P = S - K·e^(-rT)."""
    call_price, *_ = bs_price(S, K, T, r, sigma, "call")
    put_price,  *_ = bs_price(S, K, T, r, sigma, "put")
    lhs = call_price - put_price
    rhs = S - K * math.exp(-r * T)
    assert abs(lhs - rhs) < 1e-8


def test_bs_intrinsic_at_expiry_itm_call():
    """T=0, ITM call → intrinsic value, delta=1, autres Greeks = 0."""
    price, delta, gamma, theta, vega, rho = bs_price(110.0, 100.0, 0.0, 0.05, 0.20, "call")
    assert abs(price - 10.0) < 1e-10
    assert delta == 1.0
    assert gamma == theta == vega == rho == 0.0


def test_bs_intrinsic_at_expiry_otm_call():
    """T=0, OTM call → 0, delta=0."""
    price, delta, *_ = bs_price(90.0, 100.0, 0.0, 0.05, 0.20, "call")
    assert price == 0.0
    assert delta == 0.0


def test_bs_intrinsic_at_expiry_itm_put():
    """T=0, ITM put → intrinsic value."""
    price, *_ = bs_price(90.0, 100.0, 0.0, 0.05, 0.20, "put")
    assert abs(price - 10.0) < 1e-10


def test_bs_greeks_signs_call():
    """Call : delta ∈ (0,1), gamma > 0, vega > 0."""
    _, delta, gamma, _, vega, _ = bs_price(S, K, T, r, sigma, "call")
    assert 0 < delta < 1
    assert gamma > 0
    assert vega > 0


def test_bs_greeks_signs_put():
    """Put : delta ∈ (-1,0), gamma > 0, vega > 0."""
    _, delta, gamma, _, vega, _ = bs_price(S, K, T, r, sigma, "put")
    assert -1 < delta < 0
    assert gamma > 0
    assert vega > 0


def test_bs_call_positive():
    """Le prix d'un call doit toujours être positif."""
    price, *_ = bs_price(S, K, T, r, sigma, "call")
    assert price > 0


def test_bs_zero_sigma_returns_intrinsic():
    """sigma=0 → valeur intrinsèque."""
    price, *_ = bs_price(110.0, 100.0, 1.0, 0.05, 0.0, "call")
    assert abs(price - max(110.0 - 100.0, 0)) < 1e-10


# ─────────────────────────────────────────────
# implied_vol
# ─────────────────────────────────────────────

def test_implied_vol_roundtrip_call():
    """Calculer un call à σ=0.20, retrouver σ via implied_vol."""
    market_price, *_ = bs_price(S, K, T, r, 0.20, "call")
    iv = implied_vol(market_price, S, K, T, r, "call")
    assert iv is not None
    assert abs(iv - 0.20) < 1e-5


def test_implied_vol_roundtrip_put():
    """Roundtrip pour un put."""
    market_price, *_ = bs_price(S, K, T, r, 0.30, "put")
    iv = implied_vol(market_price, S, K, T, r, "put")
    assert iv is not None
    assert abs(iv - 0.30) < 1e-5


def test_implied_vol_below_lower_bound_returns_none():
    """Prix inférieur à la borne inférieure d'arbitrage → None."""
    disc = math.exp(-r * T)
    lower_bound = max(0.0, S - K * disc)  # borne call
    iv = implied_vol(lower_bound * 0.5, S, K, T, r, "call")
    assert iv is None


def test_implied_vol_above_upper_bound_returns_none():
    """Prix supérieur à la borne supérieure → None."""
    iv = implied_vol(S + 1.0, S, K, T, r, "call")  # > S (max value d'un call)
    assert iv is None


def test_implied_vol_positive():
    """La volatilité implicite retournée doit être strictement positive."""
    market_price, *_ = bs_price(S, K, T, r, 0.25, "call")
    iv = implied_vol(market_price, S, K, T, r, "call")
    assert iv is not None and iv > 0
