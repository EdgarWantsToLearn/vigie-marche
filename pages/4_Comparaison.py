"""
Page Comparaison — Comparez la performance de plusieurs tickers.
"""

import streamlit as st
import pandas as pd
import numpy as np
import plotly.graph_objects as go
import plotly.express as px
from concurrent.futures import ThreadPoolExecutor, as_completed

from data import fetcher, tickers as ticker_catalog
from analysis import technical
from components.export import df_to_csv_bytes
import config

st.set_page_config(page_title="Comparaison", page_icon="⚖️", layout="wide")

st.title("⚖️ Comparaison de tickers")
st.caption("Comparez la performance normalisée, la volatilité et les signaux de plusieurs actifs.")

# ─────────────────────────────────────────────
# Sélection des tickers
# ─────────────────────────────────────────────
st.subheader("1. Choisir les tickers à comparer")

# Callbacks tout sélectionner / désélectionner
def _cp_all():
    for items in ticker_catalog.TICKERS.values():
        for sym, _ in items:
            st.session_state[f"cp_{sym}"] = True

def _cp_none():
    for items in ticker_catalog.TICKERS.values():
        for sym, _ in items:
            st.session_state[f"cp_{sym}"] = False

# Initialisation (première visite seulement)
for items in ticker_catalog.TICKERS.values():
    for sym, _ in items:
        if f"cp_{sym}" not in st.session_state:
            st.session_state[f"cp_{sym}"] = False

col_left, col_right = st.columns([2, 1])

with col_left:
    b1, b2, _ = st.columns([1, 1, 4])
    b1.button("☑ Tout",  on_click=_cp_all,  key="cp_btn_all",  use_container_width=True)
    b2.button("☐ Aucun", on_click=_cp_none, key="cp_btn_none", use_container_width=True)

    region_tabs = st.tabs(list(ticker_catalog.TICKERS.keys()))
    for tab, (region, items) in zip(region_tabs, ticker_catalog.TICKERS.items()):
        with tab:
            cols = st.columns(5)
            for i, (sym, name) in enumerate(items):
                cols[i % 5].checkbox(sym, key=f"cp_{sym}", help=name)

with col_right:
    st.markdown("**Tickers personnalisés**")
    custom_raw = st.text_area(
        "Un ticker par ligne",
        placeholder="AAPL\nMC.PA\nNVDA",
        height=140,
        key="comp_custom",
    )
    custom_tickers = {s for t in custom_raw.splitlines() if (s := fetcher.sanitize_ticker(t))}

    period = st.selectbox("Période", list(config.PERIODS.keys()), index=4, key="comp_period")

selected = {
    sym
    for items in ticker_catalog.TICKERS.values()
    for sym, _ in items
    if st.session_state.get(f"cp_{sym}", False)
}

all_tickers = sorted(selected | custom_tickers)

st.info(f"**{len(all_tickers)} ticker(s) sélectionné(s)** : {', '.join(all_tickers) if all_tickers else '—'}")

if len(all_tickers) < 2:
    st.warning("Sélectionnez au moins 2 tickers pour comparer.")
    st.stop()

if not st.button("▶ Comparer", type="primary", use_container_width=False):
    st.stop()

# ─────────────────────────────────────────────
# Chargement des données en parallèle
# ─────────────────────────────────────────────
def load_ticker(sym: str) -> tuple[str, pd.DataFrame, dict]:
    df   = fetcher.get_ohlcv(sym, period=config.PERIODS[period], interval="1d")
    info = fetcher.get_ticker_info(sym)
    return sym, df, info


with st.spinner(f"Chargement de {len(all_tickers)} ticker(s)..."):
    data_map: dict[str, pd.DataFrame] = {}
    info_map: dict[str, dict]          = {}
    errors = []

    with ThreadPoolExecutor(max_workers=config.MAX_THREAD_WORKERS) as executor:
        futures = {executor.submit(load_ticker, sym): sym for sym in all_tickers}
        for future in as_completed(futures):
            sym, df, info = future.result()
            if df.empty:
                errors.append(sym)
            else:
                data_map[sym] = df
                info_map[sym] = info

if errors:
    st.warning(f"Données introuvables pour : {', '.join(errors)}")

if len(data_map) < 2:
    st.error("Pas assez de données valides pour comparer.")
    st.stop()

valid_tickers = list(data_map.keys())

# ─────────────────────────────────────────────
# Performance normalisée (base 100)
# ─────────────────────────────────────────────
st.subheader("2. Performance normalisée (base 100)")

# Aligner sur la date de début commune
prices_df = pd.DataFrame(
    {sym: data_map[sym]["Close"].squeeze() for sym in valid_tickers}
).dropna(how="all")

# Normaliser à partir de la première date où TOUS les tickers sont disponibles
first_valid = prices_df.dropna(how="any").index[0] if not prices_df.dropna(how="any").empty else prices_df.index[0]
prices_norm = prices_df.loc[first_valid:].div(prices_df.loc[first_valid]) * 100

COLORS = px.colors.qualitative.Plotly

fig_perf = go.Figure()
for i, sym in enumerate(valid_tickers):
    if sym in prices_norm.columns:
        fig_perf.add_trace(go.Scatter(
            x=prices_norm.index,
            y=prices_norm[sym],
            mode="lines",
            name=sym,
            line=dict(color=COLORS[i % len(COLORS)], width=2),
        ))

fig_perf.add_hline(y=100, line_dash="dot", line_color="gray", opacity=0.5)
fig_perf.update_layout(
    template="plotly_dark",
    yaxis_title="Performance (base 100)",
    height=420,
    legend=dict(orientation="h", yanchor="bottom", y=1.02),
    hovermode="x unified",
)
st.plotly_chart(fig_perf, use_container_width=True)

# ─────────────────────────────────────────────
# Tableau comparatif
# ─────────────────────────────────────────────
st.subheader("3. Tableau comparatif")

rows = []
for sym in valid_tickers:
    df   = data_map[sym]
    info = info_map[sym]

    df_ind = technical.add_indicators(df.copy())
    sig    = technical.get_signal(df_ind)

    close = df["Close"].dropna()
    ret   = (close.iloc[-1] / close.iloc[0] - 1) * 100 if len(close) > 1 else 0

    daily_ret = close.pct_change().dropna()
    vol_ann   = daily_ret.std() * np.sqrt(252) * 100  # volatilité annualisée en %

    rsi = df_ind["RSI"].iloc[-1] if "RSI" in df_ind.columns else None

    cap = info.get("market_cap")
    cap_str = f"{cap / 1e9:.1f} Md" if cap else "N/A"

    rows.append({
        "Ticker":          sym,
        "Nom":             info.get("name", sym)[:30],
        "Rendement (%)":   round(ret, 2),
        "Volatilité ann.": round(vol_ann, 1),
        "RSI":             round(rsi, 1) if rsi else "—",
        "Signal":          sig["signal"],
        "Capitalisation":  cap_str,
        "Devise":          info.get("currency", ""),
    })

df_table = pd.DataFrame(rows).sort_values("Rendement (%)", ascending=False).reset_index(drop=True)


def _color_ret(val) -> str:
    try:
        return "color: #26a69a" if float(val) >= 0 else "color: #ef5350"
    except Exception:
        return ""

def _color_sig(val: str) -> str:
    mapping = {"Achat": "color: #26a69a; font-weight:bold",
               "Vente": "color: #ef5350; font-weight:bold",
               "Neutre": "color: #f39c12"}
    return mapping.get(val, "")

styled = (
    df_table.style
    .map(_color_ret, subset=["Rendement (%)"])
    .map(_color_sig, subset=["Signal"])
    .format({"Rendement (%)": "{:+.2f}%", "Volatilité ann.": "{:.1f}%"}, na_rep="—")
)
st.dataframe(styled, use_container_width=True, hide_index=True)

# ── Export CSV ────────────────────────────────
csv_bytes = df_to_csv_bytes(df_table.set_index("Ticker"))
st.download_button(
    label="⬇ Télécharger le tableau (CSV)",
    data=csv_bytes,
    file_name=f"comparaison_{'_'.join(valid_tickers[:5])}.csv",
    mime="text/csv",
)

# ─────────────────────────────────────────────
# Corrélations
# ─────────────────────────────────────────────
st.subheader("4. Matrice de corrélation (rendements quotidiens)")

returns_df = prices_df.pct_change().dropna(how="all")
corr       = returns_df.corr()

fig_corr = px.imshow(
    corr,
    text_auto=".2f",
    color_continuous_scale="RdYlGn",
    zmin=-1, zmax=1,
    template="plotly_dark",
    title="Corrélation des rendements quotidiens",
    height=max(350, len(valid_tickers) * 55),
)
fig_corr.update_layout(coloraxis_colorbar=dict(title="ρ"))
st.plotly_chart(fig_corr, use_container_width=True)

st.caption(
    "**ρ = 1** : mouvements identiques  ·  "
    "**ρ = 0** : indépendants  ·  "
    "**ρ = -1** : mouvements opposés"
)
