"""Authenticated WSGI entry point for the read-only market tools."""

import hmac
import os

from market_api import create_app

_app = create_app()


def application(environ, start_response):
    expected = os.environ.get("VIGIE_MARKET_TOKEN", "")
    supplied = environ.get("HTTP_AUTHORIZATION", "")
    if not expected or not hmac.compare_digest(supplied, "Bearer " + expected):
        start_response("401 Unauthorized", [("Content-Type", "text/plain"), ("Content-Length", "0")])
        return [b""]
    return _app(environ, start_response)
