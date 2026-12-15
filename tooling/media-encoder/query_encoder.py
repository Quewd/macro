"""CPU text encoder for CLIP ViT-B/32 media search. Output: 512-d, L2-normalised.

Taken from claude/gap-search-index tooling/media-index/query_encoder.py (473ef48d7), with these changes:
`--host` (default 127.0.0.1, as before), the model read from `MODEL_DIR` when set (the image bakes it in),
and a server that answers only `POST /encode` and `GET /health`, with the sizes the search service sends.

Server:   python query_encoder.py --serve 8099 [--host 0.0.0.0]
          POST /encode {"model_id","texts":[...]} -> {"model_id","dim","embeddings":[[...]]}
          GET  /health -> {"ok":true}
Library:  from query_encoder import QueryEncoder; QueryEncoder().encode("a dog")
CLI:      python query_encoder.py "a dog on a beach"        (prints JSON vector)
"""
import argparse
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from clipmodel import DIM, MODEL_ID, l2norm

# The search service sends one text of 3 to 300 characters (crates/search_service domain/media_search.rs).
MAX_TEXT_CHARS = 300
MAX_TEXTS = 8
MAX_BODY_BYTES = 8192


class QueryEncoder:
    def __init__(self, model_id=MODEL_ID, path=None):
        import torch
        from transformers import CLIPTokenizer, CLIPTextModelWithProjection
        threads = int(os.environ.get("TORCH_NUM_THREADS") or torch.get_num_threads())
        torch.set_num_threads(max(1, threads))
        source = path or os.environ.get("MODEL_DIR") or model_id
        self.tok = CLIPTokenizer.from_pretrained(source)
        self.model = CLIPTextModelWithProjection.from_pretrained(source).eval()
        self.torch = torch

    def _raw(self, texts):
        enc = self.tok(list(texts), padding=True, truncation=True, max_length=77, return_tensors="pt")
        with self.torch.no_grad():
            return self.model(**enc).text_embeds.tolist()

    def encode_many(self, texts):
        """Average of the plain query and "a photo of {query}", re-normalised (better on a 49-file sample, not proven)."""
        texts = [str(t) for t in texts]
        plain = [l2norm(v) for v in self._raw(texts)]
        photo = [l2norm(v) for v in self._raw(["a photo of " + t for t in texts])]
        return [l2norm([a + b for a, b in zip(p, q)]) for p, q in zip(plain, photo)]

    def encode(self, text):
        return self.encode_many([text])[0]


def make_handler(enc, token=None):
    """The request handler for `enc`: only POST /encode and GET /health, with bounded input."""
    lock = threading.Lock()

    class H(BaseHTTPRequestHandler):
        def _send(self, code, payload=None):
            data = b"" if payload is None else json.dumps(payload).encode()
            self.send_response(code)
            if data:
                self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/health":
                return self._send(200, {"ok": True})
            return self._send(405 if self.path == "/encode" else 404)

        def do_POST(self):
            if self.path != "/encode":
                return self._send(404)
            if token and self.headers.get("authorization") != "Bearer " + token:
                return self._send(401)
            try:
                length = int(self.headers.get("content-length", 0))
            except ValueError:
                return self._send(400)
            if length <= 0 or length > MAX_BODY_BYTES:
                return self._send(413 if length > MAX_BODY_BYTES else 400)
            try:
                body = json.loads(self.rfile.read(length))
            except ValueError:
                return self._send(400)
            if not isinstance(body, dict):
                return self._send(400)
            texts = body.get("texts") or ([body["text"]] if "text" in body else [])
            if (
                body.get("model_id", MODEL_ID) != MODEL_ID
                or not isinstance(texts, list)
                or not texts
                or len(texts) > MAX_TEXTS
                or not all(isinstance(t, str) and 0 < len(t) <= MAX_TEXT_CHARS for t in texts)
            ):
                return self._send(400)
            with lock:
                embeddings = enc.encode_many(texts)
            return self._send(200, {"model_id": MODEL_ID, "dim": DIM, "embeddings": embeddings})

        def do_PUT(self):
            return self._send(405)

        do_DELETE = do_PATCH = do_PUT

        def log_message(self, *args):
            pass

    return H


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("text", nargs="*")
    ap.add_argument("--serve", type=int)
    ap.add_argument("--host", default="127.0.0.1", help="address to listen on (default 127.0.0.1)")
    a = ap.parse_args()
    enc = QueryEncoder()
    if a.serve:
        ThreadingHTTPServer((a.host, a.serve), make_handler(enc, os.environ.get("QUERY_ENCODER_TOKEN"))).serve_forever()
    else:
        print(json.dumps(enc.encode(" ".join(a.text) or sys.stdin.read().strip())))


if __name__ == "__main__":
    main()
