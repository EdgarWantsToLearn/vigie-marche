"""
Tests unitaires pour data/database.py.
Toutes les opérations CRUD sont testées sur une base SQLite en mémoire
via monkeypatch sur data.database._connect().
"""

import sqlite3
import uuid
import pytest
import data.database as db


# ─────────────────────────────────────────────
# Fixture : base en mémoire, fraîche pour chaque test
# ─────────────────────────────────────────────

@pytest.fixture(autouse=True)
def in_memory_db(monkeypatch):
    """
    Redirige _connect() vers une base SQLite en mémoire partagée via URI.

    Chaque test reçoit un nom unique → bases totalement isolées.
    Chaque appel à _connect() crée une NOUVELLE connexion vers la même base,
    ce qui permet à database.py de fermer sa connexion en fin de bloc (finally)
    sans détruire les données.

    Une connexion "keeper" reste ouverte pendant toute la durée du test :
    SQLite détruit une base in-memory dès que le dernier handle est fermé,
    donc sans le keeper les tables disparaîtraient après init_db().
    """
    db_name = f"file:testdb_{uuid.uuid4().hex}?mode=memory&cache=shared"

    # Ancre la base en mémoire pendant toute la durée du test
    keeper = sqlite3.connect(db_name, uri=True, check_same_thread=False)

    def make_conn():
        conn = sqlite3.connect(db_name, uri=True, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    monkeypatch.setattr(db, "_connect", make_conn)
    db.init_db()
    yield
    keeper.close()


# ─────────────────────────────────────────────
# Watchlist
# ─────────────────────────────────────────────

def test_watchlist_add_and_get():
    db.add_to_watchlist("AAPL", "Apple Inc.")
    rows = db.get_watchlist()
    assert len(rows) == 1
    assert rows[0]["ticker"] == "AAPL"
    assert rows[0]["name"] == "Apple Inc."


def test_watchlist_ticker_uppercased():
    db.add_to_watchlist("mc.pa")
    rows = db.get_watchlist()
    assert rows[0]["ticker"] == "MC.PA"


def test_watchlist_no_duplicates():
    """INSERT OR IGNORE : ajouter deux fois le même ticker → une seule entrée."""
    db.add_to_watchlist("TSLA")
    db.add_to_watchlist("TSLA")
    rows = db.get_watchlist()
    assert len(rows) == 1


def test_watchlist_remove():
    db.add_to_watchlist("GOOG")
    db.remove_from_watchlist("GOOG")
    rows = db.get_watchlist()
    assert len(rows) == 0


def test_watchlist_remove_nonexistent_is_noop():
    """Supprimer un ticker absent ne doit pas lever d'exception."""
    db.remove_from_watchlist("UNKNOWN")
    assert db.get_watchlist() == []


def test_watchlist_multiple_tickers():
    for t in ("AAPL", "MSFT", "TSLA"):
        db.add_to_watchlist(t)
    rows = db.get_watchlist()
    tickers = {r["ticker"] for r in rows}
    assert tickers == {"AAPL", "MSFT", "TSLA"}


# ─────────────────────────────────────────────
# Alertes
# ─────────────────────────────────────────────

def test_alerts_add_and_get():
    db.add_alert("AAPL", "above", 200.0)
    alerts = db.get_active_alerts()
    assert len(alerts) == 1
    assert alerts[0]["ticker"] == "AAPL"
    assert alerts[0]["condition"] == "above"
    assert alerts[0]["price"] == 200.0
    assert alerts[0]["active"] == 1


def test_alerts_deactivate():
    db.add_alert("TSLA", "below", 150.0)
    alert_id = db.get_active_alerts()[0]["id"]
    db.deactivate_alert(alert_id)
    assert db.get_active_alerts() == []


def test_alerts_deactivate_only_target():
    """Désactiver une alerte ne doit pas toucher les autres."""
    db.add_alert("AAPL", "above", 200.0)
    db.add_alert("MSFT", "below", 300.0)
    first_id = db.get_active_alerts()[-1]["id"]  # ORDER BY created_at DESC → dernier = first inserted
    db.deactivate_alert(first_id)
    remaining = db.get_active_alerts()
    assert len(remaining) == 1


def test_alerts_multiple_conditions():
    db.add_alert("NVDA", "above", 500.0)
    db.add_alert("NVDA", "below", 400.0)
    alerts = db.get_active_alerts()
    assert len(alerts) == 2


# ─────────────────────────────────────────────
# Portfolio
# ─────────────────────────────────────────────

def test_portfolio_add_and_get():
    db.add_position("MC.PA", 10.0, 750.0, "2024-01-15", "DCA")
    positions = db.get_portfolio()
    assert len(positions) == 1
    p = positions[0]
    assert p["ticker"] == "MC.PA"
    assert p["quantity"] == 10.0
    assert p["buy_price"] == 750.0
    assert p["notes"] == "DCA"


def test_portfolio_ticker_uppercased():
    db.add_position("tsla", 5.0, 200.0)
    positions = db.get_portfolio()
    assert positions[0]["ticker"] == "TSLA"


def test_portfolio_remove():
    db.add_position("AAPL", 3.0, 180.0)
    position_id = db.get_portfolio()[0]["id"]
    db.remove_position(position_id)
    assert db.get_portfolio() == []


def test_portfolio_multiple_positions_same_ticker():
    """DCA : plusieurs lignes pour le même ticker sont autorisées."""
    db.add_position("AAPL", 2.0, 150.0, "2024-01-01")
    db.add_position("AAPL", 3.0, 170.0, "2024-06-01")
    positions = db.get_portfolio()
    assert len(positions) == 2


def test_portfolio_remove_only_target():
    db.add_position("AAPL", 1.0, 100.0)
    db.add_position("MSFT", 2.0, 300.0)
    positions = db.get_portfolio()
    aapl_id = next(p["id"] for p in positions if p["ticker"] == "AAPL")
    db.remove_position(aapl_id)
    remaining = db.get_portfolio()
    assert len(remaining) == 1
    assert remaining[0]["ticker"] == "MSFT"


# ─────────────────────────────────────────────
# Trades
# ─────────────────────────────────────────────

def test_trades_add_and_get():
    db.add_trade("AAPL", "buy", 10.0, 180.0, "2024-03-01", vwap=179.5, slippage_bps=2.8)
    trades = db.get_trades()
    assert len(trades) == 1
    t = trades[0]
    assert t["ticker"] == "AAPL"
    assert t["side"] == "buy"
    assert t["quantity"] == 10.0
    assert t["exec_price"] == 180.0
    assert abs(t["slippage_bps"] - 2.8) < 1e-9


def test_trades_remove():
    db.add_trade("TSLA", "sell", 5.0, 250.0, "2024-03-15")
    trade_id = db.get_trades()[0]["id"]
    db.remove_trade(trade_id)
    assert db.get_trades() == []


def test_trades_optional_fields_nullable():
    """vwap et slippage_bps peuvent être None."""
    db.add_trade("NVDA", "buy", 1.0, 800.0, "2024-03-20", vwap=None, slippage_bps=None)
    t = db.get_trades()[0]
    assert t["vwap"] is None
    assert t["slippage_bps"] is None


def test_trades_ticker_uppercased():
    db.add_trade("msft", "buy", 2.0, 400.0, "2024-04-01")
    assert db.get_trades()[0]["ticker"] == "MSFT"


# ─────────────────────────────────────────────
# Cache IA
# ─────────────────────────────────────────────

def test_ai_cache_miss_returns_none():
    result = db.get_cached_sentiment("nonexistent_hash")
    assert result is None


def test_ai_cache_save_and_retrieve():
    db.save_sentiment("AAPL", "abc123", "positive", 0.82, "Résultats trimestriels solides.")
    cached = db.get_cached_sentiment("abc123")
    assert cached is not None
    assert cached["ticker"] == "AAPL"
    assert cached["sentiment"] == "positive"
    assert abs(cached["score"] - 0.82) < 1e-9
    assert "trimestriels" in cached["summary"]


def test_ai_cache_replace_on_duplicate_hash():
    """INSERT OR REPLACE : même hash → mise à jour de l'entrée existante."""
    db.save_sentiment("AAPL", "hash_x", "neutral", 0.5, "Résumé initial.")
    db.save_sentiment("AAPL", "hash_x", "negative", 0.1, "Résumé mis à jour.")
    cached = db.get_cached_sentiment("hash_x")
    assert cached["sentiment"] == "negative"
    assert cached["summary"] == "Résumé mis à jour."


def test_ai_cache_different_hashes_coexist():
    db.save_sentiment("AAPL", "hash_1", "positive", 0.9, "News 1.")
    db.save_sentiment("AAPL", "hash_2", "negative", 0.1, "News 2.")
    assert db.get_cached_sentiment("hash_1") is not None
    assert db.get_cached_sentiment("hash_2") is not None
