import io
import json
import unittest
from datetime import date

from unified_portfolio import PATH, create_valuation_app


class UnifiedPortfolioTest(unittest.TestCase):
    def setUp(self):
        self.quote_requests = []
        self.rate_requests = []

        def quote(ticker):
            self.quote_requests.append(ticker)
            if ticker == "AAPL":
                return 120, "USD", "2024-01-08"
            raise RuntimeError("Unavailable")

        def rate(currency, on_day):
            self.rate_requests.append((currency, on_day))
            return {("GBP", date(2024, 1, 6)): 1.2, ("USD", None): 0.9}.get((currency, on_day))

        self.app = create_valuation_app(quote, rate)

    def request(self, positions, *, route=PATH, method="POST", content_type="application/json"):
        body = json.dumps({"positions": positions}).encode()
        environ = {
            "PATH_INFO": route, "REQUEST_METHOD": method, "CONTENT_LENGTH": str(len(body)),
            "CONTENT_TYPE": content_type, "wsgi.input": io.BytesIO(body),
        }
        status = []
        result = b"".join(self.app(environ, lambda code, headers: status.append(code)))
        return int(status[0].split()[0]), json.loads(result)

    def test_partial_values_use_historical_cost_current_quote_and_matched_pnl(self):
        position = {
            "id": "p1", "ticker": "AAPL", "quantity": 2, "buy_price": 80,
            "buy_currency": "GBP", "buy_date": "2024-01-06",
        }
        status, result = self.request([
            position, {**position, "id": "p2", "buy_currency": None},
            {**position, "id": "p3", "ticker": None},
            {**position, "id": "p4", "ticker": "ZZZ"},
        ])
        self.assertEqual(status, 200)
        self.assertCountEqual(self.quote_requests, ["AAPL", "ZZZ"])
        self.assertCountEqual(self.rate_requests, [("GBP", date(2024, 1, 6)), ("USD", None)])
        self.assertEqual(result["positions"][0], {
            "id": "p1", "price": 120, "quote_currency": "USD", "invested": 192,
            "current": 216, "pnl": 24, "pnl_pct": 12.5, "as_of": "2024-01-08",
        })
        self.assertEqual(result["totals"], {
            "invested": 576, "current": 432, "pnl": 24, "pnl_pct": 12.5,
            "invested_count": 3, "current_count": 2, "pnl_count": 1,
        })

    def test_rejects_bad_inputs_before_quote_requests(self):
        row = {"id": "p1", "ticker": "AAPL", "quantity": 1, "buy_price": 100}
        for invalid in ([row, row], [{**row, "ticker": "../AAPL"}], [{**row, "quantity": True}],
                        [{**row, "buy_date": "2024-02-30"}], [{**row, "quantity": 1e-300}]):
            self.assertEqual(self.request(invalid)[0], 400)
        self.assertEqual(self.request([row], method="GET")[0], 405)
        self.assertEqual(self.request([row], content_type="text/plain")[0], 415)
        self.assertFalse(self.quote_requests)
