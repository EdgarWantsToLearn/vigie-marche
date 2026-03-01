"""
Application principale — Dashboard Financier
Lancez avec : streamlit run app.py
"""

import streamlit as st
from data import fetcher, database, tickers as ticker_catalog
from analysis import technical, sentiment as sentiment_module
from components import chart
from components.export import df_to_csv_bytes
import config

# --- Configuration de la page ---
st.set_page_config(
    page_title="Finance Dashboard",
    page_icon="📈",
    layout="wide",
    initial_sidebar_state="expanded",
)

# --- Initialisation de la base de données ---
database.init_db()

# --- Session state ---
if "selected_ticker" not in st.session_state:
    st.session_state.selected_ticker = config.DEFAULT_TICKERS[0]


# ============================================================
# SIDEBAR
# ============================================================
with st.sidebar:
    st.title("📈 Finance Dashboard")
    st.divider()

    # --- Recherche par nom ou symbole (catalogue) ---
    _catalog_pairs = [
        (sym, f"{sym} — {name}")
        for items in ticker_catalog.TICKERS.values()
        for sym, name in items
    ]
    _catalog_pairs.sort(key=lambda x: x[1].lower())

    search_sym = st.selectbox(
        "Rechercher un titre",
        options=[sym for sym, _ in _catalog_pairs],
        format_func=lambda s: next((lbl for sym, lbl in _catalog_pairs if sym == s), s),
        index=None,
        placeholder="Tapez un nom ou un symbole…",
        key="ticker_search_box",
    )
    if search_sym:
        st.session_state.selected_ticker = search_sym

    # --- Ticker hors catalogue ---
    manual_input = st.text_input(
        "Ou saisir un ticker hors catalogue",
        placeholder="Ex: SHOP.TO, 9984.T",
        help="Suffixe .PA = Paris  |  .DE = Xetra  |  .AS = Amsterdam  |  .L = Londres",
        value="",
    ).strip().upper()
    if manual_input:
        st.session_state.selected_ticker = manual_input

    st.divider()

    # --- Parcourir par région / type ---
    st.subheader("Parcourir")
    tabs = st.tabs(list(ticker_catalog.TICKERS.keys()))

    for tab, (region, items) in zip(tabs, ticker_catalog.TICKERS.items()):
        with tab:
            for i in range(0, len(items), 2):
                pair = items[i:i+2]
                cols = st.columns(2)
                for col, (sym, name) in zip(cols, pair):
                    if col.button(sym, key=f"btn_{sym}", help=name, use_container_width=True):
                        st.session_state.selected_ticker = sym
                        st.rerun()

    st.divider()

    # --- Paramètres du graphique ---
    st.subheader("Paramètres")
    period   = st.selectbox("Période",    list(config.PERIODS.keys()),   index=4)
    interval = st.selectbox("Intervalle", list(config.INTERVALS.keys()), index=0)

    st.divider()

    # --- Watchlist ---
    st.subheader("Ma Watchlist")
    watchlist = database.get_watchlist()
    if watchlist:
        for item in watchlist:
            col1, col2 = st.columns([3, 1])
            if col1.button(item["ticker"], key=f"wl_{item['ticker']}", use_container_width=True):
                st.session_state.selected_ticker = item["ticker"]
                st.rerun()
            if col2.button("✕", key=f"rm_{item['ticker']}"):
                database.remove_from_watchlist(item["ticker"])
                st.rerun()
    else:
        st.caption("Votre watchlist est vide.")

    ticker_display = st.session_state.selected_ticker
    if st.button(f"+ Ajouter {ticker_display} à la watchlist", use_container_width=True):
        database.add_to_watchlist(ticker_display)
        st.rerun()

    st.divider()
    st.caption("⚠️ Outil d'aide à l'analyse uniquement. Pas un conseil en investissement.")


# ============================================================
# CONTENU PRINCIPAL
# ============================================================
ticker = st.session_state.selected_ticker

_h_col, _btn_col = st.columns([5, 1])
_h_col.header(f"Analyse : {ticker}")
if _btn_col.button("🔄 Actualiser", help="Vider le cache et recharger les données"):
    fetcher.get_ohlcv.clear()
    fetcher.get_ticker_info.clear()
    fetcher.get_news.clear()
    st.rerun()

with st.spinner(f"Chargement des données pour {ticker}..."):
    df_raw = fetcher.get_ohlcv(ticker, period=config.PERIODS[period], interval=config.INTERVALS[interval])
    info   = fetcher.get_ticker_info(ticker)

if df_raw.empty:
    st.error(f"Aucune donnée trouvée pour **{ticker}**. Vérifiez le symbole.")
    st.stop()

df     = technical.add_indicators(df_raw)
signal = technical.get_signal(df)

# --- Métriques ---
last_price = df["Close"].iloc[-1]
prev_price = df["Close"].iloc[-2] if len(df) > 1 else last_price
delta_pct  = (last_price / prev_price - 1) * 100

_currency     = info.get("currency", "USD")
_fx           = fetcher.get_fx_rate(_currency)
last_usd      = last_price * _fx
high_52w_usd  = fetcher.to_usd(info.get("52w_high"), _currency)
low_52w_usd   = fetcher.to_usd(info.get("52w_low"),  _currency)

# Indicateur cache : date de la dernière cotation disponible
_last_date = df_raw.index[-1]
st.caption(f"⚡ Dernière cotation : **{_last_date.strftime('%d/%m/%Y')}** · Cache actif (données actualisées toutes les 5 min)")

col1, col2, col3, col4, col5 = st.columns(5)
col1.metric("Nom",           info.get("name", ticker))
col2.metric("Dernier cours", f"${last_usd:.2f}", f"{delta_pct:+.2f}%")
col3.metric("Signal",        signal["signal"])
col4.metric("52S Haut",      f"${high_52w_usd:.2f}" if high_52w_usd else "N/A")
col5.metric("52S Bas",       f"${low_52w_usd:.2f}"  if low_52w_usd  else "N/A")

st.divider()

fig = chart.candlestick_chart(df, ticker)
st.plotly_chart(fig, use_container_width=True)

csv_bytes = df_to_csv_bytes(df_raw)
st.download_button(
    label="⬇ Télécharger les données OHLCV (CSV)",
    data=csv_bytes,
    file_name=f"{ticker}_ohlcv.csv",
    mime="text/csv",
)

if signal.get("details"):
    with st.expander("Détail du signal technique"):
        for detail in signal["details"]:
            st.write(f"• {detail}")

st.divider()

# --- News + Sentiment IA ---
news = fetcher.get_news(ticker)
col_news, col_info = st.columns([2, 1])

with col_news:
    st.subheader("Dernières actualités")
    if news:
        for item in news:
            st.markdown(f"**[{item['title']}]({item['link']})**")
            st.caption(f"{item['publisher']} — {item['published_at'].strftime('%d/%m/%Y %H:%M')}")
            st.write("")
    else:
        st.info("Aucune actualité disponible.")

    st.subheader("Analyse IA (Groq / Llama 3.3)")
    if news:
        with st.spinner("Analyse du sentiment en cours..."):
            result = sentiment_module.analyze(ticker, news)
        color  = sentiment_module.sentiment_color(result["sentiment"])
        emoji  = sentiment_module.sentiment_emoji(result["sentiment"])
        label  = result["sentiment"].capitalize()
        score  = result["score"]
        cached = " *(cache)*" if result["from_cache"] else ""
        st.markdown(
            f"<span style='color:{color}; font-size:1.3em; font-weight:bold'>"
            f"{emoji} {label} — score : {score:+.2f}</span>{cached}",
            unsafe_allow_html=True,
        )
        st.write(result["resume"])
    else:
        st.info("Pas de news à analyser.")

with col_info:
    st.subheader("Données fondamentales")
    fundamentals = {
        "Secteur":             info.get("sector", "N/A"),
        "Place boursière":     info.get("exchange", "N/A"),
        "P/E Ratio":           info.get("pe_ratio", "N/A"),
        "Rendement dividende": f"{info.get('dividend_yield', 0) * 100:.2f}%" if info.get("dividend_yield") else "N/A",
        "Capitalisation":      f"{info.get('market_cap', 0) / 1e9:.1f} Md {info.get('currency', '')}" if info.get("market_cap") else "N/A",
    }
    for label, value in fundamentals.items():
        st.metric(label, value)
