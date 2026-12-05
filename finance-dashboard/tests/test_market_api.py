import json
import unittest
from unittest.mock import Mock, patch
from types import SimpleNamespace
from wsgiref.util import setup_testing_defaults
from wsgiref.validate import validator

import pandas as pd

from market_api import MarketData, create_app, load_yahoo


class MarketApiTests(unittest.TestCase):
    def setUp(self):
        dates = pd.date_range("2026-03-26", periods=2, tz="Europe/Paris")
        self.bars = pd.DataFrame(
            {"Close": [7.0, 8.0], "Open": [pd.NA, 7.5], "Volume": [150, 200]},
            index=dates,
        )
        self.calls = []
        self.currency = "GBp"

        def fake_provider(symbol, period, interval):
            self.calls.append((symbol, period, interval))
            return MarketData(self.bars, self.currency)

        self.app = create_app(fake_provider)

    def request(self, route, query="symbol=TEST.L", method="GET"):
        environ = {}
        setup_testing_defaults(environ)
        environ.update(PATH_INFO=f"/v1/{route}", QUERY_STRING=query, REQUEST_METHOD=method)
        response = []
        chunks = validator(self.app)(environ, lambda status, headers, exc_info=None: response.extend([status, headers]))
        try:
            return int(response[0].split()[0]), json.loads(b"".join(chunks))
        finally:
            chunks.close()

    def test_yahoo_adapter_uses_chart_currency_and_adjusted_bars(self):
        ticker = Mock()
        ticker.history.return_value = self.bars
        ticker.get_history_metadata.return_value = {"currency": "GBp"}
        factory = Mock(return_value=ticker)
        with patch.dict("sys.modules", {"yfinance": SimpleNamespace(Ticker=factory)}):
            result = load_yahoo("TEST.L", "1y", "1d")
        factory.assert_called_once_with("TEST.L")
        ticker.history.assert_called_once_with(
            period="1y", interval="1d", auto_adjust=True,
            actions=False, raise_errors=True, timeout=10,
        )
        self.assertIs(result.bars, self.bars)
        self.assertEqual(result.currency, "GBp")

    def test_latest_price_in_native_units_and_source_time(self):
        status, body = self.request("price")
        self.assertEqual(status, 200)
        self.assertEqual(self.calls, [("TEST.L", "5d", "1d")])
        self.assertEqual(body["source"], "yahoo_finance")
        self.assertEqual(body["currency"], "GBp")
        self.assertEqual(body["price"], 8.0)
        self.assertEqual(body["as_of"], "2026-03-27T00:00:00+01:00")
        self.assertTrue(body["fetched_at"].endswith("+00:00"))

    def test_history_encodes_missing_values_and_known_provider_symbols(self):
        self.currency = None
        status, body = self.request("history", "symbol=EURUSD%3DX&period=5d")
        self.assertEqual(status, 200)
        self.assertIsNone(body["currency"])
        self.assertIsNone(body["bars"][0]["open"])
        self.assertEqual(body["bars"][0]["volume"], 150)
        self.assertEqual(len(body["bars"]), 2)
        self.assertEqual(self.calls[0][0], "EURUSD=X")

    def test_indicators_serialize_one_timestamped_snapshot(self):
        with patch("market_api.calculate_indicators", return_value=self.bars.assign(
            RSI=[float("nan"), 41.5],
        )) as calculator:
            status, body = self.request("indicators")
        self.assertEqual(status, 200)
        calculator.assert_called_once()
        self.assertEqual(body["indicators"]["rsi"], 41.5)
        self.assertIsNone(body["indicators"]["sma_50"])
        self.assertEqual(body["as_of"], "2026-03-27T00:00:00+01:00")

    def test_validations_run_before_provider_calls(self):
        queries = [
            "", "symbol=TEST.L&symbol=TEST", "symbol=TEST.L&unknown=x",
            "symbol=TEST.L&period=max", "symbol=TEST.L&interval=1m",
            "symbol=TEST%0AL", "symbol=tests.l", "symbol=%2F", "symbol=%3D",
            "symbol=TEST.L&period=5d&interval=1mo",
        ]
        for query in queries:
            with self.subTest(query=query):
                self.assertEqual(self.request("history", query)[0], 400)
        self.assertEqual(self.request("price", method="POST")[0], 405)
        self.assertEqual(self.request("unknown")[0], 404)
        self.assertEqual(self.calls, [])

    def test_cache_shares_equal_queries_and_refreshes_after_expiry(self):
        with patch("market_api.monotonic", side_effect=[100, 101, 401, 401]):
            _, first = self.request("price")
            _, second = self.request("history", "symbol=TEST.L&period=5d")
            self.request("price")
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(first["fetched_at"], second["fetched_at"])

    def test_missing_data_and_provider_failure_return_distinct_errors(self):
        self.bars = self.bars.iloc[:0]
        self.assertEqual(self.request("history")[0], 404)

        def unavailable(*args):
            raise OSError("provider internals")

        self.app = create_app(unavailable)
        with self.assertLogs("market_api", level="WARNING"):
            status, body = self.request("history")
        self.assertEqual(status, 502)
        self.assertEqual(body["error"]["code"], "provider_unavailable")
        self.assertNotIn("internals", json.dumps(body))


if __name__ == "__main__":
    unittest.main()
