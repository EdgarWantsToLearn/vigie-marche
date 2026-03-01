"""
Couche d'acquisition des données (Data Ingestion).
Source principale : yfinance (gratuit, sans clé API).
"""

import streamlit as st
import yfinance as yf
import pandas as pd
from datetime import datetime
import config


@st.cache_data(ttl=300, show_spinner=False)
def get_ohlcv(ticker: str, period: str = "1y", interval: str = "1d") -> pd.DataFrame:
    """
    Récupère les données OHLCV pour un ticker donné.
    Cache de 5 minutes pour éviter les appels répétés.
    """
    try:
        data = yf.download(ticker, period=period, interval=interval, progress=False)
        if data.empty:
            return pd.DataFrame()
        # Aplatir les colonnes si multi-index (yfinance >= 0.2.x)
        if isinstance(data.columns, pd.MultiIndex):
            data.columns = data.columns.get_level_values(0)
        data.index = pd.to_datetime(data.index)
        return data
    except Exception as e:
        print(f"[fetcher] Erreur pour {ticker}: {e}")
        return pd.DataFrame()


@st.cache_data(ttl=3600, show_spinner=False)
def get_ticker_info(ticker: str) -> dict:
    """
    Récupère les métadonnées d'un ticker (nom, secteur, devise, etc.).
    Cache d'1 heure (données fondamentales stables).
    """
    try:
        t = yf.Ticker(ticker)
        info = t.info
        return {
            "name":           info.get("longName", ticker),
            "sector":         info.get("sector", "N/A"),
            "currency":       info.get("currency", "EUR"),
            "exchange":       info.get("exchange", "N/A"),
            "market_cap":     info.get("marketCap", None),
            "pe_ratio":       info.get("trailingPE", None),
            "dividend_yield": info.get("dividendYield", None),
            "52w_high":       info.get("fiftyTwoWeekHigh", None),
            "52w_low":        info.get("fiftyTwoWeekLow", None),
        }
    except Exception as e:
        print(f"[fetcher] Erreur info {ticker}: {e}")
        return {"name": ticker}


@st.cache_data(ttl=900, show_spinner=False)
def get_news(ticker: str, max_items: int = 10) -> list[dict]:
    """
    Récupère les dernières actualités liées à un ticker via yfinance.
    Cache de 15 minutes.
    Compatible avec yfinance v1.x (structure 'content' imbriquée).
    """
    try:
        t = yf.Ticker(ticker)
        news = t.news or []
        result = []
        for item in news[:max_items]:
            content   = item.get("content", item)
            title     = content.get("title", "")
            if not title:
                continue
            provider  = content.get("provider", {})
            publisher = provider.get("displayName", "") if isinstance(provider, dict) else ""
            canonical = content.get("canonicalUrl", {})
            link      = canonical.get("url", "") if isinstance(canonical, dict) else ""
            pub_date  = content.get("pubDate") or content.get("displayTime", "")
            try:
                published_at = datetime.fromisoformat(pub_date.replace("Z", "+00:00"))
            except Exception:
                published_at = datetime.now()
            result.append({
                "title":        title,
                "publisher":    publisher,
                "link":         link,
                "published_at": published_at,
            })
        return result
    except Exception as e:
        print(f"[fetcher] Erreur news {ticker}: {e}")
        return []


@st.cache_data(ttl=3600, show_spinner=False)
def validate_ticker(ticker: str) -> bool:
    """Vérifie qu'un ticker existe et retourne des données valides."""
    df = get_ohlcv(ticker, period="5d")
    return not df.empty


@st.cache_data(ttl=3600, show_spinner=False)
def get_fx_rate(from_currency: str) -> float:
    """
    Taux de change from_currency → USD, mis en cache 1 heure.
    Gère GBp (pence sterling = GBP / 100).
    """
    from_currency = (from_currency or "USD").strip()
    if from_currency == "USD":
        return 1.0
    if from_currency == "GBp":          # Actions UK cotées en pence
        return get_fx_rate("GBP") / 100
    try:
        pair = f"{from_currency}USD=X"
        data = yf.download(pair, period="2d", interval="1d", progress=False)
        if isinstance(data.columns, pd.MultiIndex):
            data.columns = data.columns.get_level_values(0)
        if not data.empty:
            return float(data["Close"].iloc[-1])
    except Exception as e:
        print(f"[fetcher] FX rate error {from_currency}/USD: {e}")
    return 1.0


def to_usd(price: float | None, currency: str) -> float | None:
    """Convertit un prix de sa devise native en USD."""
    if price is None:
        return None
    return price * get_fx_rate(currency or "USD")
