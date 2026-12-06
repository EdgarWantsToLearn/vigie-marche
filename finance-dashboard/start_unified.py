"""Launch the unified Vigie Marché on localhost."""

import argparse
import os
from pathlib import Path
from socketserver import ThreadingMixIn
from subprocess import Popen, run
from threading import Thread
from wsgiref.simple_server import WSGIServer, make_server

from market_api import create_app


class ConcurrentAPI(ThreadingMixIn, WSGIServer):
    daemon_threads = True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4178)
    parser.add_argument("--skip-build", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Le port doit être compris entre 1 et 65535.")

    root = Path(__file__).resolve().parent.parent
    if not args.skip_build:
        run(["node", "build.mjs"], cwd=root, check=True)
    with make_server("127.0.0.1", 0, create_app(), server_class=ConcurrentAPI) as api:
        thread = Thread(target=api.serve_forever, daemon=True)
        thread.start()
        env = dict(os.environ, VIGIE_PORT=str(args.port), VIGIE_MARKET_PORT=str(api.server_port))
        server = Popen(["node", "serve.mjs"], cwd=root, env=env)
        try:
            return server.wait()
        except KeyboardInterrupt:
            return 0
        finally:
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=10)
            api.shutdown()
            thread.join()


if __name__ == "__main__":
    raise SystemExit(main())
