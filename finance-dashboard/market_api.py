"""Read-only WSGI API for market data. Run locally with python -m market_api."""

import argparse
import json
import logging
import math
import re
from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime, timezone
from http import HTTPStatus
from threading import Lock
from time import monotonic
from typing import TYPE_CHECKING
from urllib.parse import parse_qsl
from wsgiref.simple_server import make_server

if TYPE_CHECKING:
    import pandas as pd

logger = logging.getLogger(__name__)
_SYMBOL = re.compile(r"(?:\^)?[A-Z0-9][A-Z0-9.-]{0,18}(?:=[A-Z0-9])?")
_PERIODS = {
    "1d": {"5d", "1mo", "3mo", "6mo", "1y", "2y", "5y"},
    "1wk": {"1mo", "3mo", "6mo", "1y", "2y", "5y"},
    "1mo": {"3mo", "6mo", "1y", "2y", "5y"},
}
_BAR_FIELDS = ("Open", "High", "Low", "Close", "Volume")
_INDICATORS = (
    "SMA_20", "SMA_50", "EMA_20", "RSI", "BB_upper", "BB_middle",
    "BB_lower", "MACD", "MACD_signal", "MACD_hist",
)
_PATHS = {"/v1/price", "/v1/history", "/v1/indicators"}
_CACHE_SECONDS = 300
_CACHE_SIZE = 64


@dataclass(frozen=True)
class MarketData:
    bars: "pd.DataFrame"
    currency: str | None


def load_yahoo(symbol: str, period: str, interval: str) -> MarketData:
    import yfinance as yf

    ticker = yf.Ticker(symbol)
    bars = ticker.history(
        period=period, interval=interval, auto_adjust=True,
        actions=False, raise_errors=True, timeout=10,
    )
    currency = None
    if not bars.empty:
        # history() already populated chart metadata. Keep quote units such as GBp.
        currency = ticker.get_history_metadata().get("currency")
    return MarketData(bars, currency)


def calculate_indicators(bars):
    from analysis.technical import add_indicators

    return add_indicators(bars)


def _number(value):
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _bar_values(row):
    values = {field.lower(): _number(row.get(field)) for field in _BAR_FIELDS}
    if values["volume"] is not None:
        values["volume"] = int(values["volume"])
    return values


def _result(path, symbol, period, interval, data, fetched_at):
    bars = data.bars
    if bars.empty:
        return None
    bars = bars.sort_index()
    bars = bars[bars["Close"].map(_number).notna()]
    if bars.empty:
        return None
    body = {
        "symbol": symbol,
        "source": "yahoo_finance",
        "currency": data.currency,
        "period": period,
        "interval": interval,
        "price_basis": "adjusted",
        "as_of": bars.index[-1].isoformat(),
        "fetched_at": fetched_at,
    }
    if path == "/v1/price":
        body["price"] = _number(bars.iloc[-1]["Close"])
    elif path == "/v1/history":
        body["bars"] = [
            {"timestamp": timestamp.isoformat(), **_bar_values(row)}
            for timestamp, row in bars.iterrows()
        ]
    else:
        latest = calculate_indicators(bars).iloc[-1]
        body["indicators"] = {name.lower(): _number(latest.get(name)) for name in _INDICATORS}
    return body


def _query(path, raw_query):
    if len(raw_query) > 160:
        raise ValueError("Query string exceeds 160 characters.")
    items = parse_qsl(raw_query, keep_blank_values=True, strict_parsing=True, max_num_fields=3)
    params = dict(items)
    allowed = {"symbol"} if path == "/v1/price" else {"symbol", "period", "interval"}
    if len(params) != len(items) or params.keys() - allowed:
        raise ValueError("Unexpected or repeated query parameter.")
    symbol = params.get("symbol", "")
    if len(symbol) > 20 or not _SYMBOL.fullmatch(symbol):
        raise ValueError("An exact uppercase Yahoo Finance symbol is required.")
    period = params.get("period", "5d" if path == "/v1/price" else "1y")
    interval = params.get("interval", "1d")
    if period not in _PERIODS.get(interval, set()):
        raise ValueError("Unsupported period and interval combination.")
    return symbol, period, interval


def _response(start_response, status, data, headers=()):
    body = json.dumps(data, allow_nan=False, ensure_ascii=False).encode("utf-8")
    start_response(
        f"{status.value} {status.phrase}",
        [
            ("Content-Type", "application/json; charset=utf-8"),
            ("Content-Length", str(len(body))),
            ("Cache-Control", "no-store"),
            *headers,
        ],
    )
    return [body]


def _error(start_response, status, code, message, headers=()):
    return _response(start_response, status, {"error": {"code": code, "message": message}}, headers)


def create_app(provider=load_yahoo):
    """Build an isolated app with a replaceable market-data provider and bounded cache."""
    cache = OrderedDict()
    cache_lock = Lock()

    def application(environ, start_response):
        path = environ.get("PATH_INFO", "")
        if path not in _PATHS:
            return _error(start_response, HTTPStatus.NOT_FOUND, "route_not_found", "Unknown route.")
        if environ.get("REQUEST_METHOD") != "GET":
            return _error(
                start_response, HTTPStatus.METHOD_NOT_ALLOWED, "method_not_allowed",
                "Only GET is supported.", [("Allow", "GET")],
            )
        try:
            key = _query(path, environ.get("QUERY_STRING", ""))
        except ValueError as exc:
            return _error(start_response, HTTPStatus.BAD_REQUEST, "invalid_query", str(exc))

        with cache_lock:
            cached = cache.pop(key, None)
            if cached and monotonic() < cached[0]:
                cache[key] = cached
            else:
                cached = None

        if cached:
            _, data, fetched_at = cached
        else:
            try:
                data = provider(*key)
            except Exception:
                logger.warning("Market data provider failed for %s", key[0], exc_info=True)
                return _error(
                    start_response, HTTPStatus.BAD_GATEWAY, "provider_unavailable",
                    "Market data provider failed.",
                )
            fetched_at = datetime.now(timezone.utc).isoformat()
            if not data.bars.empty:
                with cache_lock:
                    cache[key] = (monotonic() + _CACHE_SECONDS, data, fetched_at)
                    if len(cache) > _CACHE_SIZE:
                        cache.popitem(last=False)

        try:
            body = _result(path, *key, data, fetched_at)
        except Exception:
            logger.exception("Could not process market data for %s", key[0])
            return _error(
                start_response, HTTPStatus.INTERNAL_SERVER_ERROR, "processing_error",
                "Market data could not be processed.",
            )
        if body is None:
            return _error(start_response, HTTPStatus.NOT_FOUND, "no_data", "No usable bars returned.")
        return _response(start_response, HTTPStatus.OK, body)

    return application


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    with make_server("127.0.0.1", args.port, create_app()) as server:
        print(f"Market data API: http://127.0.0.1:{server.server_port}")
        server.serve_forever()


if __name__ == "__main__":
    main()
