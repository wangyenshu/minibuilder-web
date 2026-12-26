#!/usr/bin/env python3
"""Serves ./site on localhost for testing, with the headers required for cross-origin isolation.

Usage: serve.py [PORT]    (default: 8080)
"""
import functools, http.server, pathlib, sys


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.wasm': 'application/wasm', '.js': 'text/javascript'}

    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
handler = functools.partial(Handler, directory=pathlib.Path(__file__).parent / 'site')
print(f'http://localhost:{port}/')
http.server.ThreadingHTTPServer(('127.0.0.1', port), handler).serve_forever()
