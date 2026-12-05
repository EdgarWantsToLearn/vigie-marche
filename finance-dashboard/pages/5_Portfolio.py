"""
Page Portfolio — Suivez vos positions et votre P&L en temps réel.
"""

import streamlit as st
import pandas as pd
import plotly.express as px
from concurrent.futures import ThreadPoolExecutor
from datetime import date

from analysis.portfolio import currency_code, portfolio_totals, position_value, positive
from data import fetcher, database
from data.portfolio_fx import rate_to_eur
from components import ticker_picker
import config

st.set_page_config(page_title="Portfolio", page_icon="💼", layout="wide")

database.init_db()

st.title("💼 Portfolio virtuel")
st.caption("Suivez vos positions, leur valeur actuelle et votre P&L en temps réel.")

# ─────────────────────────────────────────────
# Formulaire d'ajout
# ─────────────────────────────────────────────
with st.expander("➕ Ajouter une position", expanded=not bool(database.get_portfolio())):

    # ── Sélection du ticker + métriques temps réel ────────────────
    _pf_ticker = ticker_picker.render_ticker_picker(
        key="pf",
        show_live_metrics=True,
    )

    # Prix courant pour pré-remplir le formulaire (cache partagé avec le composant)
    _cur_price = None
    _quote_currency = None
    if _pf_ticker:
        _df_live = fetcher.get_ohlcv(_pf_ticker, period="5d", interval="1d")
        _quote_currency = currency_code(fetcher.get_ticker_info(_pf_ticker).get("quote_currency"))
        if _quote_currency and not _df_live.empty and positive(_df_live["Close"].iloc[-1]):
            _cur_price = float(_df_live["Close"].iloc[-1])

    st.divider()

    # ── Formulaire de saisie ───────────────────────────────────────
    with st.form("add_position_form", clear_on_submit=True):
        c_qty, c_price, c_currency = st.columns(3)
        new_qty   = c_qty.number_input("Quantité", min_value=0.001, value=1.0, step=0.1, format="%.3f")
        new_price = c_price.number_input(
            "Prix d'achat",
            min_value=0.0,
            value=_cur_price,
            step=0.01,
            format="%.4f",
            help="Saisissez le montant par titre dans la devise d'achat indiquée.",
        )
        new_currency = c_currency.text_input(
            "Devise d'achat", value=_quote_currency or "", max_chars=3, placeholder="EUR",
            help="Code à trois lettres. Utilisez GBp pour un prix en pence et GBP pour un prix en livres.",
        )
        c_date, c_notes = st.columns(2)
        new_date  = c_date.date_input("Date d'achat", value=date.today(), max_value=date.today())
        new_notes = c_notes.text_input("Notes (optionnel)", placeholder="Ex : DCA, long terme…")
        submitted = st.form_submit_button("Ajouter la position", type="primary", use_container_width=True)
        if submitted:
            if not _pf_ticker:
                st.error("Veuillez sélectionner ou saisir un ticker.")
            elif not positive(new_qty) or not positive(new_price):
                st.error("Quantité et prix doivent être positifs.")
            elif currency_code(new_currency) is None:
                st.error("Indiquez la devise dans laquelle le prix d'achat a été saisi.")
            else:
                database.add_position(
                    _pf_ticker, new_qty, new_price, str(new_date), new_notes, buy_currency=new_currency,
                )
                st.toast(f"Position {_pf_ticker.upper()} ajoutée !", icon="✅")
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

    def _fetch(sym: str) -> tuple[str, float | None, dict]:
        df   = fetcher.get_ohlcv(sym, period="5d", interval="1d")
        info = fetcher.get_ticker_info(sym)
        last = float(df["Close"].iloc[-1]) if not df.empty else None
        return sym, last, info

    with ThreadPoolExecutor(max_workers=config.MAX_THREAD_WORKERS) as executor:
        for sym, last, info in executor.map(_fetch, tickers_uniques):
            prices[sym] = last
            infos[sym]  = info

# ─────────────────────────────────────────────
# Construction du DataFrame
# ─────────────────────────────────────────────
valuations = []
rows = []
for position in positions:
    ticker = position["ticker"]
    price = prices.get(ticker)
    quote_currency = currency_code(infos.get(ticker, {}).get("quote_currency"))
    buy_currency = currency_code(position.get("buy_currency"))
    values = position_value(position, price, quote_currency, rate_to_eur)
    valuations.append(values)
    rows.append({
        "Ticker": ticker,
        "Qté": position["quantity"],
        "Prix achat": position["buy_price"],
        "Devise achat": buy_currency or "Inconnue",
        "Cours": price if positive(price) else None,
        "Devise de cotation": quote_currency or "Inconnue",
        "Investi (EUR)": values["invested"],
        "Valeur actuelle (EUR)": values["current"],
        "P&L (EUR)": values["pnl"],
        "P&L (%)": values["pnl_pct"],
        "Date achat": position.get("buy_date"),
        "Notes": position.get("notes"),
    })

df_pf = pd.DataFrame(rows)
totals = portfolio_totals(valuations)


def metric_amount(value, signed=False):
    if value is None:
        return "—"
    return f"{value:+,.2f} €" if signed else f"{value:,.2f} €"


m1, m2, m3, m4 = st.columns(4)
m1.metric("Positions", len(positions))
for column, label, key in [(m2, "Investi", "invested"), (m3, "Valeur actuelle", "current"), (m4, "P&L", "pnl")]:
    count = totals[f"{key}_count"]
    title = label if count == len(positions) else f"{label} · {count}/{len(positions)} positions"
    pnl_percent = totals["pnl_pct"] if key == "pnl" else None
    column.metric(title, metric_amount(totals[key], signed=key == "pnl"),
                  delta=f"{pnl_percent:+.2f}%" if pnl_percent is not None else None)

st.caption("Le coût utilise le dernier taux disponible à la date d’achat ou dans les sept jours précédents. "
           "La valeur actuelle utilise le dernier taux des sept derniers jours. "
           "Le P&L porte sur les positions dont les deux montants sont disponibles.")
if any(row["Devise achat"] == "Inconnue" for row in rows):
    st.info("Les anciennes positions sans devise d’achat ont un coût et un P&L indéterminés.")
st.divider()

st.subheader("Mes positions")
display = df_pf.copy()
display.loc[len(display), ["Ticker", "Investi (EUR)", "Valeur actuelle (EUR)", "P&L (EUR)", "P&L (%)"]] = [
    "Total" if all(totals[f"{key}_count"] == len(positions) for key in ("invested", "current", "pnl"))
    else "Totaux partiels",
    totals["invested"], totals["current"], totals["pnl"], totals["pnl_pct"],
]


def pnl_style(value):
    if pd.isna(value):
        return ""
    return "color: #26a69a; font-weight:bold" if value >= 0 else "color: #ef5350; font-weight:bold"


styled = display.style.map(pnl_style, subset=["P&L (EUR)", "P&L (%)"]).format({
    "Qté": "{:.3f}",
    "Prix achat": "{:,.4f}",
    "Cours": "{:,.4f}",
    "Investi (EUR)": "{:,.2f} €",
    "Valeur actuelle (EUR)": "{:,.2f} €",
    "P&L (EUR)": "{:+,.2f} €",
    "P&L (%)": "{:+.2f}%",
}, na_rep="—")
st.dataframe(styled, use_container_width=True, hide_index=True)


def position_label(position):
    return (f"#{position['id']} · {position['ticker']} — {position['quantity']} × "
            f"{position['buy_price']} {position['buy_currency'] or ''} ({position['buy_date'] or 'date inconnue'})")


missing_currency = {position["id"]: position for position in positions if position["buy_currency"] is None}
if missing_currency:
    with st.expander("Renseigner une devise d’achat manquante"):
        with st.form("missing_buy_currency_form"):
            position_id = st.selectbox("Position", list(missing_currency),
                                       format_func=lambda key: position_label(missing_currency[key]))
            code = st.text_input("Devise d’achat d’origine", max_chars=3, placeholder="EUR",
                                 help="Saisissez la devise du prix d’achat enregistré. GBp désigne les pence.")
            if st.form_submit_button("Enregistrer la devise"):
                if currency_code(code) is None:
                    st.error("Indiquez un code de devise à trois lettres.")
                elif database.set_missing_position_currency(position_id, code):
                    st.toast("Devise d’achat enregistrée.")
                    st.rerun()
                else:
                    st.warning("Cette position a changé. Actualisez le portefeuille.")


with st.expander("🗑 Supprimer une position"):
    options = {position["id"]: position for position in positions}
    sel = st.selectbox("Choisir la position", list(options),
                       format_func=lambda key: position_label(options[key]), label_visibility="collapsed")
    if st.button("Supprimer", type="secondary"):
        database.remove_position(sel)
        st.rerun()

st.divider()

# ─────────────────────────────────────────────
# Graphiques
# ─────────────────────────────────────────────
tab1, tab2 = st.tabs(["Répartition du portefeuille", "P&L par position"])

with tab1:
    valid = df_pf[df_pf["Valeur actuelle (EUR)"].notna()].copy()
    if not valid.empty:
        # Agréger par ticker (plusieurs lignes possible si DCA)
        agg = valid.groupby("Ticker")["Valeur actuelle (EUR)"].sum().reset_index()
        fig_pie = px.pie(
            agg,
            names="Ticker",
            values="Valeur actuelle (EUR)",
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
            .agg(pnl_abs=("P&L (EUR)", "sum"), investi=("Investi (EUR)", "sum"))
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
        st.info("Aucune position ne dispose à la fois de son coût et de sa valeur actuelle en euros.")
