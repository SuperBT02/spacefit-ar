"""Un job de bout en bout, face à une fausse API : lecture par lien, écriture des sorties, rappel."""
from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from spacefit_cad import job


class FakeApi:
    def __init__(self, original: bytes) -> None:
        self.original = original
        self.stored: dict[str, bytes] = {}
        self.reports: list[tuple[str, dict]] = []
        api = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self) -> None:  # noqa: N802
                self.send_response(200)
                self.send_header("content-length", str(len(api.original)))
                self.end_headers()
                self.wfile.write(api.original)

            def do_PUT(self) -> None:  # noqa: N802
                api.stored[self.path] = self.rfile.read(int(self.headers["content-length"]))
                self.send_response(204)
                self.end_headers()

            def do_POST(self) -> None:  # noqa: N802
                body = json.loads(self.rfile.read(int(self.headers["content-length"])))
                api.reports.append((self.headers.get("authorization", ""), body))
                self.send_response(200)
                self.send_header("content-length", "2")
                self.end_headers()
                self.wfile.write(b"{}")

            def log_message(self, *args) -> None:
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def payload(self, kind: str, file_format: str, **extra) -> dict:
        outputs = {"preview": f"{self.url}/preview"} if kind == "cad_analysis" else {name: f"{self.url}/{name}" for name in ("web", "mobile", "usdz")}
        return {
            "kind": kind,
            "jobId": "00000000-0000-4000-8000-000000000001",
            "callbackUrl": f"{self.url}/report",
            "callbackSecret": "s" * 64,
            "deadlineAt": "2099-01-01T00:00:00Z",
            "input": {"url": f"{self.url}/original", "format": file_format, "name": f"meuble.{file_format}", "sizeBytes": len(self.original)},
            "outputs": outputs,
            **extra,
        }


@pytest.fixture
def api(buffet_step):
    with open(buffet_step, "rb") as handle:
        fake = FakeApi(handle.read())
    yield fake
    fake.server.shutdown()


def test_analysis_uploads_a_preview_and_reports_with_the_job_secret(api):
    report = job.run(api.payload("cad_analysis", "step"))
    assert report["ok"] is True
    assert api.stored["/preview"][:4] == b"glTF"
    assert report["preview"]["sizeBytes"] == len(api.stored["/preview"])
    authorization, sent = api.reports[0]
    assert authorization == "Bearer " + "s" * 64
    assert sent["analysis"]["parts"] == 12
    assert "preview" in sent and isinstance(sent["preview"], dict)


def test_conversion_uploads_every_output_it_reports(api):
    report = job.run(api.payload("cad_conversion", "step", params={"unitScale": 0.001, "front": "front", "toleranceM": 0.0005}))
    assert report["ok"] is True
    assert "files" not in report
    assert set(api.stored) == {"/web", "/mobile", "/usdz"}
    for output in report["outputs"]:
        assert output["sizeBytes"] == len(api.stored[f"/{output['kind']}"])


def test_a_refused_conversion_writes_no_output(api):
    # Tolérance impossible à tenir : la conversion est refusée et rien n'est envoyé au stockage.
    report = job.run(api.payload("cad_conversion", "step", params={"unitScale": 0.001, "front": "front", "toleranceM": 1e-9}))
    assert report["ok"] is False
    assert report["reason"] == "out_of_tolerance"
    assert api.stored == {}
    assert api.reports[0][1]["report"]["maxDeviationM"] > 1e-9


def test_a_wrong_file_becomes_a_clean_refusal(api):
    report = job.run(api.payload("cad_analysis", "glb"))
    assert report == {"ok": False, "reason": "wrong_type", "message": report["message"]}
    assert api.reports[0][1]["reason"] == "wrong_type"


def test_a_truncated_download_is_refused(api):
    payload = api.payload("cad_analysis", "step")
    payload["input"]["sizeBytes"] += 10
    assert job.run(payload)["reason"] == "unreadable"
