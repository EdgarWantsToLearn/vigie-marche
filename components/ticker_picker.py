"""
Composant réutilisable : sélection d'un ticker.

Rendu dans le contexte Streamlit courant (sidebar, expander, colonne…).
Retourne le ticker sélectionné sous forme de chaîne, ou "" si rien n'est choisi.
"""

import streamlit as st
from data import fetcher, tickers as ticker_catalog, database
import config


def render_ticker_picker(
    key: str,
    label: str = "Rechercher un titre",
    default: str | None = None,
    show_manual_input: bool = True,
    show_region_tabs: bool = False,
    show_watchlist: bool = False,
    show_live_metrics: bool = False,
    update_global_state: bool = False,
) -> str:
    """
    Affiche les contrôles de sélection d'un ticker et retourne le ticker choisi.

    Priorité de résolution (plus haute → plus basse) :
      1. Saisie manuelle "hors catalogue"
      2. Valeur du selectbox catalogue
      3. Dernier bouton région / watchlist cliqué (survit au rerun via session_state)
      4. Paramètre `default`
      5. "" (chaîne vide — l'appelant gère le cas "rien sélectionné")

    Args:
        key:                Préfixe unique pour les clés de widgets Streamlit.
        label:              Label du selectbox catalogue.
        default:            Ticker pré-sélectionné (pré-remplit l'index du selectbox).
        show_manual_input:  Affiche le champ "saisir hors catalogue".
        show_region_tabs:   Affiche la grille de boutons par région/type.
        show_watchlist:     Affiche la watchlist avec ajout/suppression.
        show_live_metrics:  Affiche les métriques prix/52S en temps réel.
        update_global_state: Écrit aussi le résultat dans
                             st.session_state["selected_ticker"].
    """
    _btn_key         = f"_tpicker_{key}"   # Clé session_state pour les boutons (région + watchlist)
    _force_key       = f"{key}_force_sym"  # Ticker forcé par un bouton → pilote l'index du selectbox
    _clear_manual_key = f"{key}_clear_manual"  # Flag : vider le champ texte au prochain rendu

    # ── Catalogue ───────────────────────────────────────────────────────────
    _pairs = [
        (sym, f"{sym} — {name}")
        for items in ticker_catalog.TICKERS.values()
        for sym, name in items
    ]
    _pairs.sort(key=lambda x: x[1].lower())
    _opts = [s for s, _ in _pairs]

    # Index de pré-sélection : priorité au ticker forcé par un bouton, puis au défaut
    _forced = st.session_state.get(_force_key)
    _effective_default = _forced if _forced else (default or st.session_state.get(_btn_key))
    _idx = next((i for i, (s, _) in enumerate(_pairs) if s == _effective_default), None)

    # ── Selectbox catalogue ─────────────────────────────────────────────────
    _forced = st.session_state.get(_force_key)
    _effective_default = _forced if _forced else (default or st.session_state.get(_btn_key))
    _idx = next((i for i, (s, _) in enumerate(_pairs) if s == _effective_default), None)

    # Callback pour quand l'utilisateur utilise le selectbox
    def _on_selectbox_change():
        st.session_state[_btn_key] = ""
        st.session_state[_force_key] = ""
        st.session_state[_clear_manual_key] = True

    search_sym = st.selectbox(
        label,
        options=_opts,
        format_func=lambda s: next((lbl for sym, lbl in _pairs if sym == s), s),
        index=_idx,
        placeholder="Tapez un nom ou un symbole…",
        key=f"{key}_selectbox",
        on_change=_on_selectbox_change
    )

    # ── Saisie manuelle ─────────────────────────────────────────────────────
    manual = ""
    if show_manual_input:
        # Si un bouton vient d'être cliqué, on passe value="" pour vider le champ
        _man_val = "" if st.session_state.get(_clear_manual_key) else st.session_state.get(f"{key}_manual", "")
        
        def _on_manual_change():
            st.session_state[_btn_key] = ""
            st.session_state[_force_key] = ""
            
        manual = fetcher.sanitize_ticker(st.text_input(
            "Ou saisir un ticker hors catalogue",
            placeholder="Ex: SHOP.TO, 9984.T",
            help="Suffixe .PA = Paris  |  .DE = Xetra  |  .AS = Amsterdam  |  .L = Londres",
            value=_man_val,
            key=f"{key}_manual",
            on_change=_on_manual_change
        ))
        # Reset du flag après l'affichage du widget
        if st.session_state.get(_clear_manual_key):
            st.session_state[_clear_manual_key] = False

    # ── Grille de boutons par région ────────────────────────────────────────
    if show_region_tabs:
        st.divider()
        st.subheader("Parcourir")
        tabs = st.tabs(list(ticker_catalog.TICKERS.keys()))
        for tab, (region, items) in zip(tabs, ticker_catalog.TICKERS.items()):
            with tab:
                for i in range(0, len(items), 2):
                    pair = items[i:i + 2]
                    cols = st.columns(2)
                    for col, (sym, name) in zip(cols, pair):
                        if col.button(sym, key=f"{key}_btn_{sym}", help=name, use_container_width=True):
                            st.session_state[_btn_key] = sym
                            st.session_state[_force_key] = sym
                            st.session_state[_clear_manual_key] = True
                            st.rerun()

    # ── Watchlist ───────────────────────────────────────────────────────────
    if show_watchlist:
        st.divider()
        st.subheader("Ma Watchlist")
        watchlist = database.get_watchlist()
        if watchlist:
            for item in watchlist:
                wl_c1, wl_c2 = st.columns([3, 1])
                if wl_c1.button(item["ticker"], key=f"{key}_wl_{item['ticker']}", use_container_width=True):
                    st.session_state[_btn_key] = item["ticker"]
                    st.session_state[_force_key] = item["ticker"]
                    st.session_state[_clear_manual_key] = True
                    st.rerun()
                if wl_c2.button("✕", key=f"{key}_wl_rm_{item['ticker']}"):
                    database.remove_from_watchlist(item["ticker"])
                    st.rerun()
        else:
            st.caption("Votre watchlist est vide.")

    # ── Résolution du ticker final ──────────────────────────────────────────
    result: str = (
        manual
        or st.session_state.get(_btn_key, "")
        or search_sym
        or default
        or ""
    )

    # Bouton d'ajout à la watchlist (affiché après résolution pour utiliser `result`)
    if show_watchlist and result:
        if st.button(f"+ Ajouter {result} à la watchlist", key=f"{key}_wl_add", use_container_width=True):
            database.add_to_watchlist(result)
            st.rerun()

    # ── Métriques temps réel ────────────────────────────────────────────────
    if show_live_metrics and result:
        _df_live   = fetcher.get_ohlcv(result, period="5d", interval="1d")
        _info_live = fetcher.get_ticker_info(result)
        if not _df_live.empty:
            _cur   = float(_df_live["Close"].iloc[-1])
            _prev  = float(_df_live["Close"].iloc[-2]) if len(_df_live) > 1 else _cur
            _chg   = (_cur / _prev - 1) * 100
            _ccy   = _info_live.get("currency", "")
            _name  = _info_live.get("name", result)
            m1, m2, m3, m4 = st.columns(4)
            m1.metric("Titre",       _name[:28])
            m2.metric("Prix actuel", f"{_cur:.2f} {_ccy}", f"{_chg:+.2f}%")
            m3.metric("52S Haut",    f"{_info_live.get('52w_high', 'N/A')}")
            m4.metric("52S Bas",     f"{_info_live.get('52w_low',  'N/A')}")
        else:
            st.warning(f"Ticker introuvable : **{result}**")

    # ── Sync état global ────────────────────────────────────────────────────
    if update_global_state and result:
        st.session_state["selected_ticker"] = result

    return result
