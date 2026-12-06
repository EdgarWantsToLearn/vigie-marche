"""Read-only quantitative tools for the unified market API."""

import csv
import io
import math
from concurrent.futures import ThreadPoolExecutor
from http import HTTPStatus
from urllib.parse import parse_qsl

from analysis.options import bs_price

_PATH_ARGS = {
    "/v1/compare": {"symbols", "period", "interval"},
    "/v1/screener": {"symbols", "period"},
    "/v1/backtest": {"symbol", "period", "strategy", "capital"},
    "/v1/options": {"spot", "strike", "days", "rate", "volatility", "kind"},
    "/v1/execution": {"symbol", "period"},
    "/v1/anomalies": {"symbols", "period"},
    "/v1/report": {"symbol", "period", "strategy", "capital", "format"},
}
PATHS = _PATH_ARGS.keys()
_STRATEGIES = {
    "rsi": ("RSI (sur-vendu/sur-acheté)", 20),
    "sma_cross": ("Croisement SMA 20/50", 51),
    "bollinger": ("Bandes de Bollinger", 20),
}


class ToolError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code


def _insufficient(message):
    return ToolError(HTTPStatus.UNPROCESSABLE_ENTITY, "insufficient_data", message)


def _query(path, raw_query):
    if len(raw_query) > 1024:
        raise ValueError("Query string exceeds 1024 characters.")
    items = parse_qsl(raw_query, keep_blank_values=True, strict_parsing=True, max_num_fields=6)
    params = dict(items)
    if len(params) != len(items) or params.keys() - _PATH_ARGS[path]:
        raise ValueError("Unexpected or repeated query parameter.")
    return params


def _input_number(params, key, low, high, default=None):
    raw = params.get(key, default)
    if raw is None:
        raise ValueError(f"{key} is required.")
    try:
        value = float(raw)
    except ValueError:
        raise ValueError(f"{key} must be a number.") from None
    if not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f"{key} must be between {low} and {high}.")
    return value


def _options(params):
    spot = _input_number(params, "spot", 0.000001, 1_000_000_000)
    strike = _input_number(params, "strike", 0.000001, 1_000_000_000)
    days = _input_number(params, "days", 1, 3650)
    rate = _input_number(params, "rate", -1, 1, 0.03)
    volatility = _input_number(params, "volatility", 0.000001, 5)
    kind = params.get("kind", "call")
    if kind not in {"call", "put"} or not days.is_integer():
        raise ValueError("kind must be call or put and days must be an integer.")
    values = bs_price(spot, strike, days / 365, rate, volatility, kind)
    return {
        "model": "black_scholes_european_no_dividends", "kind": kind, "spot": spot,
        "strike": strike, "days": int(days), "rate": rate, "volatility": volatility,
        **dict(zip(("price", "delta", "gamma", "theta", "vega", "rho"), values)),
    }


def _comparison(snapshots):
    if not snapshots:
        return []
    common_dates = set.intersection(*(set(bars.index.date) for bars, _ in snapshots))
    if not common_dates:
        raise _insufficient("No shared session date across the selected series.")
    base_date = min(common_dates)
    series = []
    for bars, meta in snapshots:
        close = bars.loc[bars.index.date >= base_date, "Close"]
        normal = close / close.iloc[0] * 100
        series.append({
            **meta,
            "points": [{"timestamp": date.isoformat(), "value": float(value)} for date, value in normal.items()],
        })
    return series


def _screen(bars, meta, indicators, number):
    latest = indicators(bars).iloc[-1]
    rsi, sma20, sma50 = (number(latest.get(name)) for name in ("RSI", "SMA_20", "SMA_50"))
    # Match the existing technical signal rules, without interpreting a missing
    # moving average as a bearish crossover.
    from analysis.technical import score_indicators

    return {
        **meta,
        "price": number(latest["Close"]),
        "return_pct": number((bars["Close"].iloc[-1] / bars["Close"].iloc[0] - 1) * 100)
        if len(bars) > 1 else None,
        "rsi": rsi, "sma_20": sma20, "sma_50": sma50,
        "signal": score_indicators(latest)["signal"],
    }


def _anomaly(bars, meta, number):
    if len(bars) < 22:
        raise _insufficient("At least 22 daily bars are needed for the previous 20-session baseline.")
    returns = bars["Close"].pct_change().iloc[-21:]
    baseline = returns.iloc[:-1]
    latest = float(returns.iloc[-1])
    spread = baseline.std()
    z_score = number((latest - baseline.mean()) / spread) if spread > 1e-12 else None
    volumes = bars["Volume"].iloc[-21:] if "Volume" in bars else None
    volume_ratio = None
    if volumes is not None and volumes.notna().all():
        avg = float(volumes.iloc[:-1].mean())
        if avg > 0 and float(volumes.iloc[-1]) >= 0:
            volume_ratio = number(float(volumes.iloc[-1]) / avg)
    flags = []
    if volume_ratio is not None and volume_ratio >= 2:
        flags.append("volume_spike")
    if z_score is not None and abs(z_score) >= 3:
        flags.append("price_move")
    return {
        **meta, "return_pct": number(latest * 100), "volume_ratio": volume_ratio,
        "return_z_score": z_score, "flags": flags, "baseline_observations": 20,
    }


def _execution(bars, meta, number):
    volume = bars.get("Volume")
    typical = (bars["High"] + bars["Low"] + bars["Close"]) / 3 if {"High", "Low"} <= set(bars) else None
    vwap = None
    if volume is not None and typical is not None:
        weighted = ((volume > 0) & volume.map(lambda value: number(value) is not None)
                    & typical.map(lambda value: number(value) is not None))
        if weighted.any():
            vwap = number((typical[weighted] * volume[weighted]).sum() / volume[weighted].sum())
    return {
        **meta, "vwap": vwap, "twap": number(bars["Close"].mean()),
        "close": number(bars["Close"].iloc[-1]), "observations": len(bars),
        "basis": "daily_adjusted_bar_approximation",
    }


def _backtest(bars, meta, strategy, capital, indicators, number):
    name, minimum = _STRATEGIES[strategy]
    if len(bars) < minimum:
        raise _insufficient(f"At least {minimum} daily bars are required for this strategy.")
    from analysis.backtest import STRATEGIES, compute_metrics, simulate_trades

    signals = STRATEGIES[name](indicators(bars)).shift(1, fill_value=0)
    result = simulate_trades(bars, signals, capital)
    metrics = compute_metrics(result)
    metrics["bh_return_pct"] = round((bars["Close"].iloc[-1] / bars["Close"].iloc[0] - 1) * 100, 2)
    metrics["initial_capital"] = capital
    raw_trades = result["trades"]
    trades = [{
        "entry_timestamp": row.date_entree.isoformat(),
        "entry_price": number(row.prix_entree),
        "exit_timestamp": row.date_sortie.isoformat(),
        "exit_price": number(row.prix_sortie),
        "return_pct": number(row.gain_pct),
    } for row in raw_trades.itertuples(index=False)]
    return {
        **meta, "strategy": strategy,
        "basis": "adjusted_close_next_observation_zero_costs",
        "metrics": {key: int(value) if key == "nb_trades" else number(value) for key, value in metrics.items()},
        "equity": [
            {"timestamp": date.isoformat(), "value": number(value)}
            for date, value in result["equity_curve"].items()
        ],
        "trades": trades,
    }, raw_trades


def _report(result, raw_trades, output_format):
    if output_format == "pdf":
        from components.export import backtest_to_pdf

        return "application/pdf", backtest_to_pdf(
            result["metrics"], raw_trades, result["symbol"],
            f"{result['strategy']} | {result['period']} | {result['currency'] or 'N/A'}",
            context=f"Yahoo Finance | As of {result['as_of']} | adjusted close, next bar, zero costs",
        )
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(["section", "key", "value", "entry_price", "exit_timestamp", "exit_price", "return_pct"])
    for key in ("symbol", "currency", "source", "period", "interval", "as_of", "fetched_at", "strategy", "basis"):
        # Index symbols may begin with a caret. Prepend an apostrophe to fields
        # that could be read as formulas by spreadsheet importers.
        value = result[key]
        if isinstance(value, str) and value.startswith(("=", "+", "-", "@")):
            value = "'" + value
        writer.writerow(["metadata", key, value])
    writer.writerows(["metric", key, value] for key, value in result["metrics"].items())
    writer.writerows(["equity", row["timestamp"], row["value"]] for row in result["equity"])
    writer.writerows([
        "trade", row["entry_timestamp"], "", row["entry_price"], row["exit_timestamp"],
        row["exit_price"], row["return_pct"],
    ] for row in result["trades"])
    return "text/csv; charset=utf-8", output.getvalue().encode("utf-8-sig")


def dispatch(path, raw_query, validate_key, snapshot, indicators, number):
    """Run a bounded analysis against the shared read-only history cache."""
    params = _query(path, raw_query)
    if path == "/v1/options":
        return _options(params)

    period = params.get("period", {
        "/v1/screener": "6mo", "/v1/execution": "1mo", "/v1/anomalies": "3mo",
    }.get(path, "1y"))
    interval = params.get("interval", "1d")
    if path in {"/v1/compare", "/v1/screener", "/v1/anomalies"}:
        symbols = params.get("symbols", "").split(",")
        if not 1 <= len(symbols) <= 8 or len(set(symbols)) != len(symbols):
            raise ValueError("Provide up to eight distinct symbols.")
        keys = [validate_key(symbol, period, interval) for symbol in symbols]
        rows = []
        errors = []
        with ThreadPoolExecutor(max_workers=len(keys)) as executor:
            pending = [(key, executor.submit(snapshot, key)) for key in keys]
            for key, future in pending:
                try:
                    bars, meta = future.result()
                    if path == "/v1/screener":
                        rows.append(_screen(bars, meta, indicators, number))
                    elif path == "/v1/anomalies":
                        rows.append(_anomaly(bars, meta, number))
                    else:
                        rows.append((bars, meta))
                except ToolError as exc:
                    errors.append({"symbol": key[0], "code": exc.code})
        if path == "/v1/compare":
            return {"series": _comparison(rows), "errors": errors, "basis": "adjusted_close_base_100_common_date"}
        return {"rows": rows, "errors": errors}

    key = validate_key(params.get("symbol", ""), period, interval)
    if path == "/v1/execution":
        return _execution(*snapshot(key), number)
    strategy = params.get("strategy", "rsi")
    capital = _input_number(params, "capital", 1, 100_000_000, 10_000)
    output_format = params.get("format", "csv")
    if strategy not in _STRATEGIES:
        raise ValueError("strategy must be rsi, sma_cross or bollinger.")
    if output_format not in {"csv", "pdf"}:
        raise ValueError("format must be csv or pdf.")
    result, raw_trades = _backtest(*snapshot(key), strategy, capital, indicators, number)
    if path == "/v1/report":
        content_type, data = _report(result, raw_trades, output_format)
        return content_type, data, f"backtest.{output_format}"
    return result
