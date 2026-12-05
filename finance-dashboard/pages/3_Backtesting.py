"""
Page Backtesting — Simulez des stratégies sur l'historique des prix.
"""

import streamlit as st
import plotly.graph_objects as go
from plotly.subplots import make_subplots
import pandas as pd

from data import fetcher
from analysis.backtest import run_backtest, STRATEGIES
from components.export import df_to_csv_bytes, backtest_to_pdf
from components import ticker_picker
import config

st.set_page_config(page_title="Backtesting", page_icon="⏪", layout="wide")

st.title("⏪ Backtesting")
st.caption("Simulez des stratégies de trading sur l'historique des prix et mesurez leurs performances.")

# ─────────────────────────────────────────────
# Paramètres (sidebar)
# ─────────────────────────────────────────────
with st.sidebar:
    st.header("Paramètres")

    ticker = ticker_picker.render_ticker_picker(
        key="bt",
        label="Ticker",
        default=st.session_state.get("selected_ticker", config.DEFAULT_TICKERS[0]),
    ) or config.DEFAULT_TICKERS[0]

    period = st.selectbox("Période d'historique", list(config.PERIODS.keys()), index=5)

    strategy_name = st.selectbox("Stratégie", list(STRATEGIES.keys()))

    # Paramètres spécifiques à la stratégie RSI
    rsi_params = {}
    if "RSI" in strategy_name:
        st.markdown("**Seuils RSI**")
        buy_th  = st.slider("Achat si RSI <",  10, 50, 30)
        sell_th = st.slider("Vente si RSI >",  50, 90, 70)
        rsi_params = {"buy_threshold": buy_th, "sell_threshold": sell_th}

    initial_capital = st.number_input(
        "Capital initial (€/$)",
        min_value=100,
        max_value=1_000_000,
        value=10_000,
        step=500,
    )

    run_btn = st.button("▶ Lancer le backtest", type="primary", use_container_width=True)

    st.divider()
    st.caption("⚠️ Outil de simulation uniquement. Les performances passées ne préjugent pas des performances futures.")


# ─────────────────────────────────────────────
# Exécution
# ─────────────────────────────────────────────
if run_btn:
    if not ticker:
        st.warning("Veuillez saisir un ticker.")
        st.stop()

    with st.spinner(f"Téléchargement des données pour {ticker}..."):
        df_raw = fetcher.get_ohlcv(ticker, period=config.PERIODS[period], interval="1d")

    if df_raw.empty:
        st.error(f"Aucune donnée pour **{ticker}**. Vérifiez le symbole.")
        st.stop()

    with st.spinner("Simulation en cours..."):
        result = run_backtest(df_raw, strategy_name, float(initial_capital), **rsi_params)

    if not result:
        st.error("Le backtest n'a pas pu s'exécuter.")
        st.stop()

    metrics = result["metrics"]
    equity  = result["equity_curve"]
    trades  = result["trades"]
    df      = result["df"]

    # ─────────────────────────────────────────────
    # Métriques principales
    # ─────────────────────────────────────────────
    st.subheader(f"Résultats — {ticker} · {strategy_name}")

    ret_color = "normal" if metrics["total_return_pct"] >= 0 else "inverse"
    c1, c2, c3 = st.columns(3)
    c1.metric("Rendement total", f"{metrics['total_return_pct']:+.2f} %", delta_color=ret_color)
    c2.metric("vs Buy & Hold",   f"{metrics['bh_return_pct']:+.2f} %")
    c3.metric("Drawdown max",    f"{metrics['max_drawdown']:.2f} %")

    c4, c5, c6 = st.columns(3)
    c4.metric("Sharpe ratio",    f"{metrics['sharpe_ratio']:.2f}")
    c5.metric("Nbre de trades",  metrics["nb_trades"])
    c6.metric("Win rate",        f"{metrics['win_rate']:.1f} %")

    st.divider()

    # ─────────────────────────────────────────────
    # Graphiques
    # ─────────────────────────────────────────────
    tab1, tab2 = st.tabs(["📈 Courbe de performance", "🕯️ Prix + signaux"])

    with tab1:
        # Equity curve vs Buy & Hold
        bh_equity = (df["Close"] / df["Close"].iloc[0]) * initial_capital

        fig = go.Figure()
        fig.add_trace(go.Scatter(
            x=equity.index, y=equity.values,
            mode="lines", name="Stratégie",
            line=dict(color="#26c6da", width=2),
        ))
        fig.add_trace(go.Scatter(
            x=bh_equity.index, y=bh_equity.values,
            mode="lines", name="Buy & Hold",
            line=dict(color="#ef9a9a", width=2, dash="dash"),
        ))
        fig.add_hline(y=initial_capital, line_dash="dot", line_color="gray", opacity=0.5)
        fig.update_layout(
            template="plotly_dark",
            title="Évolution du portefeuille",
            yaxis_title="Valeur (€/$)",
            height=420,
            legend=dict(orientation="h", yanchor="bottom", y=1.02),
        )
        st.plotly_chart(fig, use_container_width=True)

    with tab2:
        # Candlestick + marqueurs trades
        signals = result["signals"]
        buy_dates  = signals[signals == 1].index
        sell_dates = signals[signals == -1].index

        fig2 = make_subplots(
            rows=2, cols=1,
            shared_xaxes=True,
            row_heights=[0.75, 0.25],
            vertical_spacing=0.03,
        )

        # Bougies
        fig2.add_trace(go.Candlestick(
            x=df.index, open=df["Open"], high=df["High"],
            low=df["Low"], close=df["Close"],
            increasing_line_color="#26a69a", decreasing_line_color="#ef5350",
            name="Prix",
        ), row=1, col=1)

        # SMA
        fig2.add_trace(go.Scatter(x=df.index, y=df["SMA_20"], name="SMA 20",
            line=dict(color="#ffca28", width=1), opacity=0.8), row=1, col=1)
        fig2.add_trace(go.Scatter(x=df.index, y=df["SMA_50"], name="SMA 50",
            line=dict(color="#ab47bc", width=1), opacity=0.8), row=1, col=1)

        # Signaux achat / vente
        if len(buy_dates):
            fig2.add_trace(go.Scatter(
                x=buy_dates,
                y=df.loc[buy_dates, "Low"] * config.BUY_MARKER_OFFSET,
                mode="markers",
                marker=dict(symbol="triangle-up", color="#00e676", size=12),
                name="Achat",
            ), row=1, col=1)
        if len(sell_dates):
            fig2.add_trace(go.Scatter(
                x=sell_dates,
                y=df.loc[sell_dates, "High"] * config.SELL_MARKER_OFFSET,
                mode="markers",
                marker=dict(symbol="triangle-down", color="#ff1744", size=12),
                name="Vente",
            ), row=1, col=1)

        # RSI
        fig2.add_trace(go.Scatter(x=df.index, y=df["RSI"], name="RSI",
            line=dict(color="#42a5f5", width=1.5)), row=2, col=1)
        fig2.add_hline(y=70, line_dash="dash", line_color="red",   opacity=0.5, row=2, col=1)
        fig2.add_hline(y=30, line_dash="dash", line_color="green", opacity=0.5, row=2, col=1)

        fig2.update_layout(
            template="plotly_dark",
            title="Prix et signaux de trading",
            height=550,
            xaxis_rangeslider_visible=False,
        )
        st.plotly_chart(fig2, use_container_width=True)

    # ─────────────────────────────────────────────
    # Journal des trades
    # ─────────────────────────────────────────────
    st.subheader("Journal des trades")

    if trades.empty:
        st.info("Aucun trade déclenché sur cette période avec cette stratégie.")
    else:
        display = trades.copy()
        display["date_entree"] = pd.to_datetime(display["date_entree"]).dt.strftime("%d/%m/%Y")
        display["date_sortie"] = pd.to_datetime(display["date_sortie"]).dt.strftime("%d/%m/%Y")
        display["prix_entree"] = display["prix_entree"].round(2)
        display["prix_sortie"] = display["prix_sortie"].round(2)
        display["gain_pct"]    = display["gain_pct"].round(2)
        display.columns        = ["Date entrée", "Prix entrée", "Date sortie", "Prix sortie", "Gain (%)"]

        def color_gain(val) -> str:
            if pd.isna(val):
                return ""
            return "color: #26a69a" if val > 0 else "color: #ef5350"

        st.dataframe(
            display.style.map(color_gain, subset=["Gain (%)"]),
            use_container_width=True,
            hide_index=True,
        )

        wins   = (trades["gain_pct"] > 0).sum()
        losses = (trades["gain_pct"] <= 0).sum()
        st.caption(f"✅ {wins} trade(s) gagnant(s)  ·  ❌ {losses} trade(s) perdant(s)")

    # ─────────────────────────────────────────────
    # Exports
    # ─────────────────────────────────────────────
    st.divider()
    st.subheader("Exporter")
    exp_col1, exp_col2 = st.columns(2)

    with exp_col1:
        if not trades.empty:
            csv_bytes = df_to_csv_bytes(trades)
            st.download_button(
                label="⬇ Journal des trades (CSV)",
                data=csv_bytes,
                file_name=f"backtest_{ticker}_{strategy_name.replace(' ', '_')}.csv",
                mime="text/csv",
                use_container_width=True,
            )
        else:
            st.button("⬇ Journal des trades (CSV)", disabled=True, use_container_width=True)

    with exp_col2:
        try:
            pdf_bytes = backtest_to_pdf(metrics, trades, ticker, strategy_name)
            st.download_button(
                label="⬇ Rapport complet (PDF)",
                data=pdf_bytes,
                file_name=f"rapport_backtest_{ticker}.pdf",
                mime="application/pdf",
                use_container_width=True,
            )
        except ImportError:
            st.warning("fpdf2 non installé : `pip install fpdf2`")

else:
    st.info("Configurez les paramètres dans la barre latérale puis cliquez sur **▶ Lancer le backtest**.")
