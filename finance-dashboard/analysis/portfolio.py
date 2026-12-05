"""Coût, valorisation et performance en euros."""

import re
from datetime import date
from math import isfinite


def currency_code(value: str | None) -> str | None:
    if not isinstance(value, str):
        return None
    value = value.strip()
    if value in ("GBp", "GBX"):
        return "GBp"
    return value.upper() if re.fullmatch(r"[A-Za-z]{3}", value) else None


def positive(value) -> bool:
    return value is not None and isfinite(value) and value > 0


def position_value(position, price, quote_currency, rate):
    buy_currency = currency_code(position.get("buy_currency"))
    quote_currency = currency_code(quote_currency)
    try:
        buy_date = date.fromisoformat(position.get("buy_date") or "")
    except ValueError:
        buy_date = None

    cost_fx = rate(buy_currency, buy_date) if buy_currency and (buy_currency == "EUR" or buy_date) else None
    value_fx = rate(quote_currency, None) if quote_currency and positive(price) else None
    quantity = position["quantity"]
    buy_price = position["buy_price"]
    invested = quantity * buy_price * cost_fx if positive(quantity) and positive(buy_price) and positive(cost_fx) else None
    current = quantity * price * value_fx if positive(quantity) and positive(price) and positive(value_fx) else None
    pnl = current - invested if current is not None and invested is not None else None
    return {"invested": invested, "current": current, "pnl": pnl,
            "pnl_pct": pnl / invested * 100 if pnl is not None else None}


def portfolio_totals(rows):
    invested = [row["invested"] for row in rows if row["invested"] is not None]
    current = [row["current"] for row in rows if row["current"] is not None]
    matched = [row for row in rows if row["pnl"] is not None]
    pnl = sum(row["pnl"] for row in matched) if matched else None
    return {
        "invested": sum(invested) if invested else None,
        "current": sum(current) if current else None,
        "pnl": pnl,
        "pnl_pct": pnl / sum(row["invested"] for row in matched) * 100 if matched else None,
        "invested_count": len(invested),
        "current_count": len(current),
        "pnl_count": len(matched),
    }
