"""Taux Yahoo Finance pour la valorisation en euros du portefeuille."""

import logging
from datetime import date, timedelta

import streamlit as st
import yfinance as yf

from analysis.portfolio import currency_code, positive

logger = logging.getLogger(__name__)
FX_LOOKBACK_DAYS = 7


@st.cache_data(ttl=3600, show_spinner=False)
def _rate_to_eur(currency: str, day: date | None) -> float | None:
    # Yahoo peut publier la paire dans un seul sens selon la devise.
    end_day = day or date.today()
    for pair, inverse in ((f"{currency}EUR=X", False), (f"EUR{currency}=X", True)):
        try:
            history = yf.Ticker(pair).history(
                start=(end_day - timedelta(days=FX_LOOKBACK_DAYS)).isoformat(),
                end=(end_day + timedelta(days=1)).isoformat(),
                timeout=5,
            )
            if history.empty:
                continue
            closes = history.sort_index()["Close"]
            for timestamp, value in reversed(list(closes.items())):
                if 0 <= (end_day - timestamp.date()).days <= FX_LOOKBACK_DAYS and positive(value):
                    return 1 / float(value) if inverse else float(value)
        except Exception as error:
            logger.warning("Taux FX indisponible pour %s: %s", pair, error)
    return None


def rate_to_eur(currency: str, day: date | None = None) -> float | None:
    currency = currency_code(currency)
    if currency is None or (day is not None and day > date.today()):
        return None
    if currency == "EUR":
        return 1.0
    if currency == "GBp":
        sterling = _rate_to_eur("GBP", day)
        return sterling / 100 if sterling is not None else None
    return _rate_to_eur(currency, day)
