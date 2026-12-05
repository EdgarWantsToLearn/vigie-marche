"""
Composants graphiques Plotly.
Génère les graphiques interactifs affichés dans Streamlit.
"""

import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots


def candlestick_chart(df: pd.DataFrame, ticker: str) -> go.Figure:
    """
    Graphique en bougies japonaises avec volume et indicateurs superposés.
    """
    has_indicators = "SMA_20" in df.columns

    # 2 lignes : prix + RSI ; ou 3 lignes si MACD aussi présent
    rows = 2 if "RSI" in df.columns else 1
    row_heights = [0.6, 0.2, 0.2] if rows == 3 else [0.75, 0.25]

    fig = make_subplots(
        rows=rows,
        cols=1,
        shared_xaxes=True,
        vertical_spacing=0.03,
        row_heights=row_heights[:rows],
    )

    # --- Bougies ---
    fig.add_trace(
        go.Candlestick(
            x=df.index,
            open=df["Open"],
            high=df["High"],
            low=df["Low"],
            close=df["Close"],
            name=ticker,
            increasing_line_color="#26a69a",
            decreasing_line_color="#ef5350",
        ),
        row=1, col=1,
    )

    # --- Moyennes mobiles ---
    if has_indicators:
        if "SMA_20" in df.columns:
            fig.add_trace(
                go.Scatter(x=df.index, y=df["SMA_20"], name="SMA 20",
                           line=dict(color="#f39c12", width=1.5)),
                row=1, col=1,
            )
        if "SMA_50" in df.columns:
            fig.add_trace(
                go.Scatter(x=df.index, y=df["SMA_50"], name="SMA 50",
                           line=dict(color="#3498db", width=1.5)),
                row=1, col=1,
            )
        if "BB_upper" in df.columns:
            fig.add_trace(
                go.Scatter(x=df.index, y=df["BB_upper"], name="BB Sup",
                           line=dict(color="rgba(150,150,150,0.5)", dash="dot")),
                row=1, col=1,
            )
            fig.add_trace(
                go.Scatter(x=df.index, y=df["BB_lower"], name="BB Inf",
                           line=dict(color="rgba(150,150,150,0.5)", dash="dot"),
                           fill="tonexty", fillcolor="rgba(150,150,150,0.05)"),
                row=1, col=1,
            )

    # --- RSI ---
    if "RSI" in df.columns and rows >= 2:
        fig.add_trace(
            go.Scatter(x=df.index, y=df["RSI"], name="RSI",
                       line=dict(color="#9b59b6", width=1.5)),
            row=2, col=1,
        )
        fig.add_hline(y=70, line_dash="dash", line_color="red", row=2, col=1)
        fig.add_hline(y=30, line_dash="dash", line_color="green", row=2, col=1)

    # --- Layout ---
    fig.update_layout(
        title=f"{ticker} — Analyse Technique",
        template="plotly_dark",
        xaxis_rangeslider_visible=False,
        legend=dict(orientation="h", yanchor="bottom", y=1.02, xanchor="right", x=1),
        margin=dict(l=40, r=20, t=60, b=20),
        height=600,
    )
    fig.update_yaxes(title_text="Prix", row=1, col=1)
    if rows >= 2:
        fig.update_yaxes(title_text="RSI", row=2, col=1, range=[0, 100])

    return fig
