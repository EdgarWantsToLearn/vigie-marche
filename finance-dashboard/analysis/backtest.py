"""
Moteur de backtesting — simule des stratégies sur données historiques.
Stratégies disponibles : RSI, SMA Crossover, Bollinger Bands.
"""

import pandas as pd
import numpy as np
from analysis.technical import add_indicators


# ─────────────────────────────────────────────
# Stratégies
# ─────────────────────────────────────────────

def strategy_rsi(df: pd.DataFrame, buy_threshold: int = 30, sell_threshold: int = 70) -> pd.Series:
    """
    Achat quand RSI < buy_threshold, vente quand RSI > sell_threshold.
    Retourne une Série de signaux : 1 = achat, -1 = vente, 0 = hold.
    """
    signals = pd.Series(0, index=df.index)
    signals[df["RSI"] < buy_threshold] = 1
    signals[df["RSI"] > sell_threshold] = -1
    return signals


def strategy_sma_cross(df: pd.DataFrame) -> pd.Series:
    """
    Achat quand SMA20 croise SMA50 à la hausse, vente à la baisse.
    """
    signals = pd.Series(0, index=df.index)
    cross_up   = (df["SMA_20"] > df["SMA_50"]) & (df["SMA_20"].shift(1) <= df["SMA_50"].shift(1))
    cross_down = (df["SMA_20"] < df["SMA_50"]) & (df["SMA_20"].shift(1) >= df["SMA_50"].shift(1))
    signals[cross_up]   = 1
    signals[cross_down] = -1
    return signals


def strategy_bollinger(df: pd.DataFrame) -> pd.Series:
    """
    Achat quand le prix touche la bande inférieure, vente quand il touche la bande supérieure.
    """
    signals = pd.Series(0, index=df.index)
    signals[df["Close"] <= df["BB_lower"]] = 1
    signals[df["Close"] >= df["BB_upper"]] = -1
    return signals


STRATEGIES = {
    "RSI (sur-vendu/sur-acheté)": strategy_rsi,
    "Croisement SMA 20/50":       strategy_sma_cross,
    "Bandes de Bollinger":        strategy_bollinger,
}


# ─────────────────────────────────────────────
# Simulation des trades
# ─────────────────────────────────────────────

def simulate_trades(df: pd.DataFrame, signals: pd.Series, initial_capital: float = 10_000.0) -> dict:
    """
    Simule les achats/ventes sur l'historique de prix.

    Règles :
    - Achat au prix de clôture du jour signal, position entière (pas de levier).
    - Vente complète à la clôture suivante du signal -1.
    - Une seule position ouverte à la fois.
    - Frais de courtage : 0 % (simplifié).

    Retourne un dict avec equity_curve, trades, et métriques.
    """
    capital     = initial_capital
    position    = 0.0          # nb d'actions détenues
    entry_price = 0.0
    equity      = []
    trades      = []
    in_position = False

    prices = df["Close"].values
    dates  = df.index

    for i, (date, sig) in enumerate(zip(dates, signals)):
        price = prices[i]

        if sig == 1 and not in_position:
            # Achat
            position    = capital / price
            entry_price = price
            capital     = 0.0
            in_position = True
            trades.append({"date_entree": date, "prix_entree": entry_price, "date_sortie": None, "prix_sortie": None, "gain_pct": None})

        elif sig == -1 and in_position:
            # Vente
            capital     = position * price
            gain_pct    = (price - entry_price) / entry_price * 100
            in_position = False
            position    = 0.0
            trades[-1].update({"date_sortie": date, "prix_sortie": price, "gain_pct": gain_pct})

        # Valeur totale du portefeuille
        portfolio_value = capital + position * price
        equity.append(portfolio_value)

    # Clôture forcée en fin de période si position ouverte
    if in_position and trades:
        last_price = prices[-1]
        capital    = position * last_price
        gain_pct   = (last_price - entry_price) / entry_price * 100
        trades[-1].update({"date_sortie": dates[-1], "prix_sortie": last_price, "gain_pct": gain_pct})
        equity[-1] = capital

    equity_series = pd.Series(equity, index=dates)

    return {
        "equity_curve": equity_series,
        "trades":       pd.DataFrame(trades) if trades else pd.DataFrame(),
        "final_value":  equity_series.iloc[-1] if len(equity_series) else initial_capital,
        "initial_capital": initial_capital,
    }


# ─────────────────────────────────────────────
# Métriques de performance
# ─────────────────────────────────────────────

def compute_metrics(result: dict) -> dict:
    equity   = result["equity_curve"]
    trades   = result["trades"]
    initial  = result["initial_capital"]
    final    = result["final_value"]

    # Rendement total
    total_return_pct = (final - initial) / initial * 100

    # Buy & Hold (comparaison)
    bh_return_pct = (equity.iloc[-1] / equity.iloc[0] - 1) * 100 if len(equity) > 1 else 0

    # Drawdown maximum
    rolling_max  = equity.cummax()
    drawdown     = (equity - rolling_max) / rolling_max * 100
    max_drawdown = drawdown.min()

    # Sharpe ratio (annualisé, 252 jours de trading)
    daily_returns = equity.pct_change().dropna()
    if daily_returns.std() > 0:
        sharpe = (daily_returns.mean() / daily_returns.std()) * np.sqrt(252)
    else:
        sharpe = 0.0

    # Stats sur les trades
    nb_trades  = len(trades)
    if nb_trades > 0 and "gain_pct" in trades.columns:
        closed = trades.dropna(subset=["gain_pct"])
        nb_win    = (closed["gain_pct"] > 0).sum()
        win_rate  = nb_win / len(closed) * 100 if len(closed) else 0
        avg_gain  = closed["gain_pct"].mean()
    else:
        win_rate = avg_gain = 0
        nb_win   = 0

    return {
        "total_return_pct": round(total_return_pct, 2),
        "max_drawdown":     round(max_drawdown, 2),
        "sharpe_ratio":     round(sharpe, 2),
        "nb_trades":        nb_trades,
        "win_rate":         round(win_rate, 1),
        "avg_gain_pct":     round(avg_gain, 2) if nb_trades else 0,
        "final_value":      round(final, 2),
        "bh_return_pct":    round(bh_return_pct, 2),
    }


# ─────────────────────────────────────────────
# Point d'entrée principal
# ─────────────────────────────────────────────

def run_backtest(df_raw: pd.DataFrame, strategy_name: str, initial_capital: float = 10_000.0, **kwargs) -> dict:
    """
    Exécute un backtest complet.

    Args:
        df_raw:           DataFrame OHLCV brut
        strategy_name:    Clé dans STRATEGIES
        initial_capital:  Capital de départ en €/$
        **kwargs:         Paramètres optionnels passés à la stratégie (ex: buy_threshold=25)

    Returns:
        dict avec equity_curve, trades, métriques, et df avec indicateurs.
    """
    if df_raw.empty:
        return {}

    df = add_indicators(df_raw.copy())

    strategy_fn = STRATEGIES.get(strategy_name)
    if strategy_fn is None:
        raise ValueError(f"Stratégie inconnue : {strategy_name}")

    signals = strategy_fn(df, **kwargs)
    result  = simulate_trades(df, signals, initial_capital)
    metrics = compute_metrics(result)

    return {
        **result,
        "metrics":  metrics,
        "signals":  signals,
        "df":       df,
    }
