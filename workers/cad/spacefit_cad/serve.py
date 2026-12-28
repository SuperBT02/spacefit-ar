"""Convertisseur local : reçoit les jobs de l'API en HTTP et lance UN processus par fichier.

    python -m spacefit_cad.serve            # écoute sur http://127.0.0.1:8790/jobs

Même protocole que le point d'entrée Modal (`modal_app.py`) : l'API ne voit pas la différence.
N'écoute que sur la machine locale. `CAD_WORKER_TOKEN`, s'il est défini, est exigé en jeton.
"""
from __future__ import annotations

import datetime
import json
import os
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = "127.0.0.1"
PORT = int(os.environ.get("CAD_WORKER_PORT", "8790"))
TOKEN = os.environ.get("CAD_WORKER_TOKEN", "")
MAX_BODY = 64 * 1024
# Deux conversions à la fois au plus : OpenCASCADE est gourmand en mémoire.
_pool = ThreadPoolExecutor(max_workers=2)


def _seconds_left(deadline: str) -> float:
    try:
        end = datetime.datetime.fromisoformat(deadline.replace("Z", "+00:00"))
    except ValueError:
        return 600.0
    return max(5.0, (end - datetime.datetime.now(datetime.timezone.utc)).total_seconds())


def _run(payload: dict) -> None:
    with tempfile.TemporaryDirectory(prefix="spacefit-job-") as folder:
        request = os.path.join(folder, "demande.json")
        with open(request, "w", encoding="utf-8") as handle:
            json.dump(payload, handle)
        try:
            # Processus séparé, arrêté à l'échéance du job : l'API a déjà rendu le quota à ce moment-là.
            subprocess.run([sys.executable, "-m", "spacefit_cad.job", request], timeout=_seconds_left(str(payload.get("deadlineAt", ""))), check=False)
        except subprocess.TimeoutExpired:
            print(f"job {payload.get('jobId')}: arrêté à l'échéance", file=sys.stderr)


class Handler(BaseHTTPRequestHandler):
    def _answer(self, status: int, body: dict) -> None:
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:  # noqa: N802 (nom imposé par http.server)
        self._answer(200 if self.path == "/health" else 404, {"ok": self.path == "/health"})

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/jobs":
            return self._answer(404, {"ok": False})
        if TOKEN and self.headers.get("authorization", "") != f"Bearer {TOKEN}":
            return self._answer(401, {"ok": False})
        length = int(self.headers.get("content-length", "0") or 0)
        if length <= 0 or length > MAX_BODY:
            return self._answer(413, {"ok": False})
        try:
            payload = json.loads(self.rfile.read(length))
            if payload["kind"] not in ("cad_analysis", "cad_conversion") or not isinstance(payload["callbackSecret"], str):
                raise ValueError("demande invalide")
        except (ValueError, KeyError, TypeError):
            return self._answer(400, {"ok": False})
        _pool.submit(_run, payload)
        return self._answer(202, {"ok": True})

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        print(f"{self.address_string()} {format % args}", file=sys.stderr)


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Convertisseur CAO SpaceFit sur http://{HOST}:{PORT}/jobs (Ctrl+C pour arrêter)", file=sys.stderr)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
