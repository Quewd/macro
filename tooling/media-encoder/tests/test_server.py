"""Run: PYTHONPATH=. python -m unittest discover -s tests   (no model needed: a fake encoder stands in)"""
import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

from clipmodel import DIM, MODEL_ID
from query_encoder import MAX_TEXT_CHARS, make_handler


class Fake:
    def encode_many(self, texts):
        return [[1.0] + [0.0] * (DIM - 1) for _ in texts]


def call(port, method, path, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=data, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, b""


class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(Fake(), token="t0k"))
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()

    def post(self, body, auth=True):
        return call(self.port, "POST", "/encode", body, {"content-type": "application/json", **({"authorization": "Bearer t0k"} if auth else {})})

    def test_health_and_encode(self):
        self.assertEqual(call(self.port, "GET", "/health")[0], 200)
        code, data = self.post({"model_id": MODEL_ID, "texts": ["a dog"]})
        self.assertEqual(code, 200)
        self.assertEqual(len(json.loads(data)["embeddings"][0]), DIM)

    def test_nothing_else_answers(self):
        self.assertEqual(call(self.port, "GET", "/")[0], 404)
        self.assertEqual(call(self.port, "POST", "/other", {"texts": ["a dog"]})[0], 404)
        self.assertEqual(call(self.port, "GET", "/encode")[0], 405)
        self.assertEqual(call(self.port, "DELETE", "/encode")[0], 405)

    def test_input_is_capped_like_the_service(self):
        self.assertEqual(self.post({"texts": ["x" * MAX_TEXT_CHARS]})[0], 200)
        self.assertEqual(self.post({"texts": ["x" * (MAX_TEXT_CHARS + 1)]})[0], 400)
        self.assertEqual(self.post({"texts": ["a"] * 9})[0], 400)
        self.assertEqual(self.post({"texts": []})[0], 400)
        self.assertEqual(self.post({"texts": [3]})[0], 400)
        self.assertEqual(self.post({"model_id": "other", "texts": ["a dog"]})[0], 400)
        self.assertEqual(self.post({"texts": ["a" * 9000]})[0], 413)

    def test_token(self):
        self.assertEqual(self.post({"texts": ["a dog"]}, auth=False)[0], 401)


if __name__ == "__main__":
    unittest.main()
