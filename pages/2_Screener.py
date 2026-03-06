"""
Screener — Scan multi-tickers en parallèle.
Affiche un tableau trié : Prix, Variation, RSI, Signal.
"""

import streamlit as st
import pandas as pd
from concurrent.futures import ThreadPoolExecutor, as_completed

from data import fetcher, tickers as ticker_catalog
from analysis import technical
from components.export import df_to_csv_bytes
import config

st.set_page_config(page_title="Screener", page_icon="🔍", layout="wide")

# ── Titre ────────────────────────────────────────────────────
st.title("🔍 Screener")
st.caption("Scannez plusieurs actions en une fois et repérez les opportunités.")

# ── Sélection des tickers ─────────────────────────────────────
st.subheader("1. Choisir les tickers à scanner")

# Callbacks tout sélectionner / désélectionner
def _sc_all():
    for items in ticker_catalog.TICKERS.values():
        for sym, _ in items:
            st.session_state[f"sc_{sym}"] = True

def _sc_none():
    for items in ticker_catalog.TICKERS.values():
        for sym, _ in items:
            st.session_state[f"sc_{sym}"] = False

# Initialisation (première visite seulement)
for items in ticker_catalog.TICKERS.values():
    for sym, _ in items:
        if f"sc_{sym}" not in st.session_state:
            st.session_state[f"sc_{sym}"] = False

col_left, col_right = st.columns([2, 1])

with col_left:
    b1, b2, _ = st.columns([1, 1, 4])
    b1.button("☑ Tout",  on_click=_sc_all,  key="sc_btn_all",  use_container_width=True)
    b2.button("☐ Aucun", on_click=_sc_none, key="sc_btn_none", use_container_width=True)

    region_tabs = st.tabs(list(ticker_catalog.TICKERS.keys()))
    for tab, (region, items) in zip(region_tabs, ticker_catalog.TICKERS.items()):
        with tab:
            cols = st.columns(5)
            for i, (sym, name) in enumerate(items):
                cols[i % 5].checkbox(sym, key=f"sc_{sym}", help=name)

with col_right:
    st.markdown("**Tickers personnalisés**")
    custom_raw = st.text_area(
        "Un ticker par ligne",
        placeholder="AAPL\nMC.PA\nNVDA",
        height=180,
    )
    custom_tickers = {s for t in custom_raw.splitlines() if (s := fetcher.sanitize_ticker(t))}

# Reconstruire la sélection depuis session_state (persiste entre les onglets et les reruns)
selected = {
    sym
    for items in ticker_catalog.TICKERS.values()
    for sym, _ in items
    if st.session_state.get(f"sc_{sym}", False)
}

all_tickers = sorted(selected | custom_tickers)

st.info(f"**{len(all_tickers)} ticker(s) sélectionné(s)** : {', '.join(all_tickers) if all_tickers else '—'}")

# ── Lancer le scan ────────────────────────────────────────────
st.subheader("2. Scanner")

if not all_tickers:
    st.warning("Sélectionnez au moins un ticker.")
    st.stop()

if not st.button("▶ Lancer le scan", type="primary", use_container_width=False):
    st.stop()


def scan_ticker(sym: str) -> dict:
    """Récupère et analyse un ticker. Exécuté en parallèle."""
    try:
        df = fetcher.get_ohlcv(sym, period="3mo", interval="1d")
        if df.empty:
            return {"Ticker": sym, "Erreur": "Données introuvables"}

        df = technical.add_indicators(df)
        signal   = technical.get_signal(df)
        info     = fetcher.get_ticker_info(sym)
        currency = info.get("currency", "USD")

        last  = df["Close"].iloc[-1]
        prev  = df["Close"].iloc[-2] if len(df) > 1 else last
        chg   = (last - prev) / prev * 100
        rsi   = df["RSI"].iloc[-1] if "RSI" in df.columns else None
        sma20 = df["SMA_20"].iloc[-1] if "SMA_20" in df.columns else None
        above = last > sma20 if sma20 else None

        return {
            "Ticker":      sym,
            "Prix (USD)":  round(fetcher.to_usd(last, currency), 2),
            "Variation %": round(chg, 2),
            "RSI":         round(rsi, 1) if rsi else "—",
            "vs SMA20":    "▲ Au-dessus" if above is True else ("▼ En-dessous" if above is False else "—"),
            "Signal":      signal["signal"],
        }
    except Exception as e:
        return {"Ticker": sym, "Erreur": str(e)[:60]}


# Scan en parallèle
results = []
errors  = []

with st.spinner(f"Scan de {len(all_tickers)} ticker(s) en cours..."):
    progress = st.progress(0)
    done = 0
    with ThreadPoolExecutor(max_workers=config.MAX_THREAD_WORKERS) as executor:
        futures = {executor.submit(scan_ticker, sym): sym for sym in all_tickers}
        for future in as_completed(futures):
            result = future.result()
            done += 1
            progress.progress(done / len(all_tickers))
            if "Erreur" in result:
                errors.append(result)
            else:
                results.append(result)

progress.empty()

# ── Résultats ────────────────────────────────────────────────
st.subheader("3. Résultats")

if errors:
    with st.expander(f"⚠️ {len(errors)} ticker(s) en erreur"):
        for e in errors:
            st.write(f"**{e['Ticker']}** — {e.get('Erreur', '?')}")

if not results:
    st.error("Aucune donnée récupérée.")
    st.stop()

df_result = pd.DataFrame(results)

# Tri par défaut : Signal Achat en premier, puis variation décroissante
signal_order = {"Achat": 0, "Neutre": 1, "Vente": 2}
df_result["_order"] = df_result["Signal"].map(signal_order).fillna(9)
df_result = df_result.sort_values(["_order", "Variation %"], ascending=[True, False]).drop(columns="_order")
df_result = df_result.reset_index(drop=True)

# Coloration
def color_signal(val: str) -> str:
    colors = {"Achat": "color: #26a69a; font-weight:bold",
              "Vente": "color: #ef5350; font-weight:bold",
              "Neutre": "color: #f39c12"}
    return colors.get(val, "")

def color_variation(val) -> str:
    try:
        return "color: #26a69a" if float(val) >= 0 else "color: #ef5350"
    except Exception:
        return ""

styled = (
    df_result.style
    .map(color_signal, subset=["Signal"])
    .map(color_variation, subset=["Variation %"])
    .format({"Prix (USD)": "${:.2f}", "Variation %": "{:+.2f}%"}, na_rep="—")
)

st.dataframe(styled, use_container_width=True, height=min(60 + len(df_result) * 36, 600))

# ── Résumé ────────────────────────────────────────────────────
c1, c2, c3 = st.columns(3)
achats = (df_result["Signal"] == "Achat").sum()
ventes = (df_result["Signal"] == "Vente").sum()
neutres = (df_result["Signal"] == "Neutre").sum()
c1.metric("Signaux Achat",  achats,  delta=None)
c2.metric("Signaux Neutre", neutres, delta=None)
c3.metric("Signaux Vente",  ventes,  delta=None)

st.divider()
csv_bytes = df_to_csv_bytes(df_result.set_index("Ticker"))
st.download_button(
    label="⬇ Télécharger les résultats (CSV)",
    data=csv_bytes,
    file_name="screener_results.csv",
    mime="text/csv",
)
