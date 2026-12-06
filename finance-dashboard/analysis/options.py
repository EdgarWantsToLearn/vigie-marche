"""
Pricer d'options Black-Scholes — implémentation pure stdlib (pas de scipy).
Fonctions extraites de pages/6_Pricer.py pour pouvoir être testées indépendamment.
"""

import math


def _ncdf(x: float) -> float:
    """Cumulative distribution function de la loi normale standard."""
    return 0.5 * math.erfc(-x / math.sqrt(2))


def _npdf(x: float) -> float:
    """Probability density function de la loi normale standard."""
    return math.exp(-0.5 * x * x) / math.sqrt(2 * math.pi)


def ncdf(x: float) -> float:
    """Public wrapper around _ncdf."""
    return _ncdf(x)


def npdf(x: float) -> float:
    """Public wrapper around _npdf."""
    return _npdf(x)


def bs_price(S: float, K: float, T: float, r: float, sigma: float, kind: str = "call"):
    """
    Prix Black-Scholes et Greeks pour un call ou put européen.
    Retourne : (price, delta, gamma, theta, vega, rho)
    """
    if T <= 0 or sigma <= 0:
        intrinsic = max(S - K, 0) if kind == "call" else max(K - S, 0)
        return intrinsic, (1.0 if intrinsic > 0 else 0.0), 0.0, 0.0, 0.0, 0.0

    sqrtT = math.sqrt(T)
    d1 = (math.log(S / K) + (r + 0.5 * sigma ** 2) * T) / (sigma * sqrtT)
    d2 = d1 - sigma * sqrtT
    disc = math.exp(-r * T)

    if kind == "call":
        price = S * _ncdf(d1) - K * disc * _ncdf(d2)
        delta = _ncdf(d1)
        rho   = K * T * disc * _ncdf(d2) / 100
    else:
        price = K * disc * _ncdf(-d2) - S * _ncdf(-d1)
        delta = _ncdf(d1) - 1
        rho   = -K * T * disc * _ncdf(-d2) / 100

    gamma = _npdf(d1) / (S * sigma * sqrtT)
    theta = (
        -(S * _npdf(d1) * sigma) / (2 * sqrtT)
        - r * K * disc * (_ncdf(d2) if kind == "call" else -_ncdf(-d2))
    ) / 365
    vega = S * _npdf(d1) * sqrtT / 100

    return price, delta, gamma, theta, vega, rho


def implied_vol(
    market_price: float, S: float, K: float, T: float, r: float,
    kind: str = "call", tol: float = 1e-6, max_iter: int = 300
) -> float | None:
    """
    Calcule la volatilité implicite par Newton-Raphson.
    - On cherche σ tel que BS(S, K, T, r, σ, kind) = market_price.
    - Dérivée utilisée : vega = dBS/dσ = S × ϕ(d1) × √T
    - Retourne None si pas de solution (prix hors bornes d'arbitrage).
    """
    # Borne inférieure d'arbitrage
    disc = math.exp(-r * T)
    lower = max(0.0, S - K * disc) if kind == "call" else max(0.0, K * disc - S)
    upper = S if kind == "call" else K * disc
    if market_price <= lower or market_price >= upper:
        return None

    sigma = 0.25  # estimation initiale : 25 %
    for _ in range(max_iter):
        price, _, _, _, vega_scaled, _ = bs_price(S, K, T, r, sigma, kind)
        vega_actual = vega_scaled * 100          # dBS/dσ (σ en fraction, ex: 0.25)
        diff = price - market_price
        if abs(diff) < tol:
            return sigma
        if abs(vega_actual) < 1e-15:
            break
        sigma -= diff / vega_actual
        sigma  = max(1e-7, min(sigma, 5.0))      # borne [~0%, 500%]
    return sigma if sigma > 0 else None
