"""Exécute UN rendu dans CE processus : lit le modèle par son lien signé, le remesure, le rend,
écrit l'image par son lien signé, puis rend le résultat à l'API avec le secret du rendu.

Le worker n'a aucun accès à la base ni au stockage : il ne connaît que les adresses de la
demande. Il ne reçoit ni le nom de l'atelier, ni celui du client, ni celui du meuble.
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import time
import urllib.error
import urllib.request

from . import VERSION
from .recipe import InvalidJob, Job, mismatch, parse

_TIMEOUT = 120
_CHUNK = 1 << 20
MAX_MODEL_BYTES = 60 * 1024 * 1024
# Toujours annoncé : l'hébergeur de l'API refuse la signature par défaut d'urllib (Cloudflare, erreur 1010).
_USER_AGENT = f"spacefit-render/{VERSION}"


def _download(url: str, target: str) -> None:
    request = urllib.request.Request(url, headers={"user-agent": _USER_AGENT})
    received = 0
    with urllib.request.urlopen(request, timeout=_TIMEOUT) as response, open(target, "wb") as handle:
        while chunk := response.read(_CHUNK):
            received += len(chunk)
            if received > MAX_MODEL_BYTES:
                raise ValueError("model too large")
            handle.write(chunk)
    if received == 0:
        raise ValueError("empty model")


def _upload(job: Job, data: bytes) -> None:
    headers = {**job.output_headers, "content-length": str(len(data)), "user-agent": _USER_AGENT}
    headers.setdefault("content-type", "image/png")
    request = urllib.request.Request(job.output_url, data=data, method="PUT", headers=headers)
    with urllib.request.urlopen(request, timeout=_TIMEOUT):
        pass


def _callback(url: str, secret: str, report: dict) -> int:
    request = urllib.request.Request(
        url,
        data=json.dumps(report).encode("utf-8"),
        method="POST",
        headers={"content-type": "application/json", "authorization": f"Bearer {secret}", "user-agent": _USER_AGENT},
    )
    try:
        with urllib.request.urlopen(request, timeout=_TIMEOUT) as response:
            return int(response.status)
    except urllib.error.HTTPError as error:
        return int(error.code)


def work(job: Job, render) -> dict:
    """Télécharge, rend, vérifie les cotes et envoie l'image. `render` : `scene.render`, remplaçable dans les tests."""
    started = time.time()
    with tempfile.TemporaryDirectory(prefix="spacefit-render-") as folder:
        model, image = os.path.join(folder, "model.glb"), os.path.join(folder, "image.png")
        _download(job.input_url, model)
        result = render(job, model, image)
        seconds = round(time.time() - started, 2)
        measured = tuple(float(value) for value in result["measured"])
        # Le modèle rendu doit avoir les cotes annoncées, posé au sol : sinon aucune image ne sort.
        if mismatch(measured, job.expected, job.tolerance) is not None or abs(float(result["minZ"])) > job.tolerance:
            return {"ok": False, "reason": "dimension_mismatch", "computeSeconds": seconds}
        with open(image, "rb") as handle:
            _upload(job, handle.read())
    return {"ok": True, "measured": {"width": measured[0], "depth": measured[1], "height": measured[2]}, "computeSeconds": round(time.time() - started, 2)}


def run(payload: dict, render=None) -> dict | None:
    """Exécute le rendu et rend le rapport envoyé à l'API (utile aux tests)."""
    try:
        job = parse(payload)
    except InvalidJob as error:
        # Sans demande lisible, il n'y a personne à qui répondre de façon sûre.
        print(f"render: demande refusée ({error})", file=sys.stderr)
        return None
    if render is None:
        from .scene import render as render_scene  # noqa: PLC0415 - Blender n'est chargé qu'ici

        render = render_scene
    try:
        report = work(job, render)
    except Exception as error:  # toute panne devient un échec propre, jamais un rendu muet
        print(f"render {job.render_id}: {type(error).__name__}: {error}", file=sys.stderr)
        report = {"ok": False, "reason": "renderer_failed"}
    status = _callback(job.callback_url, job.callback_secret, report)
    print(f"render {job.render_id}: ok={report['ok']} reason={report.get('reason', '-')} callback={status}", file=sys.stderr)
    return report
