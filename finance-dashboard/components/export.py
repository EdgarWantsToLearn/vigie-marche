"""
Helpers pour l'export des données — CSV et PDF.
"""

import pandas as pd
from datetime import datetime


def df_to_csv_bytes(df: pd.DataFrame) -> bytes:
    """Convertit un DataFrame en bytes CSV (UTF-8 BOM pour compatibilité Excel)."""
    return df.to_csv(index=True, encoding="utf-8-sig").encode("utf-8-sig")


def backtest_to_pdf(
    metrics: dict, trades: pd.DataFrame, ticker: str, strategy: str, *, context: str | None = None,
) -> bytes:
    """
    Génère un rapport PDF de backtesting.
    Retourne les bytes du PDF.
    Nécessite fpdf2 (pip install fpdf2).
    """
    try:
        from fpdf import FPDF
    except ImportError:
        raise ImportError("fpdf2 non installé : pip install fpdf2")

    pdf = FPDF()
    pdf.add_page()
    pdf.set_auto_page_break(auto=True, margin=15)

    # ── En-tête ──────────────────────────────────────────────
    pdf.set_font("Helvetica", "B", 18)
    pdf.cell(0, 12, "Rapport de Backtesting", ln=True, align="C")
    pdf.set_font("Helvetica", "", 11)
    pdf.cell(0, 7, f"Ticker : {ticker}   |   Strategie : {strategy}", ln=True, align="C")
    pdf.cell(0, 7, f"Genere le {datetime.now().strftime('%d/%m/%Y a %H:%M')}", ln=True, align="C")
    if context:
        pdf.set_font("Helvetica", "", 9)
        pdf.multi_cell(0, 5, context, align="C")
    pdf.ln(8)

    # ── Métriques ─────────────────────────────────────────────
    pdf.set_font("Helvetica", "B", 13)
    pdf.cell(0, 9, "Metriques de performance", ln=True)
    pdf.set_font("Helvetica", "", 10)
    pdf.ln(2)

    metric_rows = [
        ("Rendement total",              f"{metrics.get('total_return_pct', 0):+.2f} %"),
        ("Buy & Hold (comparaison)",     f"{metrics.get('bh_return_pct', 0):+.2f} %"),
        ("Drawdown maximum",             f"{metrics.get('max_drawdown', 0):.2f} %"),
        ("Sharpe ratio",                 f"{metrics.get('sharpe_ratio', 0):.2f}"),
        ("Nombre de trades",             str(metrics.get("nb_trades", 0))),
        ("Win rate",                     f"{metrics.get('win_rate', 0):.1f} %"),
        ("Gain moyen / trade",           f"{metrics.get('avg_gain_pct', 0):.2f} %"),
        ("Capital initial",              f"{metrics.get('initial_capital', 0):,.0f}"),
        ("Valeur finale du portefeuille",f"{metrics.get('final_value', 0):,.2f}"),
    ]

    col_label = 110
    col_val   = 60
    pdf.set_fill_color(245, 245, 245)
    for i, (label, val) in enumerate(metric_rows):
        fill = i % 2 == 0
        pdf.cell(col_label, 8, label, border=1, fill=fill)
        pdf.cell(col_val,   8, val,   border=1, fill=fill, align="R", ln=True)

    pdf.ln(10)

    # ── Journal des trades ────────────────────────────────────
    if trades is not None and not trades.empty:
        pdf.set_font("Helvetica", "B", 13)
        pdf.cell(0, 9, "Journal des trades", ln=True)
        pdf.set_font("Helvetica", "B", 9)
        pdf.ln(2)

        headers    = ["Date entree", "Prix entree", "Date sortie", "Prix sortie", "Gain (%)"]
        col_widths = [36, 30, 36, 30, 26]

        for h, w in zip(headers, col_widths):
            pdf.cell(w, 7, h, border=1, align="C")
        pdf.ln()

        pdf.set_font("Helvetica", "", 9)
        for _, row in trades.iterrows():
            try:
                d_in  = pd.to_datetime(row.get("date_entree")).strftime("%d/%m/%Y")
            except Exception:
                d_in = ""
            try:
                d_out = pd.to_datetime(row.get("date_sortie")).strftime("%d/%m/%Y")
            except Exception:
                d_out = "En cours"

            p_in  = f"{row.get('prix_entree', 0):.2f}"  if pd.notna(row.get("prix_entree"))  else ""
            p_out = f"{row.get('prix_sortie', 0):.2f}"  if pd.notna(row.get("prix_sortie"))  else ""
            gain  = f"{row.get('gain_pct', 0):.2f}%"    if pd.notna(row.get("gain_pct"))     else ""

            for v, w in zip([d_in, p_in, d_out, p_out, gain], col_widths):
                pdf.cell(w, 6, v, border=1, align="C")
            pdf.ln()

    return bytes(pdf.output())
