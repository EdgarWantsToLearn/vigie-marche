import json
import unittest
from unittest.mock import patch
from urllib.parse import urlencode
from wsgiref.util import setup_testing_defaults
from wsgiref.validate import validator

import pandas as pd

from market_api import MarketData, create_app


class UnifiedToolsTests(unittest.TestCase):
    def setUp(self):
        dates = pd.date_range("2026-01-02", periods=65, freq="B", tz="Europe/Paris")
        close = list(range(100, 164)) + [200]
        self.bars = pd.DataFrame(
            {"Close": close, "High": close, "Low": close, "Volume": [100] * 64 + [400]},
            index=dates,
        )

        def provider(symbol, _period, _interval):
            if symbol == "EMPTY":
                return MarketData(self.bars.iloc[:0], None)
            return MarketData(self.bars if symbol == "AAA" else self.bars.iloc[2:], "EUR")

        self.app = validator(create_app(provider))

    def request(self, route, **query):
        environ = {}
        setup_testing_defaults(environ)
        environ.update(PATH_INFO=f"/v1/{route}", QUERY_STRING=urlencode(query), REQUEST_METHOD="GET")
        response = []
        chunks = self.app(environ, lambda status, headers, exc_info=None: response.extend([status, headers]))
        try:
            body = b"".join(chunks)
        finally:
            chunks.close()
        headers = dict(response[1])
        if headers["Content-Type"].startswith("application/json"):
            body = json.loads(body)
        return int(response[0].split()[0]), headers, body

    def test_comparison_uses_common_base_and_reports_partial_failure(self):
        status, _, body = self.request("compare", symbols="AAA,BBB,EMPTY")
        self.assertEqual(status, 200)
        self.assertEqual(body["errors"], [{"symbol": "EMPTY", "code": "no_data"}])
        first, second = [series["points"][0] for series in body["series"]]
        self.assertEqual(first["timestamp"], second["timestamp"])
        self.assertEqual(first["value"], 100)
        self.assertEqual(second["value"], 100)

    def test_benchmark_and_anomaly_use_daily_observations(self):
        status, _, result = self.request("execution", symbol="AAA")
        self.assertEqual(status, 200)
        close = self.bars["Close"]
        volume = self.bars["Volume"]
        self.assertAlmostEqual(result["vwap"], float((close * volume).sum() / volume.sum()))
        self.assertAlmostEqual(result["twap"], float(close.mean()))
        _, _, result = self.request("anomalies", symbols="AAA")
        self.assertAlmostEqual(result["rows"][0]["volume_ratio"], 4)
        self.assertIn("volume_spike", result["rows"][0]["flags"])
        self.assertGreater(result["rows"][0]["return_z_score"], 3)

    def test_screener_keeps_source_and_native_units(self):
        def indicators(frame):
            return frame.assign(RSI=45, SMA_20=110, SMA_50=100)

        with patch("market_api.calculate_indicators", indicators):
            status, _, data = self.request("screener", symbols="AAA", period="6mo")
        self.assertEqual(status, 200)
        row = data["rows"][0]
        self.assertEqual(row["rsi"], 45)
        self.assertEqual(row["currency"], "EUR")
        self.assertEqual(row["return_pct"], 100)

    def test_option_and_query_validation(self):
        status, _, body = self.request(
            "options", spot=100, strike=100, days=365, rate=0.03, volatility=0.2, kind="call",
        )
        self.assertEqual(status, 200)
        self.assertAlmostEqual(body["price"], 9.41340338)
        self.assertEqual(self.request("execution", symbol="AAA", period="max")[0], 400)
        self.assertEqual(self.request("compare", symbols="AAA," + ",".join("B" + str(i) for i in range(8)))[0], 400)
        self.assertEqual(self.request("options", spot="NaN")[0], 400)

    def test_backtest_executes_next_bar_and_csv_keeps_report_data(self):
        def indicators(frame):
            return frame.assign(RSI=[25, 45, 80] + [45] * (len(frame) - 3))

        with patch("market_api.calculate_indicators", indicators):
            status, _, body = self.request("backtest", symbol="AAA", strategy="rsi", capital=1000)
            csv_status, headers, csv_body = self.request("report", symbol="AAA", capital=1000)
        self.assertEqual(status, 200)
        self.assertEqual(body["metrics"]["bh_return_pct"], 100)
        self.assertEqual(body["metrics"]["initial_capital"], 1000)
        self.assertEqual(body["trades"][0]["entry_price"], 101)
        self.assertEqual(body["trades"][0]["exit_price"], 103)
        self.assertEqual(csv_status, 200)
        self.assertIn('filename="backtest.csv"', headers["Content-Disposition"])
        self.assertIn("adjusted_close_next_observation_zero_costs", csv_body.decode("utf-8-sig"))
        self.assertIn("trade,", csv_body.decode("utf-8-sig"))

    def test_pdf_report_passes_context_to_existing_exporter(self):
        def indicators(frame):
            return frame.assign(RSI=45)

        with patch("market_api.calculate_indicators", indicators), patch(
            "components.export.backtest_to_pdf", return_value=b"%PDF-1.3",
        ) as export:
            status, headers, body = self.request("report", symbol="AAA", format="pdf")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "application/pdf")
        self.assertTrue(body.startswith(b"%PDF"))
        self.assertIn("adjusted close, next bar, zero costs", export.call_args.kwargs["context"])

    def test_put_theta_matches_decrease_in_time_to_expiry(self):
        params = dict(spot=100, strike=110, rate=0.07, volatility=0.2, kind="put")
        _, _, remaining = self.request("options", days=365, **params)
        _, _, tomorrow = self.request("options", days=364, **params)
        self.assertAlmostEqual(remaining["theta"], tomorrow["price"] - remaining["price"], places=4)
