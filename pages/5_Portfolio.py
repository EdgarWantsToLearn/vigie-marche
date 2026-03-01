"""
Page Portfolio — Suivez vos positions et votre P&L en temps réel.
"""

import streamlit as st
import pandas as pd
import numpy as np
import plotly.express as px
import plotly.graph_objects as go
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date

from data import fetcher, database, tickers as ticker_catalog
import config

st.set_page_config(page_title="Portfolio", page_icon="💼", layout="wide")

database.init_db()

st.title("💼 Portfolio virtuel")
st.caption("Suivez vos positions, leur valeur actuelle et votre P&L en temps réel.")

# ─────────────────────────────────────────────
# Formulaire d'ajout
# ─────────────────────────────────────────────
_pf_pairs = [(sym, f"{sym} — {name}") for items in ticker_catalog.TICKERS.values() for sym, name in items]
_pf_pairs.sort(key=lambda x: x[1].lower())

with st.expander("➕ Ajouter une position", expanded=not bool(database.get_portfolio())):

    # ── Sélection du ticker HORS FORM (pour affichage prix en temps réel) ──
    fa_col, fb_col = st.columns([3, 2])
    _pf_sel = fa_col.selectbox(
        "Rechercher un titre",
        options=[s for s, _ in _pf_pairs],
        format_func=lambda s: next((lbl for sym, lbl in _pf_pairs if sym == s), s),
        index=None,
        placeholder="Tapez un nom ou un symbole…",
        key="pf_ticker_sel",
    )
    _pf_manual = fb_col.text_input(
        "Ou saisir hors catalogue", placeholder="SHOP.TO, 9984.T…", key="pf_ticker_manual"
    ).strip().upper()
    _pf_ticker = _pf_manual if _pf_manual else (_pf_sel or "")

    # ── Indicateur de prix en temps réel ──────────────────────────
    _cur_price = 100.0
    if _pf_ticker:
        _df_live = fetcher.get_ohlcv(_pf_ticker, period="5d", interval="1d")
        _info_live = fetcher.get_ticker_info(_pf_ticker)
        if not _df_live.empty:
            _cur_price = float(_df_live["Close"].iloc[-1])
            _prev      = float(_df_live["Close"].iloc[-2]) if len(_df_live) > 1 else _cur_price
            _chg_pct   = (_cur_price / _prev - 1) * 100
            _currency  = _info_live.get("currency", "")
            _name      = _info_live.get("name", _pf_ticker)

            pi1, pi2, pi3, pi4 = st.columns(4)
            pi1.metric("Titre",          _name[:28])
            pi2.metric("Prix actuel",    f"{_cur_price:.2f} {_currency}", f"{_chg_pct:+.2f}%")
            pi3.metric("52S Haut",       f"{_info_live.get('52w_high', 'N/A')}")
            pi4.metric("52S Bas",        f"{_info_live.get('52w_low',  'N/A')}")
        else:
            st.warning(f"Ticker introuvable : **{_pf_ticker}**")

    st.divider()

    # ── Formulaire de saisie ───────────────────────────────────────
    with st.form("add_position_form", clear_on_submit=True):
        c2, c3, c4 = st.columns([1, 1, 2])
        new_qty   = c2.number_input("Quantité", min_value=0.001, value=1.0, step=0.1, format="%.3f")
        new_price = c3.number_input(
            "Prix d'achat",
            min_value=0.0001,
            value=float(round(_cur_price, 2)),   # pré-rempli avec le cours actuel
            step=0.01,
            format="%.2f",
            help="Pré-rempli avec le prix actuel — modifiez si nécessaire",
        )
        new_date  = c4.date_input("Date d'achat", value=date.today())
        new_notes = st.text_input("Notes (optionnel)", placeholder="Ex : DCA, long terme…")
        submitted = st.form_submit_button("Ajouter la position", type="primary", use_container_width=True)
        if submitted:
            if not _pf_ticker:
                st.error("Veuillez sélectionner ou saisir un ticker.")
            elif new_qty <= 0 or new_price <= 0:
                st.error("Quantité et prix doivent être positifs.")
            else:
                database.add_position(_pf_ticker.upper(), new_qty, new_price, str(new_date), new_notes)
                st.success(f"Position **{_pf_ticker.upper()}** ajoutée !")
                st.rerun()

# ─────────────────────────────────────────────
# Chargement des positions
# ─────────────────────────────────────────────
positions = database.get_portfolio()

if not positions:
    st.info("Votre portfolio est vide. Ajoutez une position ci-dessus.")
    st.stop()

# ─────────────────────────────────────────────
# Récupération des cours en parallèle
# ─────────────────────────────────────────────
tickers_uniques = list({p["ticker"] for p in positions})

with st.spinner("Mise à jour des cours…"):
    prices: dict[str, float | None] = {}
    infos:  dict[str, dict]          = {}

    def _fetch(sym: str):
        df   = fetcher.get_ohlcv(sym, period="5d", interval="1d")
        info = fetcher.get_ticker_info(sym)
        last = float(df["Close"].iloc[-1]) if not df.empty else None
        return sym, last, info

    with ThreadPoolExecutor(max_workers=8) as executor:
        for sym, last, info in executor.map(_fetch, tickers_uniques):
            prices[sym] = last
            infos[sym]  = info

# ─────────────────────────────────────────────
# Construction du DataFrame
# ─────────────────────────────────────────────
rows = []
for pos in positions:
    sym       = pos["ticker"]
    qty       = pos["quantity"]
    buy_price = pos["buy_price"]
    cur_price = prices.get(sym)
    currency  = infos.get(sym, {}).get("currency", "USD")

    # Conversion en USD
    buy_usd = fetcher.to_usd(buy_price, currency)
    cur_usd = fetcher.to_usd(cur_price, currency)

    invested  = qty * buy_usd
    cur_val   = qty * cur_usd  if cur_usd  is not None else None
    pnl_abs   = cur_val - invested if cur_val is not None else None
    pnl_pct   = (cur_price / buy_price - 1) * 100 if cur_price is not None else None

    rows.append({
        "_id":              pos["id"],
        "Ticker":           sym,
        "Qté":              qty,
        "Prix achat (USD)": round(buy_usd, 2),
        "Prix actuel (USD)":round(cur_usd, 2)  if cur_usd  is not None else None,
        "Investi (USD)":    round(invested, 2),
        "Valeur act.(USD)": round(cur_val, 2)  if cur_val  is not None else None,
        "P&L (USD)":        round(pnl_abs, 2)  if pnl_abs  is not None else None,
        "P&L (%)":          round(pnl_pct, 2)  if pnl_pct  is not None else None,
        "Date achat":       pos.get("buy_date", ""),
        "Notes":            pos.get("notes", ""),
    })

df_pf = pd.DataFrame(rows)

# ─────────────────────────────────────────────
# Métriques globales
# ─────────────────────────────────────────────
total_invested = df_pf["Investi (USD)"].sum()
total_current  = df_pf["Valeur act.(USD)"].dropna().sum()
total_pnl      = total_current - df_pf.loc[df_pf["Valeur act.(USD)"].notna(), "Investi (USD)"].sum()
total_pnl_pct  = (total_pnl / df_pf.loc[df_pf["Valeur act.(USD)"].notna(), "Investi (USD)"].sum() * 100
                  if df_pf["Valeur act.(USD)"].notna().any() else 0)

m1, m2, m3, m4 = st.columns(4)
m1.metric("Positions",       len(positions))
m2.metric("Investi total",   f"${total_invested:,.2f}")
m3.metric("Valeur actuelle", f"${total_current:,.2f}", f"{total_pnl_pct:+.2f}%")
m4.metric("P&L total",       f"${total_pnl:+,.2f}",
          delta_color="normal" if total_pnl >= 0 else "inverse")

st.caption("💱 Tous les montants sont convertis en **USD** au taux de change actuel.")
st.divider()

# ─────────────────────────────────────────────
# Tableau des positions
# ─────────────────────────────────────────────
st.subheader("Mes positions")

display = df_pf.drop(columns=["_id"]).copy()

# ── Ligne TOTAL ────────────────────────────────────────────────
_total_row = pd.DataFrame([{
    "Ticker":           "── TOTAL ──",
    "Qté":              np.nan,
    "Prix achat (USD)": np.nan,
    "Prix actuel (USD)":np.nan,
    "Investi (USD)":    round(total_invested, 2),
    "Valeur act.(USD)": round(total_current, 2)  if total_current  else np.nan,
    "P&L (USD)":        round(total_pnl, 2)      if total_current  else np.nan,
    "P&L (%)":          round(total_pnl_pct, 2)  if total_current  else np.nan,
    "Date achat":       "",
    "Notes":            "",
}])
display_with_total = pd.concat([display, _total_row], ignore_index=True)
_total_idx = len(display_with_total) - 1


def _c_pnl(val):
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return ""
    try:
        return "color: #26a69a; font-weight:bold" if float(val) >= 0 else "color: #ef5350; font-weight:bold"
    except Exception:
        return ""


def _style_total_row(row):
    """Met la ligne TOTAL en gras avec un fond légèrement distinct."""
    if row.name == _total_idx:
        return ["font-weight:bold; background-color:#1e293b; border-top:2px solid #475569"] * len(row)
    return [""] * len(row)


styled = (
    display_with_total.style
    .apply(_style_total_row, axis=1)
    .applymap(_c_pnl, subset=["P&L (USD)", "P&L (%)"])
    .format({
        "Qté":              "{:.3f}",
        "Prix achat (USD)": "${:.2f}",
        "Prix actuel (USD)":"${:.2f}",
        "Investi (USD)":    "${:,.2f}",
        "Valeur act.(USD)": "${:,.2f}",
        "P&L (USD)":        "${:+,.2f}",
        "P&L (%)":          "{:+.2f}%",
    }, na_rep="—")
)
st.dataframe(styled, use_container_width=True, hide_index=True)

# ─────────────────────────────────────────────
# Suppression d'une position
# ─────────────────────────────────────────────
with st.expander("🗑 Supprimer une position"):
    options = {
        f"{r['Ticker']} — {r['Qté']} × {r['Prix achat (USD)']} ({r['Date achat']})": r["_id"]
        for _, r in df_pf.iterrows()
    }
    sel = st.selectbox("Choisir la position", list(options.keys()), label_visibility="collapsed")
    if st.button("Supprimer", type="secondary"):
        database.remove_position(options[sel])
        st.rerun()

st.divider()

# ─────────────────────────────────────────────
# Graphiques
# ─────────────────────────────────────────────
tab1, tab2 = st.tabs(["Répartition du portefeuille", "P&L par position"])

with tab1:
    valid = df_pf[df_pf["Valeur act."].notna()].copy()
    if not valid.empty:
        # Agréger par ticker (plusieurs lignes possible si DCA)
        agg = valid.groupby("Ticker")["Valeur act."].sum().reset_index()
        fig_pie = px.pie(
            agg,
            names="Ticker",
            values="Valeur act.",
            title="Répartition par ticker (valeur actuelle)",
            template="plotly_dark",
            hole=0.4,
        )
        fig_pie.update_traces(textposition="inside", textinfo="percent+label")
        fig_pie.update_layout(showlegend=True, legend=dict(orientation="h"))
        st.plotly_chart(fig_pie, use_container_width=True)
    else:
        st.info("Pas de cours disponibles pour afficher le graphique.")

with tab2:
    pnl_valid = df_pf[df_pf["P&L (%)"].notna()].copy()
    if not pnl_valid.empty:
        # Agréger si plusieurs lignes par ticker
        agg_pnl = (
            pnl_valid.groupby("Ticker")
            .agg(pnl_abs=("P&L", "sum"), investi=("Investi", "sum"))
            .assign(pnl_pct=lambda x: x["pnl_abs"] / x["investi"] * 100)
            .reset_index()
            .sort_values("pnl_pct")
        )
        fig_bar = px.bar(
            agg_pnl,
            x="Ticker",
            y="pnl_pct",
            title="P&L par ticker (%)",
            template="plotly_dark",
            color="pnl_pct",
            color_continuous_scale=["#ef5350", "#b0bec5", "#26a69a"],
            color_continuous_midpoint=0,
            labels={"pnl_pct": "P&L (%)"},
        )
        fig_bar.update_layout(coloraxis_showscale=False, showlegend=False)
        # Ligne zéro
        fig_bar.add_hline(y=0, line_dash="dot", line_color="gray", opacity=0.5)
        st.plotly_chart(fig_bar, use_container_width=True)
    else:
        st.info("Pas de cours disponibles pour calculer le P&L.")
