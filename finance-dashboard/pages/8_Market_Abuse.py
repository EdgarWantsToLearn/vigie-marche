"""
Page Market Abuse Monitor — Détectez les anomalies de volume et de prix
susceptibles de signaler des abus de marché (MAR — Règlement EU 596/2014).
"""

import streamlit as st
import pandas as pd
import numpy as np
import plotly.graph_objects as go
from concurrent.futures import ThreadPoolExecutor, as_completed

from data import fetcher, tickers as ticker_catalog
import config

st.set_page_config(page_title="Market Abuse Monitor", page_icon="🚨", layout="wide")

st.title("🚨 Market Abuse Monitor")
st.caption(
    "Identifiez les anomalies de volume et de cours pouvant signaler des abus de marché "
    "(MAR — Règlement EU n° 596/2014)."
)

# ─────────────────────────────────────────────
# Sélection des tickers
# ─────────────────────────────────────────────
st.subheader("1. Sélectionner les titres à surveiller")

# Options par région
_all_opts = {
    region: [(sym, f"{sym} — {name}") for sym, name in items]
    for region, items in ticker_catalog.TICKERS.items()
}

def _ma_all():
    for region, opts in _all_opts.items():
        st.session_state[f"ma_ms_{region}"] = [sym for sym, _ in opts]

def _ma_none():
    for region in _all_opts:
        st.session_state[f"ma_ms_{region}"] = []

col_sel, col_cfg = st.columns([2, 1])

with col_sel:
    b1, b2, _ = st.columns([1, 1, 4])
    b1.button("☑ Tout",  on_click=_ma_all,  key="ma_btn_all",  use_container_width=True)
    b2.button("☐ Aucun", on_click=_ma_none, key="ma_btn_none", use_container_width=True)

    tabs = st.tabs(list(_all_opts.keys()))
    for tab, (region, opts) in zip(tabs, _all_opts.items()):
        with tab:
            st.multiselect(
                "Tickers",
                options=[sym for sym, _ in opts],
                format_func=lambda s, o=opts: next((lbl for sym, lbl in o if sym == s), s),
                key=f"ma_ms_{region}",
                label_visibility="collapsed",
            )

with col_cfg:
    st.markdown("**Tickers personnalisés**")
    ma_custom_raw = st.text_area(
        "Un ticker par ligne", placeholder="AAPL\nMC.PA", height=100, key="ma_custom"
    )
    ma_custom = {s for t in ma_custom_raw.splitlines() if (s := fetcher.sanitize_ticker(t))}

    st.divider()
    st.markdown("**Paramètres de détection**")
    vol_threshold = st.slider(
        "Volume anormal (× moy. 20j)", 1.5, 10.0, 3.0, step=0.5,
        help="Alerte si le volume du jour dépasse N fois la moyenne des 20 derniers jours"
    )
    ret_zscore_th = st.slider(
        "Rendement anormal (Z-score)", 1.0, 5.0, 2.5, step=0.25,
        help="Alerte si le rendement journalier dépasse N écarts-types par rapport à la moyenne 20j"
    )
    ma_period = st.selectbox("Période d'analyse", list(config.PERIODS.keys()), index=4, key="ma_period")

ma_selected = set()
for region in _all_opts:
    ma_selected.update(st.session_state.get(f"ma_ms_{region}", []))
all_ma = sorted(ma_selected | ma_custom)

st.info(f"**{len(all_ma)} titre(s) sélectionné(s)**")

if len(all_ma) == 0:
    st.warning("Sélectionnez au moins un titre.")
    st.stop()

if not st.button("🔍 Lancer la surveillance", type="primary"):
    st.stop()

# ─────────────────────────────────────────────
# Scan
# ─────────────────────────────────────────────
def _scan(sym: str) -> dict:
    try:
        df = fetcher.get_ohlcv(sym, period=config.PERIODS[ma_period], interval="1d")
        if df.empty or len(df) < 21:
            return {"ticker": sym, "error": "Données insuffisantes (< 21 jours)"}

        vol_avg20  = df["Volume"].rolling(20).mean()
        ret_series = df["Close"].pct_change()
        ret_mean20 = ret_series.rolling(20).mean()
        ret_std20  = ret_series.rolling(20).std()

        last_vol = float(df["Volume"].iloc[-1])
        last_ret = float(ret_series.iloc[-1]) * 100
        avg_vol  = float(vol_avg20.iloc[-1])

        vol_ratio = last_vol / avg_vol if avg_vol > 0 else 1.0
        ret_z     = (
            float((ret_series.iloc[-1] - ret_mean20.iloc[-1]) / ret_std20.iloc[-1])
            if float(ret_std20.iloc[-1]) > 0 else 0.0
        )

        alerts = []
        if vol_ratio >= vol_threshold:
            alerts.append(f"Volume ×{vol_ratio:.1f}")
        if abs(ret_z) >= ret_zscore_th:
            alerts.append(f"Z={ret_z:+.1f}σ")

        info     = fetcher.get_ticker_info(sym)
        currency = info.get("currency", "USD")
        last_usd = fetcher.to_usd(float(df["Close"].iloc[-1]), currency)

        return {
            "ticker":     sym,
            "last_price": last_usd if last_usd is not None else float(df["Close"].iloc[-1]),
            "return_pct": last_ret,
            "z_score":    ret_z,
            "vol_ratio":  vol_ratio,
            "alert":      " | ".join(alerts) if alerts else "—",
            "risk_level": "🔴 Élevé" if len(alerts) >= 2 else ("🟡 Moyen" if len(alerts) == 1 else "🟢 Normal"),
            "df":         df,
        }
    except Exception as e:
        return {"ticker": sym, "error": str(e)[:80]}


results_ma: list[dict] = []
errors_ma:  list[dict] = []

with st.spinner(f"Surveillance de {len(all_ma)} titre(s)…"):
    progress = st.progress(0)
    done = 0
    with ThreadPoolExecutor(max_workers=config.MAX_THREAD_WORKERS) as executor:
        futures = {executor.submit(_scan, sym): sym for sym in all_ma}
        for future in as_completed(futures):
            r = future.result()
            done += 1
            progress.progress(done / len(all_ma))
            (errors_ma if "error" in r else results_ma).append(r)
progress.empty()

if errors_ma:
    with st.expander(f"⚠️ {len(errors_ma)} erreur(s)"):
        for e in errors_ma:
            st.write(f"**{e['ticker']}** — {e.get('error', '?')}")

# ─────────────────────────────────────────────
# Résultats
# ─────────────────────────────────────────────
st.subheader("2. Résultats de la surveillance")

alerts_found = [r for r in results_ma if r["alert"] != "—"]

mc1, mc2, mc3 = st.columns(3)
mc1.metric("Titres scannés", len(results_ma))
mc2.metric("🔴 Alertes",     len(alerts_found),
           delta_color="inverse" if alerts_found else "off")
mc3.metric("🟢 Normaux",     len(results_ma) - len(alerts_found))

if alerts_found:
    st.error(f"🚨 **{len(alerts_found)} alerte(s) détectée(s)** — Patterns de volume/prix anormaux")

# Tableau
table_rows = [
    {
        "Ticker":        r["ticker"],
        "Prix (USD)":    round(r["last_price"], 2),
        "Rendement (%)": round(r["return_pct"], 2),
        "Z-score":       round(r["z_score"], 2),
        "Vol. ratio":    round(r["vol_ratio"], 2),
        "Alerte":        r["alert"],
        "Niveau":        r["risk_level"],
    }
    for r in results_ma
]
df_ma = (
    pd.DataFrame(table_rows)
    .sort_values("Vol. ratio", ascending=False)
    .reset_index(drop=True)
)

def _c_ret(v) -> str:
    try:
        return "color: #26a69a" if float(v) >= 0 else "color: #ef5350"
    except Exception:
        return ""

def _c_alert(v: str) -> str:
    return "background-color: rgba(239,83,80,0.2); font-weight:bold" if v != "—" else ""

def _c_vol(v) -> str:
    try:
        f = float(v)
        if f >= vol_threshold:        return "color: #ef5350; font-weight:bold"
        if f >= vol_threshold * 0.7:  return "color: #ffca28"
        return ""
    except Exception:
        return ""

styled_ma = (
    df_ma.style
    .map(_c_ret,   subset=["Rendement (%)"])
    .map(_c_alert, subset=["Alerte"])
    .map(_c_vol,   subset=["Vol. ratio"])
    .format({
        "Prix (USD)":    "${:.2f}",
        "Rendement (%)": "{:+.2f}%",
        "Z-score":       "{:+.2f}",
        "Vol. ratio":    "{:.2f}×",
    }, na_rep="—")
)
st.dataframe(styled_ma, use_container_width=True, hide_index=True)

# ─────────────────────────────────────────────
# Timeline d'inspection
# ─────────────────────────────────────────────
if alerts_found:
    st.divider()
    st.subheader("3. Inspection détaillée")

    alert_sym  = st.selectbox(
        "Ticker à inspecter",
        [r["ticker"] for r in alerts_found],
        key="ma_inspect",
    )
    alert_data = next((r for r in alerts_found if r["ticker"] == alert_sym), None)

    if alert_data:
        df_tl   = alert_data["df"].copy()
        vol_avg = df_tl["Volume"].rolling(20).mean()
        ret_s   = df_tl["Close"].pct_change()
        ret_m   = ret_s.rolling(20).mean()
        ret_std = ret_s.rolling(20).std()
        zscore  = ((ret_s - ret_m) / ret_std).fillna(0)

        # Volume
        vol_colors = [
            "#ef5350" if float(df_tl["Volume"].iloc[i]) > float(vol_avg.iloc[i]) * vol_threshold
            else "#546e7a"
            for i in range(len(df_tl))
        ]
        fig_vol = go.Figure()
        fig_vol.add_trace(go.Bar(
            x=df_tl.index, y=df_tl["Volume"],
            marker_color=vol_colors, name="Volume", opacity=0.8,
        ))
        fig_vol.add_trace(go.Scatter(
            x=df_tl.index, y=vol_avg,
            mode="lines", name=f"Moy. 20j",
            line=dict(color="#ffca28", width=1.5, dash="dash"),
        ))
        fig_vol.update_layout(
            template="plotly_dark", height=260,
            title=f"Volume — {alert_sym} (rouge = anomalie > ×{vol_threshold})",
            legend=dict(orientation="h"),
        )
        st.plotly_chart(fig_vol, use_container_width=True)

        # Z-score rendements
        z_colors = [
            "#ef5350" if abs(float(z)) >= ret_zscore_th else "#546e7a"
            for z in zscore
        ]
        fig_z = go.Figure()
        fig_z.add_trace(go.Bar(x=df_tl.index, y=zscore, marker_color=z_colors, name="Z-score"))
        fig_z.add_hline(y= ret_zscore_th, line_dash="dash", line_color="#ef5350", opacity=0.7,
                        annotation_text=f"+{ret_zscore_th}σ")
        fig_z.add_hline(y=-ret_zscore_th, line_dash="dash", line_color="#ef5350", opacity=0.7,
                        annotation_text=f"-{ret_zscore_th}σ")
        fig_z.add_hline(y=0, line_dash="dot", line_color="gray", opacity=0.4)
        fig_z.update_layout(
            template="plotly_dark", height=220,
            title=f"Z-score rendement — {alert_sym}",
            showlegend=False,
        )
        st.plotly_chart(fig_z, use_container_width=True)

st.divider()
st.caption(
    "**Référence légale** : Règlement (EU) n° 596/2014 — Market Abuse Regulation (MAR). "
    "Surveille les opérations d'initiés, manipulations de marché et divulgations illicites. "
    "Les alertes générées ici sont indicatives et ne constituent pas une décision réglementaire."
)
