"""Python service for the AI Canva Agent app: PPTX export and image import steps.

Runs separately from the web app (on Railway, Render, a VPS, or your computer) because these steps
need python-pptx and OpenCV, which a Vercel Node function cannot run.

Endpoints (all POST except /health; every request needs  Authorization: Bearer <PY_SERVICE_TOKEN>):
  /health                       -> "ok"
  /info     raw image bytes     -> {"width": W, "height": H}
  /vision   raw image bytes     -> JPEG bytes (smaller copy for the text AI)
  /clean    {"image": b64, "boxes": [{x,y,w,h}]}  -> PNG bytes with the text removed
  /pptx     {"job": {...}, "background": b64 or null} -> PPTX bytes

Environment:
  PY_SERVICE_TOKEN  required: shared secret the web app sends
  PORT              default 8080
  HOST              default 0.0.0.0
"""
import base64
import hmac
import json
import os
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "lib"))

import image_tools  # noqa: E402
from export_pptx import build  # noqa: E402

MAX_BODY = 40 * 1024 * 1024
TOKEN = os.environ.get("PY_SERVICE_TOKEN", "")


class Handler(BaseHTTPRequestHandler):
    server_version = "acanva-python/1"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))

    def _send(self, status, body, content_type="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode("utf-8")
        elif isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _authorised(self):
        header = self.headers.get("Authorization", "")
        expected = "Bearer " + TOKEN
        return bool(TOKEN) and hmac.compare_digest(header.encode(), expected.encode())

    def _body(self):
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length > MAX_BODY:
            raise ValueError("Request too large.")
        return self.rfile.read(length)

    def do_GET(self):
        if self.path == "/health":
            return self._send(200, "ok", "text/plain")
        self._send(404, {"error": "Not found."})

    def do_POST(self):
        if not self._authorised():
            return self._send(401, {"error": "Not allowed."})
        try:
            body = self._body()
            with tempfile.TemporaryDirectory(prefix="acanva-py-") as work:
                if self.path == "/info":
                    src = os.path.join(work, "in.bin")
                    write(src, body)
                    return self._send(200, image_tools.info(src))

                if self.path == "/vision":
                    src = os.path.join(work, "in.bin")
                    out = os.path.join(work, "vision.jpg")
                    write(src, body)
                    image_tools.vision(src, out)
                    return self._send(200, read(out), "image/jpeg")

                if self.path == "/clean":
                    data = json.loads(body.decode("utf-8"))
                    src = os.path.join(work, "in.bin")
                    boxes = os.path.join(work, "boxes.json")
                    out = os.path.join(work, "clean.png")
                    write(src, base64.b64decode(data["image"]))
                    write(boxes, json.dumps(data.get("boxes", [])).encode("utf-8"))
                    image_tools.clean(src, boxes, out)
                    return self._send(200, read(out), "image/png")

                if self.path == "/pptx":
                    data = json.loads(body.decode("utf-8"))
                    job = data["job"]
                    if data.get("background"):
                        bg = os.path.join(work, "bg.png")
                        write(bg, base64.b64decode(data["background"]))
                        job["layers"] = [dict(L, src=bg) if L.get("type") == "image" else L for L in job.get("layers", [])]
                    else:
                        job["layers"] = [L for L in job.get("layers", []) if L.get("type") != "image"]
                    out = os.path.join(work, "creative.pptx")
                    build(job, out)
                    return self._send(200, read(out), "application/vnd.openxmlformats-officedocument.presentationml.presentation")

                return self._send(404, {"error": "Not found."})
        except Exception as err:  # report the message only; never echo request data back
            sys.stderr.write("error: %r\n" % (err,))
            return self._send(400, {"error": str(err)[:300]})


def write(path, data):
    with open(path, "wb") as f:
        f.write(data)


def read(path):
    with open(path, "rb") as f:
        return f.read()


def main():
    if not TOKEN:
        sys.exit("Set PY_SERVICE_TOKEN before starting the service.")
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"acanva python service on {host}:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
