import os
import unittest
from unittest.mock import patch

from hosted_market_api import application


class HostedMarketApiTests(unittest.TestCase):
    def test_denies_requests_without_shared_token(self):
        statuses = []
        with patch.dict(os.environ, {"VIGIE_MARKET_TOKEN": "secret"}):
            body = application({"HTTP_AUTHORIZATION": "Bearer wrong"}, lambda status, headers: statuses.append(status))
        self.assertEqual(statuses, ["401 Unauthorized"])
        self.assertEqual(body, [b""])

    def test_passes_authenticated_requests_to_read_only_api(self):
        statuses = []
        with patch.dict(os.environ, {"VIGIE_MARKET_TOKEN": "secret"}), patch(
            "hosted_market_api._app", return_value=[b"ok"]
        ) as app:
            body = application(
                {"HTTP_AUTHORIZATION": "Bearer secret", "PATH_INFO": "/v1/options"},
                lambda status, headers: statuses.append(status),
            )
        self.assertEqual(body, [b"ok"])
        app.assert_called_once()
        self.assertEqual(app.call_args.args[0]["PATH_INFO"], "/v1/options")


if __name__ == "__main__":
    unittest.main()
