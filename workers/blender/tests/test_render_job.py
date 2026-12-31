"""Tests du worker de rendu, sans Blender : cadrage, lecture de la demande, enchaînement du job."""
import http.server
import json
import math
import threading

import pytest

from spacefit_render import job as job_module
from spacefit_render.camera import frame, to_blender
from spacefit_render.recipe import InvalidJob, mismatch, parse


def payload(base: str, **changes) -> dict:
    value = {
        "kind": "render",
        "renderId": "5b0e1c7a-0000-4000-8000-000000000001",
        "recipe": {"ambiance": "studio", "angle": "three_quarter", "format": "landscape"},
        "size": {"width": 1600, "height": 1200},
        "dimensions": {"width": 1.8, "depth": 0.34, "height": 2.1},
        "toleranceM": 0.001,
        "input": {"url": f"{base}/model"},
        "output": {"url": f"{base}/image", "headers": {"content-type": "image/png"}},
        "callbackUrl": f"{base}/report",
        "callbackSecret": "s" * 64,
        "deadlineAt": "2026-12-31T15:00:00+00:00",
    }
    value.update(changes)
    return value


class Recorder(http.server.BaseHTTPRequestHandler):
    seen: list = []

    def log_message(self, *args):  # silence
        pass

    def do_GET(self):
        self.seen.append(("GET", self.path, dict(self.headers), b""))
        body = b"glTF-model-bytes"
        self.send_response(200)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _write(self, method):
        body = self.rfile.read(int(self.headers.get("content-length", 0)))
        self.seen.append((method, self.path, dict(self.headers), body))
        self.send_response(200)
        self.send_header("content-length", "2")
        self.end_headers()
        self.wfile.write(b"{}")

    def do_PUT(self):
        self._write("PUT")

    def do_POST(self):
        self._write("POST")


@pytest.fixture
def api():
    Recorder.seen = []
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Recorder)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()


def fake_render(measured=(1.8, 0.34, 2.1), min_z=0.0):
    def render(job, model_path, image_path):
        with open(model_path, "rb") as handle:
            assert handle.read() == b"glTF-model-bytes"
        with open(image_path, "wb") as handle:
            handle.write(b"\x89PNG-image")
        return {"measured": measured, "minZ": min_z, "device": "test", "computeSeconds": 1.0}

    return render


def test_camera_matches_the_application_framing():
    # Bibliothèque 180 x 34 x 210 cm posée au sol, repère de Blender.
    shot = frame((-0.9, -0.17, 0.0), (0.9, 0.17, 2.1), "three_quarter", 1600, 1200)
    radius = math.hypot(1.8, 0.34, 2.1) / 2
    distance = radius * 1.12 / math.sin(math.radians(30) / 2)
    assert shot.target == pytest.approx((0.0, 0.0, 1.05))
    assert math.dist(shot.position, shot.target) == pytest.approx(distance)
    # Vue de trois quarts : la caméra est devant le meuble (-Y), à sa droite (+X), au-dessus du centre.
    assert shot.position[0] > 0 and shot.position[1] < 0 and shot.position[2] > 1.05
    # En format portrait, c'est le champ horizontal, plus étroit, qui fixe la distance.
    assert math.dist(frame((-0.9, -0.17, 0.0), (0.9, 0.17, 2.1), "three_quarter", 1200, 1600).position, shot.target) > distance
    front = frame((-0.9, -0.17, 0.0), (0.9, 0.17, 2.1), "front", 1600, 1200)
    assert front.position[0] == pytest.approx(0.0)
    assert to_blender((1.0, 2.0, 3.0)) == (1.0, -3.0, 2.0)


def test_request_outside_the_lists_is_refused():
    base = "https://api.example.test"
    assert parse(payload(base)).expected == (1.8, 0.34, 2.1)
    for bad in (
        payload(base, kind="cad_conversion"),
        payload(base, recipe={"ambiance": "studio", "angle": "from_script", "format": "landscape"}),
        payload(base, recipe={"ambiance": "import os", "angle": "front", "format": "landscape"}),
        payload(base, size={"width": 99999, "height": 1200}),
        payload(base, dimensions={"width": 0, "depth": 0.34, "height": 2.1}),
        payload(base, input={"url": "file:///etc/passwd"}),
        payload(base, callbackSecret="court"),
    ):
        with pytest.raises(InvalidJob):
            parse(bad)


def test_mismatch_is_measured_in_metres():
    assert mismatch((1.8004, 0.34, 2.1), (1.8, 0.34, 2.1), 0.001) is None
    assert mismatch((1.8, 0.34, 2.105), (1.8, 0.34, 2.1), 0.001) == pytest.approx(0.005)


def test_job_downloads_renders_uploads_and_reports(api):
    report = job_module.run(payload(api), fake_render())
    assert report["ok"] is True
    assert report["measured"] == {"width": 1.8, "depth": 0.34, "height": 2.1}
    methods = [(method, path) for method, path, _, _ in Recorder.seen]
    assert methods == [("GET", "/model"), ("PUT", "/image"), ("POST", "/report")]
    put, post = Recorder.seen[1], Recorder.seen[2]
    assert put[3] == b"\x89PNG-image"
    assert post[2]["Authorization"] == "Bearer " + "s" * 64
    assert json.loads(post[3])["ok"] is True
    # L'hébergeur de l'API refuse la signature par défaut d'urllib.
    assert all(headers["User-Agent"].startswith("spacefit-render/") for _, _, headers, _ in Recorder.seen)


def test_distorted_or_floating_model_produces_no_image(api):
    for render in (fake_render(measured=(1.8, 0.34, 2.105)), fake_render(min_z=0.02)):
        Recorder.seen = []
        report = job_module.run(payload(api), render)
        assert report == {"ok": False, "reason": "dimension_mismatch", "computeSeconds": report["computeSeconds"]}
        assert [method for method, *_ in Recorder.seen] == ["GET", "POST"]


def test_a_crash_becomes_a_clean_failure(api):
    def crash(job, model_path, image_path):
        raise RuntimeError("cycles")

    assert job_module.run(payload(api), crash) == {"ok": False, "reason": "renderer_failed"}
    assert [method for method, *_ in Recorder.seen] == ["GET", "POST"]
    assert job_module.run({"kind": "render"}, fake_render()) is None
