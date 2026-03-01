"""
Page Pricer — Pricer d'options Black-Scholes + Détecteur d'arbitrage / spread stationnaire.
"""

import math
import streamlit as st
import numpy as np
import pandas as pd
import plotly.graph_objects as go

from data import fetcher, tickers as ticker_catalog
import config

st.set_page_config(page_title="Pricer", page_icon="🧮", layout="wide")

st.title("🧮 Pricer & Arbitrage")
st.caption(
    "Pricez des options via Black-Scholes et détectez les divergences anormales entre actifs corrélés."
)

# ─────────────────────────────────────────────
# Black-Scholes (implémentation pure stdlib)
# ─────────────────────────────────────────────

def _ncdf(x: float) -> float:
    """Cumulative distribution function de la loi normale standard."""
    return 0.5 * math.erfc(-x / math.sqrt(2))

def _npdf(x: float) -> float:
    """Probability density function de la loi normale standard."""
    return math.exp(-0.5 * x * x) / math.sqrt(2 * math.pi)

def bs_price(S: float, K: float, T: float, r: float, sigma: float, kind: str = "call"):
    """
    Prix Black-Scholes et Greeks pour un call ou put européen.
    Retourne : (price, delta, gamma, theta, vega, rho)
    """
    if T <= 0 or sigma <= 0:
        intrinsic = max(S - K, 0) if kind == "call" else max(K - S, 0)
        return intrinsic, (1.0 if intrinsic > 0 else 0.0), 0.0, 0.0, 0.0, 0.0

    sqrtT = math.sqrt(T)
    d1 = (math.log(S / K) + (r + 0.5 * sigma ** 2) * T) / (sigma * sqrtT)
    d2 = d1 - sigma * sqrtT
    disc = math.exp(-r * T)

    if kind == "call":
        price = S * _ncdf(d1) - K * disc * _ncdf(d2)
        delta = _ncdf(d1)
        rho   = K * T * disc * _ncdf(d2) / 100
    else:
        price = K * disc * _ncdf(-d2) - S * _ncdf(-d1)
        delta = _ncdf(d1) - 1
        rho   = -K * T * disc * _ncdf(-d2) / 100

    gamma = _npdf(d1) / (S * sigma * sqrtT)
    theta = (
        -(S * _npdf(d1) * sigma) / (2 * sqrtT)
        - r * K * disc * (_ncdf(d2) if kind == "call" else _ncdf(-d2))
    ) / 365
    vega = S * _npdf(d1) * sqrtT / 100

    return price, delta, gamma, theta, vega, rho


# ─────────────────────────────────────────────
# Catalogue partagé
# ─────────────────────────────────────────────
_pairs = [(sym, f"{sym} — {name}") for items in ticker_catalog.TICKERS.values() for sym, name in items]
_pairs.sort(key=lambda x: x[1].lower())
_opts  = [s for s, _ in _pairs]
_fmt   = lambda s: next((lbl for sym, lbl in _pairs if sym == s), s)

# ─────────────────────────────────────────────
# Volatilité implicite — Newton-Raphson
# ─────────────────────────────────────────────

def implied_vol(
    market_price: float, S: float, K: float, T: float, r: float,
    kind: str = "call", tol: float = 1e-6, max_iter: int = 300
) -> float | None:
    """
    Calcule la volatilité implicite par Newton-Raphson.
    - On cherche σ tel que BS(S, K, T, r, σ, kind) = market_price.
    - Dérivée utilisée : vega = dBS/dσ = S × ϕ(d1) × √T
    - Retourne None si pas de solution (prix hors bornes d'arbitrage).
    """
    # Borne inférieure d'arbitrage
    disc = math.exp(-r * T)
    lower = max(0.0, S - K * disc) if kind == "call" else max(0.0, K * disc - S)
    upper = S if kind == "call" else K * disc
    if market_price <= lower or market_price >= upper:
        return None

    sigma = 0.25  # estimation initiale : 25 %
    for _ in range(max_iter):
        price, _, _, _, vega_scaled, _ = bs_price(S, K, T, r, sigma, kind)
        vega_actual = vega_scaled * 100          # dBS/dσ (σ en fraction, ex: 0.25)
        diff = price - market_price
        if abs(diff) < tol:
            return sigma
        if abs(vega_actual) < 1e-15:
            break
        sigma -= diff / vega_actual
        sigma  = max(1e-7, min(sigma, 5.0))      # borne [~0%, 500%]
    return sigma if sigma > 0 else None


tab1, tab2, tab3 = st.tabs(["🧮 Black-Scholes", "📉 Volatilité implicite", "⚖️ Arbitrage / Spread"])

# ═════════════════════════════════════════════
# TAB 1 — Black-Scholes
# ═════════════════════════════════════════════
with tab1:
    st.subheader("Pricer d'options — Black-Scholes")

    col_in, col_out = st.columns([1, 1])

    with col_in:
        st.markdown("**Sous-jacent**")
        _bs_sym = st.selectbox(
            "Charger le prix spot automatiquement",
            options=_opts, format_func=_fmt,
            index=None, placeholder="Tapez un nom ou un symbole…",
            key="bs_ticker",
        )
        _spot_default = 100.0
        if _bs_sym:
            _df_bs = fetcher.get_ohlcv(_bs_sym, period="5d", interval="1d")
            if not _df_bs.empty:
                _spot_default = float(_df_bs["Close"].iloc[-1])

        c1, c2 = st.columns(2)
        S = c1.number_input("Prix spot (S)", value=round(_spot_default, 2), min_value=0.01, step=1.0, format="%.2f")
        K = c2.number_input("Strike (K)",    value=round(_spot_default, 2), min_value=0.01, step=1.0, format="%.2f")

        c3, c4 = st.columns(2)
        T_days  = c3.number_input("Maturité (jours)", value=30, min_value=1, max_value=1825)
        T       = T_days / 365
        sigma_p = c4.slider("Volatilité implicite (%)", 1, 150, 25)
        sigma   = sigma_p / 100

        r_p  = st.slider("Taux sans risque (%)", 0.0, 10.0, 3.5, step=0.1)
        r    = r_p / 100
        kind = st.radio("Type d'option", ["Call", "Put"], horizontal=True).lower()

    with col_out:
        price, delta, gamma, theta, vega, rho = bs_price(S, K, T, r, sigma, kind)

        moneyness = "ATM" if abs(S / K - 1) < 0.01 else (
            "ITM" if (kind == "call" and S > K) or (kind == "put" and S < K) else "OTM"
        )

        st.markdown("**Résultats**")
        mc1, mc2 = st.columns(2)
        mc1.metric("Prime théorique", f"{price:.4f}")
        mc2.metric("Moneyness", moneyness)

        st.markdown("**Greeks**")
        g1, g2, g3 = st.columns(3)
        g1.metric("Δ Delta", f"{delta:+.4f}",   help="Sensibilité au prix du sous-jacent")
        g2.metric("Γ Gamma", f"{gamma:.6f}",     help="Taux de variation du delta")
        g3.metric("Θ Theta", f"{theta:+.4f}/j",  help="Déclin temporel quotidien")
        g4, g5 = st.columns(2)
        g4.metric("ν Vega", f"{vega:.4f}/1%σ",   help="Sensibilité à la volatilité")
        g5.metric("ρ Rho",  f"{rho:+.4f}/1%r",   help="Sensibilité au taux sans risque")

        # Payoff à l'échéance
        st.markdown("**Profil payoff à l'échéance**")
        spot_range = np.linspace(S * 0.5, S * 1.5, 300)
        payoff = (np.maximum(spot_range - K, 0) if kind == "call" else np.maximum(K - spot_range, 0)) - price

        fig_pay = go.Figure()
        fig_pay.add_trace(go.Scatter(
            x=spot_range, y=payoff, mode="lines",
            line=dict(color="#26c6da", width=2),
            fill="tozeroy", fillcolor="rgba(38,198,218,0.08)",
        ))
        fig_pay.add_hline(y=0, line_dash="dot",  line_color="gray",    opacity=0.5)
        fig_pay.add_vline(x=S, line_dash="dash", line_color="#ffca28", opacity=0.7,
                          annotation_text="Spot", annotation_position="top right")
        fig_pay.add_vline(x=K, line_dash="dash", line_color="#ef5350", opacity=0.7,
                          annotation_text="Strike", annotation_position="top left")
        fig_pay.update_layout(
            template="plotly_dark", height=250,
            xaxis_title="Prix sous-jacent à l'échéance",
            yaxis_title="P&L", showlegend=False,
            margin=dict(t=10, b=30),
        )
        st.plotly_chart(fig_pay, use_container_width=True)

    # Heatmap sensibilité Prix × Volatilité
    st.divider()
    st.subheader("Heatmap sensibilité — Prix × Volatilité")

    spot_vals = np.linspace(S * 0.75, S * 1.25, 12)
    vol_vals  = np.linspace(max(5, sigma_p - 15), sigma_p + 15, 12)
    hmap      = np.array([[bs_price(s, K, T, r, v / 100, kind)[0] for s in spot_vals] for v in vol_vals])

    fig_h = go.Figure(go.Heatmap(
        z=hmap,
        x=[f"{v:.1f}" for v in spot_vals],
        y=[f"{v:.0f}%" for v in vol_vals],
        colorscale="RdYlGn",
        text=[[f"{x:.3f}" for x in row] for row in hmap],
        texttemplate="%{text}",
        showscale=True,
    ))
    fig_h.update_layout(
        template="plotly_dark", height=380,
        xaxis_title="Prix spot", yaxis_title="Volatilité implicite",
    )
    st.plotly_chart(fig_h, use_container_width=True)

# ═════════════════════════════════════════════
# TAB 2 — Volatilité implicite
# ═════════════════════════════════════════════
with tab2:
    st.subheader("Calcul de la volatilité implicite")
    st.caption(
        "Renseignez le **prix de marché observé** d'une option : le modèle "
        "retrouve la volatilité implicite par Newton-Raphson (inversion de Black-Scholes)."
    )

    iv_col_in, iv_col_out = st.columns([1, 1])

    with iv_col_in:
        st.markdown("**Paramètres de l'option**")

        _iv_sym = st.selectbox(
            "Charger le spot automatiquement",
            options=_opts, format_func=_fmt,
            index=None, placeholder="Tapez un nom ou un symbole…",
            key="iv_ticker",
        )
        _iv_spot = 100.0
        if _iv_sym:
            _df_iv = fetcher.get_ohlcv(_iv_sym, period="5d", interval="1d")
            if not _df_iv.empty:
                _iv_spot = float(_df_iv["Close"].iloc[-1])

        iv_c1, iv_c2 = st.columns(2)
        iv_S      = iv_c1.number_input("Prix spot (S)",   value=round(_iv_spot, 2), min_value=0.01, step=1.0, format="%.2f", key="iv_S")
        iv_K      = iv_c2.number_input("Strike (K)",       value=round(_iv_spot, 2), min_value=0.01, step=1.0, format="%.2f", key="iv_K")

        iv_c3, iv_c4 = st.columns(2)
        iv_T_days = iv_c3.number_input("Maturité (jours)", value=30, min_value=1, max_value=1825, key="iv_T")
        iv_T      = iv_T_days / 365
        iv_r_p    = iv_c4.slider("Taux sans risque (%)", 0.0, 10.0, 3.5, step=0.1, key="iv_r")
        iv_r      = iv_r_p / 100

        iv_kind        = st.radio("Type d'option", ["Call", "Put"], horizontal=True, key="iv_kind").lower()
        iv_mkt_price   = st.number_input(
            "Prix de marché observé", min_value=0.0001, value=5.0, step=0.01, format="%.4f",
            help="Prime cotée sur le marché (bid/ask mid-price)",
        )

    with iv_col_out:
        iv = implied_vol(iv_mkt_price, iv_S, iv_K, iv_T, iv_r, iv_kind)

        st.markdown("**Résultat**")
        if iv is None:
            st.error(
                "❌ Pas de solution — le prix saisi est hors des bornes d'arbitrage. "
                "Vérifiez que le prix de marché est supérieur à la valeur intrinsèque "
                "et inférieur au prix du sous-jacent."
            )
        else:
            # Recalculer le prix BS pour vérification
            bs_check, delta_iv, gamma_iv, theta_iv, vega_iv, rho_iv = bs_price(iv_S, iv_K, iv_T, iv_r, iv, iv_kind)
            pricing_error = abs(bs_check - iv_mkt_price)

            r1, r2 = st.columns(2)
            r1.metric("Volatilité implicite", f"{iv * 100:.4f} %")
            r2.metric("Erreur de pricing",    f"{pricing_error:.6f}",
                      help="Différence entre BS(σ_implicite) et le prix de marché — doit être ≈ 0")

            st.markdown("**Greeks à cette volatilité**")
            g1, g2, g3 = st.columns(3)
            g1.metric("Δ Delta", f"{delta_iv:+.4f}")
            g2.metric("Γ Gamma", f"{gamma_iv:.6f}")
            g3.metric("Θ Theta", f"{theta_iv:+.4f}/j")
            g4, g5 = st.columns(2)
            g4.metric("ν Vega", f"{vega_iv:.4f}/1%σ")
            g5.metric("ρ Rho",  f"{rho_iv:+.4f}/1%r")

            with st.expander("ℹ️ Comprendre la volatilité implicite"):
                st.markdown(f"""
La **volatilité implicite** (IV) est la valeur de σ qui, insérée dans la formule
Black-Scholes, reproduit exactement le **prix de marché observé** de l'option.

> `BS(S={iv_S}, K={iv_K}, T={iv_T_days}j, r={iv_r_p}%, σ=**{iv*100:.2f}%**) = {iv_mkt_price}`

**Interprétation**
- IV > volatilité historique → marché anticipe une hausse de la turbulence (**prime de risque**)
- IV < volatilité historique → marché est calme, option "bon marché"
- Le **smile de volatilité** (IV varie selon le strike) traduit la non-normalité des rendements

**Algorithme utilisé : Newton-Raphson**
```
σ_(n+1) = σ_n − (BS(σ_n) − Prix_marché) / Vega(σ_n)
```
Convergence en général en < 10 itérations pour une précision de 10⁻⁶.
                """)

    # ── Smile de volatilité ──────────────────────────────────────
    st.divider()
    st.subheader("Smile de volatilité (IV par strike)")
    st.caption(
        "Pour un même sous-jacent et une même maturité, la volatilité implicite "
        "varie selon le strike — c'est le **smile** (ou **skew**) de volatilité."
    )

    smile_c1, smile_c2 = st.columns([2, 1])
    with smile_c2:
        smile_mkt_atm = st.number_input(
            "Prix ATM de référence", value=5.0, min_value=0.001, step=0.1, format="%.3f",
            help="Prix de marché de l'option ATM (K = S), utilisé comme point d'ancrage",
        )
        smile_skew = st.slider(
            "Skew (pente du smile)", -0.5, 0.5, -0.1, step=0.05,
            help="Asymétrie du smile : valeur négative = put skew (classique en equity)",
        )
        smile_curv = st.slider(
            "Courbure (convexité)", 0.0, 0.5, 0.1, step=0.05,
            help="Courbure du smile : valeur positive = sourire prononcé aux extrêmes",
        )

    with smile_c1:
        # Simuler une surface de prix avec smile paramétrique, puis inverser en IV
        moneyness_range = np.linspace(0.7, 1.3, 25)
        strikes_smile   = iv_S * moneyness_range

        smile_ivs_call, smile_ivs_put = [], []
        for K_s in strikes_smile:
            m = math.log(K_s / iv_S)  # log-moneyness
            # Vol paramétrique : σ(K) = σ_ATM × (1 + skew × m + curv × m²)
            atm_iv = implied_vol(smile_mkt_atm, iv_S, iv_S, iv_T, iv_r, "call") or 0.25
            sigma_k = atm_iv * max(0.01, 1 + smile_skew * m + smile_curv * m ** 2)
            smile_ivs_call.append(sigma_k * 100)
            smile_ivs_put.append(sigma_k * 100)

        fig_smile = go.Figure()
        fig_smile.add_trace(go.Scatter(
            x=strikes_smile, y=smile_ivs_call,
            mode="lines+markers", name="Call IV",
            line=dict(color="#26c6da", width=2),
            marker=dict(size=5),
        ))
        fig_smile.add_trace(go.Scatter(
            x=strikes_smile, y=smile_ivs_put,
            mode="lines+markers", name="Put IV",
            line=dict(color="#ef9a9a", width=2, dash="dash"),
            marker=dict(size=5),
        ))
        fig_smile.add_vline(x=iv_S, line_dash="dot", line_color="#ffca28",
                            opacity=0.7, annotation_text="Spot")
        fig_smile.update_layout(
            template="plotly_dark", height=350,
            xaxis_title="Strike (K)",
            yaxis_title="Volatilité implicite (%)",
            title="Smile de volatilité paramétrique",
            legend=dict(orientation="h", yanchor="bottom", y=1.02),
        )
        st.plotly_chart(fig_smile, use_container_width=True)


# ═════════════════════════════════════════════
# TAB 3 — Arbitrage / Spread
# ═════════════════════════════════════════════
with tab3:
    st.subheader("Détecteur d'arbitrage / Spread stationnaire")
    st.caption(
        "Comparez deux actifs corrélés et identifiez les divergences anormales "
        "via le Z-score du spread normalisé (signal de mean-reversion)."
    )

    a1, a2, a3 = st.columns([2, 2, 1])
    arb1       = a1.selectbox("Actif 1", _opts, format_func=_fmt, index=None, placeholder="Ex: SPY", key="arb1")
    arb2       = a2.selectbox("Actif 2", _opts, format_func=_fmt, index=None, placeholder="Ex: QQQ", key="arb2")
    arb_period = a3.selectbox("Période",  list(config.PERIODS.keys()), index=4, key="arb_per")

    if st.button("🔍 Analyser le spread", type="primary"):
        if not arb1 or not arb2:
            st.warning("Sélectionnez deux actifs.")
        elif arb1 == arb2:
            st.warning("Sélectionnez deux actifs différents.")
        else:
            with st.spinner("Chargement des données…"):
                df1 = fetcher.get_ohlcv(arb1, period=config.PERIODS[arb_period], interval="1d")
                df2 = fetcher.get_ohlcv(arb2, period=config.PERIODS[arb_period], interval="1d")

            if df1.empty or df2.empty:
                st.error("Données introuvables pour l'un des actifs.")
            else:
                prices = pd.DataFrame({
                    arb1: df1["Close"].squeeze(),
                    arb2: df2["Close"].squeeze(),
                }).dropna()

                norm_p = prices / prices.iloc[0] * 100
                spread = norm_p[arb1] - norm_p[arb2]
                s_mean = spread.rolling(20).mean()
                s_std  = spread.rolling(20).std()
                zscore = (spread - s_mean) / s_std

                cur_z  = float(zscore.iloc[-1])
                cur_sp = float(spread.iloc[-1])

                m1, m2, m3, m4 = st.columns(4)
                m1.metric("Spread actuel",  f"{cur_sp:+.2f}")
                m2.metric("Z-score (20j)",  f"{cur_z:+.2f}")
                m3.metric(f"Perf {arb1}",   f"{norm_p[arb1].iloc[-1] - 100:+.2f}%")
                m4.metric(f"Perf {arb2}",   f"{norm_p[arb2].iloc[-1] - 100:+.2f}%")

                if abs(cur_z) > 2:
                    leader = arb1 if cur_z > 0 else arb2
                    lagger = arb2 if cur_z > 0 else arb1
                    st.warning(
                        f"⚠️ Z-score = **{cur_z:.2f}** — **{leader}** surperforme "
                        f"anormalement **{lagger}** → Signal de retour à la moyenne"
                    )
                else:
                    st.success(f"✅ Spread dans la norme (Z-score = {cur_z:.2f})")

                # Performance normalisée
                fig_norm = go.Figure()
                for sym, col in [(arb1, "#26c6da"), (arb2, "#ef9a9a")]:
                    fig_norm.add_trace(go.Scatter(
                        x=norm_p.index, y=norm_p[sym],
                        mode="lines", name=sym, line=dict(color=col, width=2),
                    ))
                fig_norm.add_hline(y=100, line_dash="dot", line_color="gray", opacity=0.4)
                fig_norm.update_layout(
                    template="plotly_dark", height=320,
                    title="Performance normalisée (base 100)",
                    legend=dict(orientation="h", yanchor="bottom", y=1.02),
                )
                st.plotly_chart(fig_norm, use_container_width=True)

                # Z-score
                fig_z = go.Figure()
                fig_z.add_trace(go.Scatter(
                    x=zscore.index, y=zscore.values,
                    mode="lines", line=dict(color="#ffca28", width=1.5),
                    fill="tozeroy", fillcolor="rgba(255,202,40,0.08)",
                    name="Z-score",
                ))
                for lvl, col, lbl in [(2, "#ef5350", "+2σ"), (-2, "#26a69a", "-2σ")]:
                    fig_z.add_hline(y=lvl, line_dash="dash", line_color=col,
                                    opacity=0.7, annotation_text=lbl)
                fig_z.add_hline(y=0, line_dash="dot", line_color="gray", opacity=0.4)
                fig_z.update_layout(
                    template="plotly_dark", height=240,
                    title="Z-score du spread (signal mean-reversion)",
                    showlegend=False,
                )
                st.plotly_chart(fig_z, use_container_width=True)

                st.caption(
                    "**Lecture** : |Z| > 2 → divergence anormale. "
                    "L'actif qui surperforme tend historiquement à revenir vers la moyenne. "
                    "Stratégie classique : long lagger / short leader."
                )
