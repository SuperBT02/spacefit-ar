"""Exécute UN job dans CE processus : lit l'original par son lien signé, analyse ou convertit,
écrit les sorties par leurs liens signés, puis rend le résultat à l'API avec le secret du job.

Le convertisseur n'a aucun accès à la base ni au stockage : il ne connaît que les adresses de
la demande. Un fichier = un processus (les lecteurs d'OpenCASCADE gardent leurs réglages d'un
fichier au suivant, §10.8).

    python -m spacefit_cad.job demande.json
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import urllib.error
import urllib.request

from . import VERSION
from .model import Rejected

_TIMEOUT = 120
_CHUNK = 1 << 20


# Toujours annoncé : l'hébergeur de l'API refuse la signature par défaut d'urllib (Cloudflare, erreur 1010).
_USER_AGENT = f"spacefit-cad/{VERSION}"


def _check_url(url: str) -> str:
    if not isinstance(url, str) or not url.startswith(("http://", "https://")):
        raise ValueError("adresse refusée")
    return url


def _download(url: str, target: str, expected_bytes: int) -> None:
    request = urllib.request.Request(_check_url(url), headers={"user-agent": _USER_AGENT})
    received = 0
    with urllib.request.urlopen(request, timeout=_TIMEOUT) as response, open(target, "wb") as handle:
        while chunk := response.read(_CHUNK):
            received += len(chunk)
            # Le fichier ne peut pas être plus gros que ce que l'API a enregistré.
            if received > expected_bytes:
                raise Rejected("unreadable", "Le fichier reçu est plus gros que le fichier déclaré.")
            handle.write(chunk)
    if received != expected_bytes:
        raise Rejected("unreadable", "Le fichier reçu est incomplet.")


def _upload(url: str, data: bytes) -> None:
    request = urllib.request.Request(_check_url(url), data=data, method="PUT", headers={"content-type": "application/octet-stream", "content-length": str(len(data)), "user-agent": _USER_AGENT})
    with urllib.request.urlopen(request, timeout=_TIMEOUT):
        pass


def _callback(payload: dict, report: dict) -> int:
    body = json.dumps(report).encode("utf-8")
    request = urllib.request.Request(
        _check_url(payload["callbackUrl"]),
        data=body,
        method="POST",
        headers={"content-type": "application/json", "authorization": f"Bearer {payload['callbackSecret']}", "user-agent": _USER_AGENT},
    )
    try:
        with urllib.request.urlopen(request, timeout=_TIMEOUT) as response:
            return int(response.status)
    except urllib.error.HTTPError as error:
        return int(error.code)


def work(payload: dict, path: str) -> dict:
    """Analyse ou convertit le fichier déjà sur le disque. Rend le rapport à envoyer à l'API."""
    from . import pipeline

    file_format = payload["input"]["format"]
    if payload["kind"] == "cad_analysis":
        result = pipeline.analyse(path, file_format)
        preview = result.pop("preview")
        _upload(payload["outputs"]["preview"], preview)
        return {"ok": True, **result, "preview": {"sizeBytes": len(preview), "triangles": result["analysis"]["triangles"], "sha256": pipeline.sha256_bytes(preview)}}
    if payload["kind"] == "cad_conversion":
        params = payload["params"]
        result = pipeline.convert(path, file_format, float(params["unitScale"]), str(params["front"]), float(params["toleranceM"]))
        files = result.pop("files", {})
        # Rien n'est écrit si la conversion est refusée : aucune sortie hors tolérance n'existe.
        for kind, data in files.items():
            _upload(payload["outputs"][kind], data)
        return result
    raise ValueError("type de job inconnu")


def run(payload: dict) -> dict:
    """Exécute le job et rend le rapport envoyé à l'API (utile aux tests)."""
    try:
        with tempfile.TemporaryDirectory(prefix="spacefit-cad-") as folder:
            path = os.path.join(folder, f"original.{payload['input']['format']}")
            _download(payload["input"]["url"], path, int(payload["input"]["sizeBytes"]))
            report = work(payload, path)
    except Rejected as rejection:
        report = {"ok": False, "reason": rejection.reason, "message": rejection.message[:400]}
    except Exception as error:  # toute panne devient un échec propre, jamais un job muet
        print(f"job {payload.get('jobId')}: {type(error).__name__}: {error}", file=sys.stderr)
        report = {"ok": False, "reason": "failed", "message": f"Erreur du convertisseur ({type(error).__name__})."}
    status = _callback(payload, report)
    print(f"job {payload.get('jobId')} {payload.get('kind')}: ok={report['ok']} reason={report.get('reason', '-')} callback={status}", file=sys.stderr)
    return report


def main() -> None:
    with open(sys.argv[1], encoding="utf-8") as handle:
        payload = json.load(handle)
    run(payload)


if __name__ == "__main__":
    main()
