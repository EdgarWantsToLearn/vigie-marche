"""
Application principale — Dashboard Financier
Lancez avec : streamlit run app.py
"""

import streamlit as st
from data import fetcher, database, tickers as ticker_catalog
from analysis import technical, sentiment as sentiment_module
from components import chart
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

    # --- Recherche manuelle ---
    manual_input = st.text_input(
        "Saisir un ticker",
        placeholder="Ex: MC.PA, AAPL, TSLA",
        help="Suffixe .PA = Euronext Paris  |  .DE = Xetra  |  .AS = Amsterdam",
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
                    label = f"**{sym}**\n{name}"
                    if col.button(sym, key=f"btn_{sym}", help=name, use_container_width=True):
                        st.session_state.selected_ticker = sym
                        st.rerun()

    st.divider()

    # --- Paramètres du graphique ---
    st.subheader("Paramètres")
    period   = st.selectbox("Période",   list(config.PERIODS.keys()),   index=4)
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

st.header(f"Analyse : {ticker}")

# Récupération des données
with st.spinner(f"Chargement des données pour {ticker}..."):
    df_raw = fetcher.get_ohlcv(ticker, period=config.PERIODS[period], interval=config.INTERVALS[interval])
    info   = fetcher.get_ticker_info(ticker)

if df_raw.empty:
    st.error(f"Aucune donnée trouvée pour **{ticker}**. Vérifiez le symbole.")
    st.stop()

# Ajout des indicateurs
df     = technical.add_indicators(df_raw)
signal = technical.get_signal(df)

# --- Métriques en haut ---
last_price = df["Close"].iloc[-1]
prev_price = df["Close"].iloc[-2] if len(df) > 1 else last_price
delta      = last_price - prev_price
delta_pct  = (delta / prev_price) * 100

col1, col2, col3, col4, col5 = st.columns(5)
col1.metric("Nom",          info.get("name", ticker))
col2.metric("Dernier cours", f"{last_price:.2f} {info.get('currency', '')}", f"{delta_pct:+.2f}%")
col3.metric("Signal",       signal["signal"])
col4.metric("52S Haut",     f"{info.get('52w_high', 'N/A')}")
col5.metric("52S Bas",      f"{info.get('52w_low', 'N/A')}")

st.divider()

# --- Graphique principal ---
fig = chart.candlestick_chart(df, ticker)
st.plotly_chart(fig, use_container_width=True)

# --- Détail du signal ---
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

    # --- Analyse IA ---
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
