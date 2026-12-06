"""Export manuel d'un instantané Finance Dashboard depuis SQLite en lecture seule."""

import argparse
import json
import sqlite3
import sys
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path


def snapshot_database(path: Path) -> dict:
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute("BEGIN")
        tables = {row["name"] for row in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table'"
        )}
        favorites = [dict(row) for row in connection.execute(
            "SELECT id, ticker, name, added_at FROM watchlist ORDER BY id"
        )] if "watchlist" in tables else []
        alerts = [dict(row) for row in connection.execute(
            "SELECT id, ticker, condition, price, active, created_at FROM alerts ORDER BY id"
        )] if "alerts" in tables else []
        trades = [dict(row) for row in connection.execute(
            """SELECT id, ticker, side, quantity, exec_price, exec_date, vwap, slippage_bps, notes, added_at
               FROM trades ORDER BY id"""
        )] if "trades" in tables else []
        positions = []
        if "portfolio" in tables:
            columns = {row["name"] for row in connection.execute("PRAGMA table_info(portfolio)")}
            currency = "buy_currency" if "buy_currency" in columns else "NULL AS buy_currency"
            positions = [dict(row) for row in connection.execute(
                f"SELECT id, ticker, quantity, buy_price, buy_date, notes, added_at, {currency} "
                "FROM portfolio ORDER BY id"
            )]
        if not {"watchlist", "alerts", "portfolio", "trades"} & tables:
            raise ValueError("Aucune table Finance Dashboard reconnue dans cette base.")
    return {
        "schema_version": 1,
        "source": "finance-dashboard",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "records": {"favorites": favorites, "price_alerts": alerts, "positions": positions, "trades": trades},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path, help="Fichier SQLite Finance Dashboard existant")
    parser.add_argument("--output", type=Path, help="Nouveau fichier JSON à créer")
    args = parser.parse_args()
    try:
        payload = json.dumps(snapshot_database(args.database), ensure_ascii=False, allow_nan=False, indent=2)
        if args.output is None:
            sys.stdout.buffer.write((payload + "\n").encode("utf-8"))
        else:
            with args.output.open("x", encoding="utf-8") as output:
                output.write(payload + "\n")
    except (OSError, sqlite3.Error, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
