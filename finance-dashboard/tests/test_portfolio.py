import sqlite3
from contextlib import closing
from datetime import date
from math import isclose

import config
from analysis.portfolio import position_value, portfolio_totals
from data import database
from data.export_snapshot import snapshot_database


def test_cost_and_value_use_different_currencies_and_dates():
    purchase = date(2024, 1, 6)
    calls = []

    def rate(currency, day):
        calls.append((currency, day))
        return {("USD", purchase): 0.8, ("GBP", None): 1.2}[currency, day]

    row = position_value(
        {"quantity": 2, "buy_price": 100, "buy_date": str(purchase), "buy_currency": "USD"},
        85, "GBP", rate,
    )
    assert calls == [("USD", purchase), ("GBP", None)]
    assert row["invested"] == 160
    assert row["current"] == 204
    assert row["pnl"] == 44
    assert isclose(row["pnl_pct"], 27.5)


def test_partial_portfolio_compares_only_matched_positions():
    def rate(currency, day):
        return 1 if currency == "EUR" else None

    matched = position_value(
        {"quantity": 1, "buy_price": 100, "buy_currency": "EUR"}, 120, "EUR", rate,
    )
    old = position_value({"quantity": 1, "buy_price": 100}, 100, "EUR", rate)
    missing = position_value(
        {"quantity": 1, "buy_price": 80, "buy_currency": "EUR"}, 120, "USD", rate,
    )
    totals = portfolio_totals([matched, old, missing])
    assert totals == {"invested": 180, "current": 220, "pnl": 20, "pnl_pct": 20,
                      "invested_count": 2, "current_count": 2, "pnl_count": 1}
    assert portfolio_totals([old])["pnl"] is None


def test_read_only_snapshot_before_migration_and_legacy_positions(tmp_path, monkeypatch):
    database_path = tmp_path / "test.db"
    monkeypatch.setattr(config, "DATABASE_URL", f"sqlite:///{database_path}")
    with closing(sqlite3.connect(database_path)) as connection, connection:
        connection.executescript("""
            CREATE TABLE portfolio (
                id INTEGER PRIMARY KEY, ticker TEXT, quantity REAL, buy_price REAL,
                buy_date TEXT, notes TEXT, added_at TEXT
            );
            INSERT INTO portfolio VALUES (1, 'ABC', 1, 123, NULL, 'legacy', NULL);
        """)
    original = database_path.read_bytes()
    assert snapshot_database(database_path)["records"]["positions"][0]["buy_currency"] is None
    assert database_path.read_bytes() == original
    database.init_db()
    database.init_db()
    database.add_position("XYZ", 2, 12, "2024-01-05", buy_currency="GBp")
    database.add_alert("XYZ", "above", 13)
    database.deactivate_alert(database.get_active_alerts()[0]["id"])
    database.add_trade("XYZ", "buy", 2, 10, "2024-01-05", vwap=9.9, slippage_bps=101)
    snapshot = snapshot_database(database_path)["records"]
    assert [row["buy_currency"] for row in snapshot["positions"]] == [None, "GBp"]
    assert snapshot["price_alerts"][0]["active"] == 0
    assert snapshot["trades"][0]["vwap"] == 9.9
    assert snapshot["trades"][0]["slippage_bps"] == 101
    assert snapshot["positions"][0]["notes"] == "legacy"
    assert database.set_missing_position_currency(1, "usd")
    assert not database.set_missing_position_currency(1, "EUR")
    assert not database.set_missing_position_currency(2, "EUR")
    assert not database.set_missing_position_currency(404, "EUR")
    corrected = snapshot_database(database_path)["records"]["positions"]
    assert [row["buy_currency"] for row in corrected] == ["USD", "GBp"]
    assert corrected[0]["id"] == 1
    assert corrected[0]["buy_price"] == 123


def test_fx_accepts_previous_session_and_inverse_pair_but_rejects_future_data(monkeypatch):
    import pandas as pd
    from data import portfolio_fx

    requested = []

    class Ticker:
        def __init__(self, symbol):
            self.symbol = symbol

        def history(self, **kwargs):
            requested.append((self.symbol, kwargs["start"], kwargs["end"]))
            if self.symbol == "GBPEUR=X":
                return pd.DataFrame()
            return pd.DataFrame(
                {"Close": [0.2, 0.8, 0.5]},
                index=pd.to_datetime(["2023-12-29", "2024-01-05", "2024-01-07"]),
            )

    monkeypatch.setattr(portfolio_fx.yf, "Ticker", Ticker)
    assert isclose(portfolio_fx.rate_to_eur("GBp", date(2024, 1, 6)), 0.0125)
    assert requested == [("GBPEUR=X", "2023-12-30", "2024-01-07"),
                         ("EURGBP=X", "2023-12-30", "2024-01-07")]
