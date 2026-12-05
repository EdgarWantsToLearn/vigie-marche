"""
Page Reporting — Journal de trades + statistiques de performance
+ génération de rapports PDF hebdomadaires / trimestriels.
"""

import streamlit as st
import pandas as pd
import numpy as np
import plotly.graph_objects as go
import plotly.express as px
from datetime import date, datetime, timedelta

from data import database
from components.export import df_to_csv_bytes

st.set_page_config(page_title="Reporting", page_icon="📊", layout="wide")

database.init_db()

st.title("📊 Trade Journal & Reporting")
st.caption(
    "Journal de vos trades, statistiques d'exécution (slippage, win-rate) "
    "et génération de rapports PDF hebdomadaires / trimestriels."
)

# ─────────────────────────────────────────────
# Chargement des données
# ─────────────────────────────────────────────
portfolio = database.get_portfolio()
trades    = database.get_trades()

tab1, tab2, tab3 = st.tabs(["📖 Journal", "📈 Statistiques", "📄 Rapport PDF"])

# ═════════════════════════════════════════════
# TAB 1 — Journal
# ═════════════════════════════════════════════
with tab1:
    st.subheader("Journal de tous les trades")

    if not trades and not portfolio:
        st.info(
            "Aucun trade enregistré. Ajoutez des positions dans **Portfolio** "
            "ou analysez des exécutions dans **Best Execution**."
        )

    # ── Best Execution trades ────────────────
    if trades:
        st.markdown("#### Trades analysés (⚡ Best Execution)")

        def _c_slip(v) -> str:
            try:
                return "color: #26a69a; font-weight:bold" if float(v) < 0 else "color: #ef5350; font-weight:bold"
            except Exception:
                return ""

        df_be = pd.DataFrame(trades)
        disp_be = df_be[["ticker", "side", "quantity", "exec_price", "exec_date",
                          "vwap", "slippage_bps", "notes"]].copy()
        disp_be.columns = ["Ticker", "Sens", "Qté", "Prix exec.", "Date",
                            "VWAP", "Slippage (bps)", "Notes"]
        styled_be = (
            disp_be.style
            .map(_c_slip, subset=["Slippage (bps)"])
            .format({"Prix exec.": "{:.4f}", "VWAP": "{:.4f}",
                     "Slippage (bps)": "{:+.1f}", "Qté": "{:.3f}"}, na_rep="—")
        )
        st.dataframe(styled_be, use_container_width=True, hide_index=True)

    # ── Portfolio positions ──────────────────
    if portfolio:
        st.markdown("#### Positions (💼 Portfolio)")
        df_p = pd.DataFrame([{
            "Ticker":     p["ticker"],
            "Sens":       "Achat",
            "Qté":        p["quantity"],
            "Prix achat": p["buy_price"],
            "Date":       p.get("buy_date", ""),
            "Notes":      p.get("notes", ""),
        } for p in portfolio])
        st.dataframe(
            df_p.style.format({"Qté": "{:.3f}", "Prix achat": "{:.2f}"}, na_rep="—"),
            use_container_width=True, hide_index=True,
        )

    # ── Export CSV ───────────────────────────
    if trades or portfolio:
        all_rows = []
        for t in (trades or []):
            all_rows.append({
                "Ticker": t["ticker"], "Sens": t["side"], "Qté": t["quantity"],
                "Prix": t["exec_price"], "Date": t["exec_date"],
                "VWAP": t.get("vwap"), "Slippage (bps)": t.get("slippage_bps"),
                "Source": "Best Execution",
            })
        for p in (portfolio or []):
            all_rows.append({
                "Ticker": p["ticker"], "Sens": "Achat", "Qté": p["quantity"],
                "Prix": p["buy_price"], "Date": p["buy_date"],
                "VWAP": None, "Slippage (bps)": None,
                "Source": "Portfolio",
            })
        st.download_button(
            "⬇ Exporter le journal complet (CSV)",
            data=df_to_csv_bytes(pd.DataFrame(all_rows)),
            file_name="journal_trades.csv",
            mime="text/csv",
        )

# ═════════════════════════════════════════════
# TAB 2 — Statistiques
# ═════════════════════════════════════════════
with tab2:
    st.subheader("Statistiques de performance")

    if not trades:
        st.info(
            "Aucun trade Best Execution enregistré. "
            "Utilisez **⚡ Best Execution** pour analyser vos exécutions."
        )
    else:
        df_stats = pd.DataFrame(trades)
        df_stats["exec_date"]    = pd.to_datetime(df_stats["exec_date"])
        df_stats["slippage_bps"] = pd.to_numeric(df_stats["slippage_bps"], errors="coerce")

        avg_slip  = df_stats["slippage_bps"].mean()
        good_exec = int((df_stats["slippage_bps"] < 0).sum())
        bad_exec  = int((df_stats["slippage_bps"] >= 0).sum())
        win_rate  = good_exec / len(df_stats) * 100

        m1, m2, m3, m4 = st.columns(4)
        m1.metric("Trades analysés",   len(df_stats))
        m2.metric("Slippage moyen",     f"{avg_slip:+.1f} bps",
                  delta_color="normal" if avg_slip < 0 else "inverse")
        m3.metric("Bonnes exec.",        f"{good_exec} ({win_rate:.0f}%)")
        m4.metric("Mauvaises exec.",    str(bad_exec))

        st.divider()

        # Slippage moyen par ticker
        tick_stats = (
            df_stats.groupby("ticker")["slippage_bps"]
            .agg(mean="mean", count="count")
            .reset_index()
            .rename(columns={"ticker": "Ticker", "mean": "Slippage moy. (bps)", "count": "Nb trades"})
            .sort_values("Slippage moy. (bps)")
        )
        fig_slip = px.bar(
            tick_stats, x="Ticker", y="Slippage moy. (bps)",
            color="Slippage moy. (bps)",
            color_continuous_scale=["#ef5350", "#b0bec5", "#26a69a"],
            color_continuous_midpoint=0,
            template="plotly_dark",
            title="Slippage moyen par ticker vs VWAP (bps)",
        )
        fig_slip.add_hline(y=0, line_dash="dot", line_color="gray", opacity=0.5)
        fig_slip.update_layout(coloraxis_showscale=False)
        st.plotly_chart(fig_slip, use_container_width=True)

        # Timeline slippage
        df_tl = df_stats.sort_values("exec_date")
        fig_tl = go.Figure()
        fig_tl.add_trace(go.Bar(
            x=df_tl["exec_date"], y=df_tl["slippage_bps"],
            marker_color=["#26a69a" if x < 0 else "#ef5350" for x in df_tl["slippage_bps"]],
            name="Slippage (bps)",
        ))
        fig_tl.add_hline(y=0, line_dash="dot", line_color="gray", opacity=0.5)
        cumavg = df_tl["slippage_bps"].expanding().mean()
        fig_tl.add_trace(go.Scatter(
            x=df_tl["exec_date"], y=cumavg,
            mode="lines", name="Moy. cumulative",
            line=dict(color="#ffca28", width=2, dash="dash"),
        ))
        fig_tl.update_layout(
            template="plotly_dark", height=300,
            title="Historique du slippage",
            legend=dict(orientation="h"),
        )
        st.plotly_chart(fig_tl, use_container_width=True)

        # Répartition par sens
        side_stats = (
            df_stats.groupby("side")["slippage_bps"]
            .agg(["mean", "count"])
            .reset_index()
            .rename(columns={"side": "Sens", "mean": "Slippage moy. (bps)", "count": "Nb trades"})
        )
        st.dataframe(
            side_stats.style.format({"Slippage moy. (bps)": "{:+.1f}"}),
            use_container_width=False, hide_index=True,
        )

    # ── Résumé portfolio ─────────────────────
    if portfolio:
        st.divider()
        st.markdown("#### Résumé du portefeuille par ticker")
        df_p = pd.DataFrame(portfolio)
        by_ticker = (
            df_p.groupby("ticker")
            .apply(lambda g: pd.Series({
                "Qté totale":  g["quantity"].sum(),
                "Prix moy.":   (g["quantity"] * g["buy_price"]).sum() / g["quantity"].sum(),
                "Investi":     (g["quantity"] * g["buy_price"]).sum(),
                "Nb lignes":   len(g),
            }))
            .reset_index()
            .rename(columns={"ticker": "Ticker"})
            .sort_values("Investi", ascending=False)
        )
        st.dataframe(
            by_ticker.style.format({
                "Qté totale": "{:.3f}", "Prix moy.": "{:.2f}",
                "Investi": "{:,.2f}", "Nb lignes": "{:.0f}",
            }),
            use_container_width=True, hide_index=True,
        )

# ═════════════════════════════════════════════
# TAB 3 — Rapport PDF
# ═════════════════════════════════════════════
with tab3:
    st.subheader("Générer un rapport PDF")

    rep_type  = st.selectbox("Type de rapport", ["Hebdomadaire", "Trimestriel", "Annuel"])
    rep_date  = st.date_input("Date de référence", value=date.today())
    rep_notes = st.text_area(
        "Commentaires à inclure",
        placeholder="Ex : Semaine marquée par une forte volatilité sur les valeurs technologiques…",
        height=100,
    )

    if st.button("📄 Générer le rapport PDF", type="primary"):
        try:
            from fpdf import FPDF

            if rep_type == "Hebdomadaire":
                period_label = (
                    f"Semaine du {(rep_date - timedelta(days=7)).strftime('%d/%m/%Y')} "
                    f"au {rep_date.strftime('%d/%m/%Y')}"
                )
            elif rep_type == "Trimestriel":
                period_label = f"Trimestre — {rep_date.strftime('%m/%Y')}"
            else:
                period_label = f"Année {rep_date.year}"

            pdf = FPDF()
            pdf.add_page()

            # ── En-tête ──────────────────────────────
            pdf.set_font("Helvetica", "B", 18)
            pdf.cell(0, 10, f"Rapport {rep_type} — Trading & Execution", ln=True, align="C")
            pdf.set_font("Helvetica", size=11)
            pdf.cell(0, 8, period_label, ln=True, align="C")
            pdf.cell(0, 6, f"Généré le {datetime.now().strftime('%d/%m/%Y à %H:%M')}", ln=True, align="C")
            pdf.ln(6)

            # ── Section Portefeuille ──────────────────
            if portfolio:
                pdf.set_font("Helvetica", "B", 13)
                pdf.cell(0, 8, "1. Portefeuille", ln=True)
                pdf.set_font("Helvetica", size=10)
                total_inv = sum(p["quantity"] * p["buy_price"] for p in portfolio)
                pdf.cell(0, 6, f"Nombre de positions : {len(portfolio)}", ln=True)
                pdf.cell(0, 6, f"Capital investi total : {total_inv:,.2f}", ln=True)
                pdf.ln(3)

                pdf.set_font("Helvetica", "B", 9)
                for col, w in [("Ticker", 30), ("Qté", 22), ("Prix achat", 30),
                                ("Investi", 32), ("Date", 30)]:
                    pdf.cell(w, 7, col, border=1)
                pdf.ln()

                pdf.set_font("Helvetica", size=9)
                for p in portfolio:
                    inv = p["quantity"] * p["buy_price"]
                    pdf.cell(30, 6, str(p["ticker"]),            border=1)
                    pdf.cell(22, 6, f"{p['quantity']:.3f}",      border=1)
                    pdf.cell(30, 6, f"{p['buy_price']:.2f}",     border=1)
                    pdf.cell(32, 6, f"{inv:,.2f}",               border=1)
                    pdf.cell(30, 6, str(p.get("buy_date", "")),  border=1)
                    pdf.ln()
                pdf.ln(5)

            # ── Section Best Execution ────────────────
            if trades:
                df_t   = pd.DataFrame(trades)
                avg_s  = pd.to_numeric(df_t["slippage_bps"], errors="coerce").mean()
                good_n = int((pd.to_numeric(df_t["slippage_bps"], errors="coerce") < 0).sum())

                pdf.set_font("Helvetica", "B", 13)
                pdf.cell(0, 8, "2. Analyses Best Execution (MiFID II Art. 27)", ln=True)
                pdf.set_font("Helvetica", size=10)
                pdf.cell(0, 6, f"Trades analysés : {len(trades)}", ln=True)
                pdf.cell(0, 6, f"Slippage moyen vs VWAP : {avg_s:+.1f} bps", ln=True)
                pdf.cell(0, 6, f"Exécutions qualité : {good_n}/{len(trades)} ({good_n/len(trades)*100:.0f}%)", ln=True)
                pdf.ln(3)

                pdf.set_font("Helvetica", "B", 9)
                for col, w in [("Ticker", 24), ("Sens", 18), ("Prix exec.", 28),
                                ("VWAP", 28), ("Slippage (bps)", 34), ("Date", 28)]:
                    pdf.cell(w, 7, col, border=1)
                pdf.ln()

                pdf.set_font("Helvetica", size=9)
                for t in trades:
                    slip = t.get("slippage_bps")
                    pdf.cell(24, 6, str(t["ticker"]),                                  border=1)
                    pdf.cell(18, 6, str(t["side"]),                                    border=1)
                    pdf.cell(28, 6, f"{t['exec_price']:.4f}",                          border=1)
                    pdf.cell(28, 6, f"{t['vwap']:.4f}" if t.get("vwap") else "—",     border=1)
                    pdf.cell(34, 6, f"{slip:+.1f}" if slip is not None else "—",       border=1)
                    pdf.cell(28, 6, str(t.get("exec_date", "")),                       border=1)
                    pdf.ln()
                pdf.ln(5)

            # ── Commentaires ─────────────────────────
            if rep_notes.strip():
                pdf.set_font("Helvetica", "B", 13)
                pdf.cell(0, 8, "3. Commentaires", ln=True)
                pdf.set_font("Helvetica", size=10)
                pdf.multi_cell(0, 6, rep_notes.strip())
                pdf.ln(3)

            # ── Pied de page ─────────────────────────
            pdf.set_font("Helvetica", "I", 8)
            pdf.cell(0, 8, "Document généré automatiquement — Usage interne uniquement.", ln=True, align="C")

            pdf_bytes = bytes(pdf.output())
            st.download_button(
                "⬇ Télécharger le rapport PDF",
                data=pdf_bytes,
                file_name=f"rapport_{rep_type.lower()}_{rep_date.strftime('%Y%m%d')}.pdf",
                mime="application/pdf",
                use_container_width=True,
            )
            st.success("✅ Rapport généré avec succès !")

        except ImportError:
            st.warning("fpdf2 non installé : `pip install fpdf2`")
        except Exception as e:
            st.error(f"Erreur lors de la génération : {e}")
