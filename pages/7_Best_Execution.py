"""
Page Best Execution — Analysez la qualité d'exécution de vos trades
par rapport aux benchmarks VWAP / TWAP (MiFID II Article 27).
"""

import streamlit as st
import pandas as pd
import plotly.graph_objects as go
from datetime import date, timedelta

from data import fetcher, database, tickers as ticker_catalog

st.set_page_config(page_title="Best Execution", page_icon="⚡", layout="wide")

database.init_db()

st.title("⚡ Best Execution Analyzer")
st.caption(
    "Évaluez la qualité d'exécution de vos trades par rapport aux benchmarks "
    "VWAP / TWAP — conformément à MiFID II Article 27."
)

# ─────────────────────────────────────────────
# Sélection du ticker HORS FORM (prix en temps réel)
# ─────────────────────────────────────────────
st.subheader("1. Saisir un trade à analyser")

_be_pairs = [(sym, f"{sym} — {name}") for items in ticker_catalog.TICKERS.values() for sym, name in items]
_be_pairs.sort(key=lambda x: x[1].lower())

fa_col, fb_col = st.columns([3, 2])
_be_sym = fa_col.selectbox(
    "Rechercher un titre",
    options=[s for s, _ in _be_pairs],
    format_func=lambda s: next((lbl for sym, lbl in _be_pairs if sym == s), s),
    index=None, placeholder="Tapez un nom ou un symbole…",
    key="be_ticker_sel",
)
_be_manual = fb_col.text_input(
    "Ou saisir hors catalogue", placeholder="SHOP.TO, 9984.T…", key="be_ticker_manual"
).strip().upper()
be_ticker = _be_manual if _be_manual else (_be_sym or "")

# ── Prix actuel en temps réel ──────────────────────────────────
_cur_price = 100.0
if be_ticker:
    _df_live  = fetcher.get_ohlcv(be_ticker, period="5d", interval="1d")
    _info_live = fetcher.get_ticker_info(be_ticker)
    if not _df_live.empty:
        _cur_price = float(_df_live["Close"].iloc[-1])
        _prev      = float(_df_live["Close"].iloc[-2]) if len(_df_live) > 1 else _cur_price
        _chg_pct   = (_cur_price / _prev - 1) * 100
        _currency  = _info_live.get("currency", "")
        _name      = _info_live.get("name", be_ticker)

        pi1, pi2, pi3, pi4 = st.columns(4)
        pi1.metric("Titre",       _name[:28])
        pi2.metric("Prix actuel", f"{_cur_price:.2f} {_currency}", f"{_chg_pct:+.2f}%")
        pi3.metric("52S Haut",    f"{_info_live.get('52w_high', 'N/A')}")
        pi4.metric("52S Bas",     f"{_info_live.get('52w_low',  'N/A')}")
    else:
        st.warning(f"Ticker introuvable : **{be_ticker}**")

st.divider()

# ─────────────────────────────────────────────
# Formulaire de saisie
# ─────────────────────────────────────────────
with st.form("be_form"):
    c1, c2, c3, c4 = st.columns(4)
    be_side  = c1.selectbox("Sens", ["Achat", "Vente"])
    be_qty   = c2.number_input("Quantité",         min_value=0.001, value=100.0,               step=1.0,  format="%.3f")
    be_price = c3.number_input(
        "Prix d'exécution",
        min_value=0.0001,
        value=float(round(_cur_price, 4)),
        step=0.01, format="%.4f",
        help="Pré-rempli avec le prix actuel — modifiez si nécessaire",
    )
    be_date  = c4.date_input(
        "Date d'exécution",
        value=date.today() - timedelta(days=1),
        max_value=date.today(),
    )
    be_notes = st.text_input("Notes", placeholder="Ex: ordre limite, fragmentation, dark pool…")

    submitted = st.form_submit_button("📊 Analyser l'exécution", type="primary", use_container_width=True)

# ─────────────────────────────────────────────
# Analyse
# ─────────────────────────────────────────────
if submitted:
    if not be_ticker:
        st.error("Veuillez saisir un ticker.")
        st.stop()

    _be_info     = fetcher.get_ticker_info(be_ticker)
    _be_currency = _be_info.get("currency", "USD")

    # Choisir l'intervalle selon l'ancienneté du trade
    days_ago = (date.today() - be_date).days
    if days_ago <= 7:
        interval, period = "1m", "7d"
    elif days_ago <= 59:
        interval, period = "5m", "60d"
    else:
        interval, period = "1d", "2y"

    with st.spinner(f"Téléchargement des données intraday ({interval}) pour {be_ticker}…"):
        df_intra = fetcher.get_ohlcv(be_ticker, period=period, interval=interval)

    if df_intra.empty:
        st.error(f"Données introuvables pour **{be_ticker}**.")
        st.stop()

    # Filtrer sur la date d'exécution (robuste aux timezones)
    date_str = be_date.strftime("%Y-%m-%d")
    df_day = df_intra[df_intra.index.strftime("%Y-%m-%d") == date_str]

    if df_day.empty:
        st.warning(
            f"Pas de données pour le **{be_date.strftime('%d/%m/%Y')}** "
            "(week-end / jour férié ?). Utilisation des données les plus récentes."
        )
        df_day = df_intra.tail(200)

    # ── Calcul VWAP ──────────────────────────────────────────────
    typ_price = (df_day["High"] + df_day["Low"] + df_day["Close"]) / 3
    if "Volume" in df_day.columns and df_day["Volume"].sum() > 0:
        vwap = float((typ_price * df_day["Volume"]).sum() / df_day["Volume"].sum())
    else:
        vwap = float(df_day["Close"].mean())

    twap      = float(df_day["Close"].mean())
    day_high  = float(df_day["High"].max())
    day_low   = float(df_day["Low"].min())
    day_open  = float(df_day["Open"].iloc[0])
    day_close = float(df_day["Close"].iloc[-1])

    # ── Slippage vs VWAP (en bps) ────────────────────────────────
    if be_side == "Achat":
        slippage_bps = (be_price - vwap) / vwap * 10_000   # négatif = meilleure exec
        slip_good    = slippage_bps < 0
        slip_label   = "Exécution sous le VWAP ✅" if slip_good else "Exécution au-dessus du VWAP ⚠️"
    else:
        slippage_bps = (vwap - be_price) / vwap * 10_000   # négatif = vente au-dessus du VWAP
        slip_good    = slippage_bps <= 0
        slip_label   = "Vente au-dessus du VWAP ✅" if slip_good else "Vente sous le VWAP ⚠️"

    # Percentile dans le range journalier
    pct_range = (be_price - day_low) / (day_high - day_low) * 100 if (day_high - day_low) > 0 else 50.0

    # Score qualité (0-100)
    range_score = (100 - pct_range) if be_side == "Achat" else pct_range
    vwap_score  = max(0, 100 - abs(slippage_bps) * 2)
    quality     = int(range_score * 0.5 + vwap_score * 0.5)
    qlabel      = "Excellent" if quality >= 80 else ("Bon" if quality >= 60 else ("Acceptable" if quality >= 40 else "Médiocre"))

    # Sauvegarder dans la BDD
    database.add_trade(
        be_ticker.upper(), be_side, be_qty, be_price,
        str(be_date), vwap, slippage_bps, be_notes
    )

    # ── Conversion USD pour l'affichage ─────────────────────────
    _to_usd = lambda p: fetcher.to_usd(p, _be_currency) or p
    be_price_usd = _to_usd(be_price)
    vwap_usd     = _to_usd(vwap)
    twap_usd     = _to_usd(twap)
    day_low_usd  = _to_usd(day_low)
    day_high_usd = _to_usd(day_high)

    # ── Affichage ────────────────────────────────────────────────
    st.divider()
    st.subheader(f"Résultats — {be_ticker.upper()} · {be_side} · {be_date.strftime('%d/%m/%Y')}")
    st.caption(slip_label)

    r1, r2, r3, r4, r5 = st.columns(5)
    r1.metric("Prix exécuté",     f"${be_price_usd:.4f}")
    r2.metric("VWAP du jour",     f"${vwap_usd:.4f}")
    r3.metric("TWAP du jour",     f"${twap_usd:.4f}")
    r4.metric("Slippage vs VWAP", f"{slippage_bps:+.1f} bps",
              delta_color="normal" if slip_good else "inverse")
    r5.metric(f"Score qualité",   f"{quality}/100 — {qlabel}")

    r6, r7, r8 = st.columns(3)
    r6.metric("Bas du jour",   f"${day_low_usd:.4f}")
    r7.metric("Haut du jour",  f"${day_high_usd:.4f}")
    r8.metric("Percentile",    f"{pct_range:.1f}%",
              help="Position du prix d'exécution dans le range journalier (0% = bas, 100% = haut)")

    # ── Graphique intraday ───────────────────────────────────────
    fig = go.Figure()
    if interval != "1d":
        fig.add_trace(go.Candlestick(
            x=df_day.index,
            open=df_day["Open"], high=df_day["High"],
            low=df_day["Low"],   close=df_day["Close"],
            increasing_line_color="#26a69a", decreasing_line_color="#ef5350",
            name="Prix",
        ))
    else:
        fig.add_trace(go.Scatter(
            x=df_day.index, y=df_day["Close"],
            mode="lines", name="Clôture", line=dict(color="#26c6da", width=2),
        ))

    exec_color = "#26a69a" if slip_good else "#ef5350"
    fig.add_hline(y=vwap,     line_dash="dash",  line_color="#ffca28", opacity=0.85,
                  annotation_text=f"VWAP {vwap:.2f}")
    fig.add_hline(y=twap,     line_dash="dot",   line_color="#ab47bc", opacity=0.85,
                  annotation_text=f"TWAP {twap:.2f}")
    fig.add_hline(y=be_price, line_dash="solid", line_color=exec_color, opacity=0.9,
                  annotation_text=f"Exécution {be_price:.4f}")

    fig.update_layout(
        template="plotly_dark",
        title=f"Cours intraday — {be_ticker.upper()} — {be_date.strftime('%d/%m/%Y')}",
        height=420, xaxis_rangeslider_visible=False,
    )
    st.plotly_chart(fig, use_container_width=True)

    with st.expander("ℹ️ Contexte MiFID II Article 27"):
        st.markdown("""
**MiFID II Article 27** impose aux intermédiaires de prendre toutes les mesures suffisantes
pour obtenir le **meilleur résultat possible** lors de l'exécution des ordres clients.

**Critères d'évaluation** (par ordre de priorité standard) :
- **Prix** — facteur principal pour la plupart des instruments liquides
- **Coûts totaux** — commissions, spread bid/ask, taxes
- **Rapidité & probabilité d'exécution** — qualité de la contrepartie

**Benchmarks utilisés ici :**
| Benchmark | Définition | Usage |
|-----------|-----------|-------|
| **VWAP** | Prix moyen pondéré par le volume | Référence standard intraday |
| **TWAP** | Prix moyen pondéré par le temps | Alternative sans biais volume |

Un **slippage négatif en achat** (exécution *sous* le VWAP) ou **positif en vente**
(exécution *au-dessus*) indique une exécution de qualité supérieure à la moyenne du marché.
        """)

# ─────────────────────────────────────────────
# Historique
# ─────────────────────────────────────────────
st.divider()
st.subheader("2. Historique des analyses")

trades = database.get_trades()
if trades:
    df_t = pd.DataFrame(trades)

    def _c_slip(v):
        try:
            return "color: #26a69a; font-weight:bold" if float(v) < 0 else "color: #ef5350; font-weight:bold"
        except Exception:
            return ""

    disp = df_t.drop(columns=["id", "added_at"], errors="ignore").rename(columns={
        "ticker": "Ticker", "side": "Sens", "quantity": "Qté",
        "exec_price": "Prix exec.", "exec_date": "Date",
        "vwap": "VWAP", "slippage_bps": "Slippage (bps)", "notes": "Notes",
    })
    styled_t = (
        disp.style
        .applymap(_c_slip, subset=["Slippage (bps)"])
        .format({"Prix exec.": "{:.4f}", "VWAP": "{:.4f}",
                 "Slippage (bps)": "{:+.1f}", "Qté": "{:.3f}"}, na_rep="—")
    )
    st.dataframe(styled_t, use_container_width=True, hide_index=True)

    with st.expander("🗑 Supprimer un trade"):
        opts = {
            f"{r['ticker']} — {r['side']} — {r['exec_date']} @ {r['exec_price']}": r["id"]
            for r in trades
        }
        sel_t = st.selectbox("Trade à supprimer", list(opts.keys()), label_visibility="collapsed")
        if st.button("Supprimer", key="del_trade_btn", type="secondary"):
            database.remove_trade(opts[sel_t])
            st.rerun()
else:
    st.info("Aucune analyse enregistrée. Saisissez un trade ci-dessus pour commencer.")
