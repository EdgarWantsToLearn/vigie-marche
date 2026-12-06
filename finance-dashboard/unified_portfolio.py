"""Stateless portfolio valuation for the Vigie Marché local bridge."""

import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from http import HTTPStatus

from analysis.portfolio import currency_code, portfolio_totals, position_value

PATH = "/v1/portfolio/valuation"
MAX_BYTES = 65536
MAX_POSITIONS = 100
SYMBOL = re.compile(r"(?:\^)?[A-Z0-9][A-Z0-9.-]{0,18}(?:=[A-Z0-9])?")


def _quote(symbol):
    from market_api import load_yahoo

    data = load_yahoo(symbol, "5d", "1d")
    if data.bars.empty:
        return None, None, None
    closes = data.bars["Close"].sort_index().dropna()
    if closes.empty:
        return None, None, None
    return float(closes.iloc[-1]), currency_code(data.currency), closes.index[-1].isoformat()


def _rate(currency, on_date):
    if currency == "EUR":
        return 1.0
    from data.portfolio_fx import rate_to_eur

    return rate_to_eur(currency, on_date)


def _positive_number(value):
    return type(value) in (float, int) and 1e-12 <= value <= 1e15


def _safe_quote(quote, symbol):
    try:
        price, currency, as_of = quote(symbol)
        if _positive_number(price) and currency_code(currency):
            return price, currency_code(currency), as_of
    except Exception:
        pass
    return None, None, None


def _safe_rate(rate, key):
    try:
        value = rate(*key)
        if _positive_number(value):
            return value
    except Exception:
        pass
    return None


def _parse_positions(payload):
    rows = payload.get("positions") if isinstance(payload, dict) else None
    if not isinstance(rows, list) or len(rows) > MAX_POSITIONS:
        raise ValueError(f"Indiquez au plus {MAX_POSITIONS} positions.")
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Format de position invalide.")
        key = row.get("id")
        symbol = row.get("ticker")
        currency = row.get("buy_currency")
        purchase_day = row.get("buy_date")
        if (not isinstance(key, str) or not key or len(key) > 160 or key in seen or
                not _positive_number(row.get("quantity")) or not _positive_number(row.get("buy_price")) or
                (symbol is not None and (not isinstance(symbol, str) or len(symbol) > 20 or not SYMBOL.fullmatch(symbol))) or
                (currency is not None and currency_code(currency) is None)):
            raise ValueError("Identifiant, symbole, quantité, prix ou devise invalide.")
        if purchase_day is not None:
            if not isinstance(purchase_day, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", purchase_day):
                raise ValueError("Date d’achat invalide.")
            if date.fromisoformat(purchase_day) > date.today():
                raise ValueError("La date d’achat doit être passée ou actuelle.")
        seen.add(key)
    return rows


def _valuate(rows, quote, rate):
    with ThreadPoolExecutor(max_workers=8) as executor:
        symbols = sorted({row["ticker"] for row in rows if row.get("ticker")})
        quotes = dict(zip(symbols, executor.map(lambda symbol: _safe_quote(quote, symbol), symbols)))
        rate_keys = {
            (currency_code(row["buy_currency"]), date.fromisoformat(row["buy_date"]) if row.get("buy_date") else None)
            for row in rows if row.get("buy_currency") and (row.get("buy_date") or currency_code(row["buy_currency"]) == "EUR")
        }
        rate_keys.update((currency, None) for _, currency, _ in quotes.values() if currency)
        rate_keys = list(rate_keys)
        rates = dict(zip(rate_keys, executor.map(lambda key: _safe_rate(rate, key), rate_keys)))

    values = []
    for row in rows:
        price, currency, as_of = quotes.get(row.get("ticker"), (None, None, None))
        value = position_value(row, price, currency, lambda code, day: rates.get((code, day)))
        values.append({"id": row["id"], "quote_currency": currency, "price": price, "as_of": as_of, **value})
    return {"positions": values, "totals": portfolio_totals(values)}


def _response(start_response, status, payload, headers=()):
    body = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
    start_response(
        f"{status.value} {status.phrase}",
        [("Content-Type", "application/json; charset=utf-8"), ("Content-Length", str(len(body))),
         ("Cache-Control", "no-store"), *headers],
    )
    return [body]


def create_valuation_app(quote=_quote, rate=_rate):
    def app(environ, start_response):
        if environ.get("PATH_INFO") != PATH:
            return _response(start_response, HTTPStatus.NOT_FOUND, {"error": "Route inconnue."})
        if environ.get("REQUEST_METHOD") != "POST":
            return _response(start_response, HTTPStatus.METHOD_NOT_ALLOWED, {"error": "Utilisez POST."}, [("Allow", "POST")])
        if environ.get("CONTENT_TYPE", "").split(";", 1)[0].strip().lower() != "application/json":
            return _response(start_response, HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": "Le format JSON est requis."})
        try:
            size = int(environ.get("CONTENT_LENGTH") or "0")
            if not 0 < size <= MAX_BYTES:
                raise ValueError("Taille de requête invalide.")
            rows = _parse_positions(json.loads(environ["wsgi.input"].read(size)))
        except (ValueError, RecursionError) as error:
            return _response(start_response, HTTPStatus.BAD_REQUEST, {"error": str(error)})
        return _response(start_response, HTTPStatus.OK, _valuate(rows, quote, rate))

    return app


valuation_app = create_valuation_app()
