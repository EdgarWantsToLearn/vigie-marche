"""
Moteur d'analyse technique.
Calcule les indicateurs classiques sur un DataFrame OHLCV.
"""

import pandas as pd


def add_indicators(df: pd.DataFrame) -> pd.DataFrame:
    """
    Ajoute les indicateurs techniques standards au DataFrame.
    Retourne le DataFrame enrichi.
    """
    if df.empty or len(df) < 20:
        return df

    import pandas_ta as ta

    df = df.copy()

    # Moyennes mobiles
    df["SMA_20"] = ta.sma(df["Close"], length=20)
    df["SMA_50"] = ta.sma(df["Close"], length=50)
    df["EMA_20"] = ta.ema(df["Close"], length=20)

    # RSI (Relative Strength Index)
    df["RSI"] = ta.rsi(df["Close"], length=14)

    # Bandes de Bollinger (noms de colonnes dynamiques selon la version de pandas-ta)
    bb = ta.bbands(df["Close"], length=20, std=2)
    if bb is not None:
        upper_col  = next((c for c in bb.columns if c.startswith("BBU_")), None)
        middle_col = next((c for c in bb.columns if c.startswith("BBM_")), None)
        lower_col  = next((c for c in bb.columns if c.startswith("BBL_")), None)
        if upper_col:
            df["BB_upper"]  = bb[upper_col]
            df["BB_middle"] = bb[middle_col]
            df["BB_lower"]  = bb[lower_col]

    # MACD
    macd = ta.macd(df["Close"])
    if macd is not None:
        df["MACD"] = macd["MACD_12_26_9"]
        df["MACD_signal"] = macd["MACDs_12_26_9"]
        df["MACD_hist"] = macd["MACDh_12_26_9"]

    return df


def get_signal(df: pd.DataFrame) -> dict:
    """
    Génère un signal global (achat / neutre / vente) basé sur les indicateurs.
    """
    if df.empty or "RSI" not in df.columns:
        return {"signal": "N/A", "reason": "Données insuffisantes"}

    return score_indicators(df.iloc[-1])


def score_indicators(last: pd.Series) -> dict:
    """Score a single row of available technical indicators."""
    if pd.isna(last.get("RSI")):
        return {"signal": "N/A", "reason": "Données insuffisantes"}
    signals = []

    # Signal RSI
    rsi = last.get("RSI")
    if rsi is not None:
        if rsi < 30:
            signals.append(("buy", f"RSI survendu ({rsi:.1f})"))
        elif rsi > 70:
            signals.append(("sell", f"RSI suracheté ({rsi:.1f})"))

    # Signal croisement SMA
    sma20 = last.get("SMA_20")
    sma50 = last.get("SMA_50")
    close = last.get("Close")
    if pd.notna(sma20) and pd.notna(sma50):
        if sma20 > sma50:
            signals.append(("buy", "SMA20 au-dessus de SMA50 (tendance haussière)"))
        else:
            signals.append(("sell", "SMA20 sous SMA50 (tendance baissière)"))

    # Signal Bollinger
    bb_upper = last.get("BB_upper")
    bb_lower = last.get("BB_lower")
    if pd.notna(bb_upper) and pd.notna(bb_lower) and pd.notna(close):
        if close > bb_upper:
            signals.append(("sell", "Prix au-dessus de la bande supérieure de Bollinger"))
        elif close < bb_lower:
            signals.append(("buy", "Prix sous la bande inférieure de Bollinger"))

    # Synthèse
    buys = sum(1 for s, _ in signals if s == "buy")
    sells = sum(1 for s, _ in signals if s == "sell")

    if buys > sells:
        overall = "Achat"
    elif sells > buys:
        overall = "Vente"
    else:
        overall = "Neutre"

    return {
        "signal": overall,
        "details": [reason for _, reason in signals],
    }
