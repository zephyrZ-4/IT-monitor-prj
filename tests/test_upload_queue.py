import os
import time
import unittest
import tempfile
import json
import threading
from concurrent.futures import ThreadPoolExecutor
from http.server import HTTPServer, BaseHTTPRequestHandler
from types import SimpleNamespace
from unittest.mock import patch

from python.converters.procedure.lsky import LskyClient, ImageProcessingError
from python.converters.procedure.upload_queue import transfer, retry_seconds


class UploadTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        env = patch.dict(os.environ, LSKY_CACHE_ROOT=self.tmp.name, LSKY_UPLOADS_PER_MINUTE="600")
        env.start()
        self.addCleanup(env.stop)
        self.posts = []
        self.errors = []
        self.valid = True
        test = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_HEAD(self):
                self.send_response(200 if test.valid else 404)
                self.send_header("Content-Type", "image/png")
                self.end_headers()

            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                test.posts.append(time.monotonic())
                code = test.errors.pop(0) if test.errors else 200
                self.send_response(code)
                self.send_header("Retry-After", "1")
                self.end_headers()
                if code == 200:
                    self.wfile.write(json.dumps(dict(status=True, data=dict(url=test.base+"/a.png"))).encode())

        server = HTTPServer(("127.0.0.1", 0), Handler)
        self.base = "http://127.0.0.1:%d" % server.server_port
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

    def send(self, parts):
        assets = {p: SimpleNamespace(source_name="a.png",content_type="image/png",data=p.lower().encode()) for p in parts}
        return transfer(LskyClient(self.base, "test"), parts, assets, lambda i,s: str(i)+s, ImageProcessingError)

    def test_simultaneous_and_invalidated(self):
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(self.send, ["aA", "ab"]))
        self.assertEqual(len(self.posts), 2)
        self.assertGreaterEqual(self.posts[1]-self.posts[0], .09)
        self.valid = False
        self.send("a")
        self.assertEqual(len(self.posts), 3)

    def test_throttle(self):
        self.errors = [429]
        self.send("a")
        self.assertGreaterEqual(self.posts[1]-self.posts[0], 1)
        self.assertEqual(retry_seconds(None), 60)

    def test_resume(self):
        self.errors = [200, 500]
        with self.assertRaises(ImageProcessingError):
            self.send("ab")
        self.send("ab")
        self.assertEqual(len(self.posts), 3)
