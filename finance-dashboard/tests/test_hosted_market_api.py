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


if __name__ == "__main__":
    unittest.main()
