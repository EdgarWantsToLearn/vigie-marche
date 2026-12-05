"""
Couche d'acquisition des données (Data Ingestion).
Source principale : yfinance (gratuit, sans clé API).
"""

import logging
import re
import streamlit as st
import yfinance as yf
import pandas as pd
from datetime import datetime
import config

logger = logging.getLogger(__name__)

# Last known good FX rates — survives a single failed refresh within the session
_fx_cache: dict[str, float] = {}

# Caractères autorisés dans un ticker : lettres, chiffres, point, tiret, caret (BRK^A), slash
_TICKER_RE = re.compile(r"^[A-Z0-9.\-\^/]{1,20}$")

# Mots-clés SQL/injection à rejeter (insensible à la casse avant uppercasing)
_SQL_KEYWORDS = re.compile(
    r"\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|TRUNCATE|EXEC|UNION|OR|AND)\b"
    r"|--|;|/\*|'|\"",
    re.IGNORECASE,
)


def sanitize_ticker(raw: str) -> str:
    """
    Nettoie et valide une saisie utilisateur avant de la passer à yfinance.

    Règles :
    - Strip des espaces en début/fin, conversion en majuscules.
    - Longueur max 20 caractères.
    - Aucun espace interne.
    - Uniquement les caractères autorisés : lettres, chiffres, . - ^ /
      (couvre les suffixes internationaux : MC.PA, BRK-B, BRK^A, etc.)
    - Rejet des motifs SQL / injection.

    Retourne le ticker nettoyé, ou "" si la saisie est invalide.
    """
    if not raw:
        return ""
    cleaned = raw.strip().upper()
    if not cleaned:
        return ""
    if len(cleaned) > 20:
        logger.warning("[fetcher] sanitize_ticker: saisie trop longue (%d car.) rejetée.", len(cleaned))
        return ""
    if " " in cleaned:
        logger.warning("[fetcher] sanitize_ticker: espace détecté dans '%s' — rejeté.", cleaned)
        return ""
    if _SQL_KEYWORDS.search(cleaned):
        logger.warning("[fetcher] sanitize_ticker: motif SQL/injection détecté dans '%s' — rejeté.", cleaned)
        return ""
    if not _TICKER_RE.match(cleaned):
        logger.warning("[fetcher] sanitize_ticker: caractère interdit dans '%s' — rejeté.", cleaned)
        return ""
    return cleaned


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
        logger.error("[fetcher] Erreur OHLCV pour %s: %s", ticker, e)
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
            "quote_currency": info.get("currency"),
            "exchange":       info.get("exchange", "N/A"),
            "market_cap":     info.get("marketCap", None),
            "pe_ratio":       info.get("trailingPE", None),
            "dividend_yield": info.get("dividendYield", None),
            "52w_high":       info.get("fiftyTwoWeekHigh", None),
            "52w_low":        info.get("fiftyTwoWeekLow", None),
        }
    except Exception as e:
        logger.error("[fetcher] Erreur info %s: %s", ticker, e)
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
        logger.error("[fetcher] Erreur news %s: %s", ticker, e)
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
    En cas d'échec, retourne le dernier taux connu s'il existe,
    sinon 1.0 en loggant un avertissement.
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
            rate = float(data["Close"].iloc[-1])
            _fx_cache[from_currency] = rate
            return rate
        logger.warning(
            "[fetcher] FX: données vides pour %s/USD — utilisation du taux de secours.",
            from_currency,
        )
    except Exception as e:
        logger.warning(
            "[fetcher] FX: erreur lors de la récupération de %s/USD: %s",
            from_currency, e,
        )
    if from_currency in _fx_cache:
        logger.warning(
            "[fetcher] FX: utilisation du dernier taux connu pour %s/USD = %.6f",
            from_currency, _fx_cache[from_currency],
        )
        return _fx_cache[from_currency]
    logger.warning(
        "[fetcher] FX: aucun taux connu pour %s/USD — fallback 1.0 (prix affiché en devise native).",
        from_currency,
    )
    return 1.0


def to_usd(price: float | None, currency: str) -> float | None:
    """Convertit un prix de sa devise native en USD."""
    if price is None:
        return None
    return price * get_fx_rate(currency or "USD")
