"""
Couche de persistance SQLite.
Stocke : tickers favoris, cache des analyses IA, alertes configurées, portfolio.

THREAD-SAFETY : Ce module n'est pas thread-safe. Chaque appel ouvre et ferme sa
propre connexion SQLite (check_same_thread=False n'est pas activé), ce qui évite
le partage de connexion entre threads, mais les écritures concurrentes peuvent
provoquer des erreurs "database is locked". Toutes les fonctions de ce module
doivent être appelées depuis le thread principal Streamlit uniquement — jamais
depuis un worker ThreadPoolExecutor.
"""

import sqlite3
from datetime import datetime
import config
from analysis.portfolio import currency_code


def _connect() -> sqlite3.Connection:
    db_path = config.DATABASE_URL.removeprefix("sqlite:///")
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    """Crée les tables si elles n'existent pas encore."""
    conn = _connect()
    cursor = conn.cursor()

    cursor.executescript("""
        CREATE TABLE IF NOT EXISTS watchlist (
            id        INTEGER PRIMARY KEY AUTOINCREMENT,
            ticker    TEXT NOT NULL UNIQUE,
            name      TEXT,
            added_at  TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS alerts (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            ticker      TEXT NOT NULL,
            condition   TEXT NOT NULL,  -- 'above' | 'below'
            price       REAL NOT NULL,
            active      INTEGER DEFAULT 1,
            created_at  TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS ai_cache (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            ticker      TEXT NOT NULL,
            news_hash   TEXT NOT NULL UNIQUE,
            sentiment   TEXT,           -- 'positive' | 'neutral' | 'negative'
            score       REAL,
            summary     TEXT,
            cached_at   TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS portfolio (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            ticker      TEXT NOT NULL,
            quantity    REAL NOT NULL,
            buy_price   REAL NOT NULL,
            buy_date    TEXT,
            notes       TEXT,
            added_at    TEXT DEFAULT (datetime('now')),
            buy_currency TEXT
        );

        CREATE TABLE IF NOT EXISTS trades (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            ticker        TEXT NOT NULL,
            side          TEXT NOT NULL,
            quantity      REAL NOT NULL,
            exec_price    REAL NOT NULL,
            exec_date     TEXT NOT NULL,
            vwap          REAL,
            slippage_bps  REAL,
            notes         TEXT DEFAULT '',
            added_at      TEXT DEFAULT (datetime('now'))
        );
    """)

    try:
        conn.execute("BEGIN IMMEDIATE")
        columns = {row["name"] for row in conn.execute("PRAGMA table_info(portfolio)")}
        if "buy_currency" not in columns:
            conn.execute("ALTER TABLE portfolio ADD COLUMN buy_currency TEXT")
        conn.commit()
    finally:
        conn.close()


# --- Watchlist ---

def add_to_watchlist(ticker: str, name: str = ""):
    conn = _connect()
    try:
        conn.execute(
            "INSERT OR IGNORE INTO watchlist (ticker, name) VALUES (?, ?)",
            (ticker.upper(), name)
        )
        conn.commit()
    finally:
        conn.close()


def remove_from_watchlist(ticker: str):
    conn = _connect()
    try:
        conn.execute("DELETE FROM watchlist WHERE ticker = ?", (ticker.upper(),))
        conn.commit()
    finally:
        conn.close()


def get_watchlist() -> list[dict]:
    conn = _connect()
    try:
        rows = conn.execute("SELECT * FROM watchlist ORDER BY added_at DESC").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


# --- Alertes ---

def add_alert(ticker: str, condition: str, price: float):
    conn = _connect()
    try:
        conn.execute(
            "INSERT INTO alerts (ticker, condition, price) VALUES (?, ?, ?)",
            (ticker.upper(), condition, price)
        )
        conn.commit()
    finally:
        conn.close()


def get_active_alerts() -> list[dict]:
    conn = _connect()
    try:
        rows = conn.execute(
            "SELECT * FROM alerts WHERE active = 1 ORDER BY created_at DESC"
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def deactivate_alert(alert_id: int):
    conn = _connect()
    try:
        conn.execute("UPDATE alerts SET active = 0 WHERE id = ?", (alert_id,))
        conn.commit()
    finally:
        conn.close()


# --- Portfolio ---

def add_position(ticker: str, quantity: float, buy_price: float, buy_date: str = "", notes: str = "",
                 *, buy_currency: str | None = None):
    code = currency_code(buy_currency)
    if buy_currency is not None and code is None:
        raise ValueError("Devise d'achat invalide")
    conn = _connect()
    try:
        conn.execute(
            """INSERT INTO portfolio (ticker, quantity, buy_price, buy_date, notes, buy_currency)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (ticker.upper(), quantity, buy_price, buy_date, notes, code)
        )
        conn.commit()
    finally:
        conn.close()


def get_portfolio() -> list[dict]:
    conn = _connect()
    try:
        rows = conn.execute("SELECT * FROM portfolio ORDER BY added_at DESC").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def set_missing_position_currency(position_id: int, buy_currency: str) -> bool:
    code = currency_code(buy_currency)
    if code is None:
        raise ValueError("Devise d'achat invalide")
    conn = _connect()
    try:
        result = conn.execute(
            "UPDATE portfolio SET buy_currency = ? WHERE id = ? AND buy_currency IS NULL",
            (code, position_id),
        )
        conn.commit()
        return result.rowcount == 1
    finally:
        conn.close()


def remove_position(position_id: int):
    conn = _connect()
    try:
        conn.execute("DELETE FROM portfolio WHERE id = ?", (position_id,))
        conn.commit()
    finally:
        conn.close()


# --- Trades (Best Execution journal) ---

def add_trade(ticker: str, side: str, quantity: float, exec_price: float,
              exec_date: str, vwap: float | None = None,
              slippage_bps: float | None = None, notes: str = ""):
    conn = _connect()
    try:
        conn.execute(
            """INSERT INTO trades (ticker, side, quantity, exec_price, exec_date, vwap, slippage_bps, notes)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (ticker.upper(), side, quantity, exec_price, exec_date, vwap, slippage_bps, notes)
        )
        conn.commit()
    finally:
        conn.close()


def get_trades() -> list[dict]:
    conn = _connect()
    try:
        rows = conn.execute("SELECT * FROM trades ORDER BY exec_date DESC, added_at DESC").fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def remove_trade(trade_id: int):
    conn = _connect()
    try:
        conn.execute("DELETE FROM trades WHERE id = ?", (trade_id,))
        conn.commit()
    finally:
        conn.close()


# --- Cache IA ---

def get_cached_sentiment(news_hash: str) -> dict | None:
    conn = _connect()
    try:
        row = conn.execute(
            "SELECT * FROM ai_cache WHERE news_hash = ?", (news_hash,)
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def save_sentiment(ticker: str, news_hash: str, sentiment: str, score: float, summary: str):
    conn = _connect()
    try:
        conn.execute(
            """INSERT OR REPLACE INTO ai_cache
               (ticker, news_hash, sentiment, score, summary)
               VALUES (?, ?, ?, ?, ?)""",
            (ticker.upper(), news_hash, sentiment, score, summary)
        )
        conn.commit()
    finally:
        conn.close()
