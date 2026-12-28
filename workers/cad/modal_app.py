"""Convertisseur CAO sur Modal : même code et même protocole que le serveur local.

NON DÉPLOYÉ et non essayé à ce jour (28/12/2026). À déployer quand l'API sera en ligne : le
convertisseur doit pouvoir joindre l'API pour lire l'original et rendre son résultat, ce qui est
impossible tant qu'elle tourne sur un poste de développement.

    modal deploy workers/cad/modal_app.py

Réglages côté Modal : un secret `spacefit-cad` portant `CAD_WORKER_TOKEN`, le même jeton que
`CAD_WORKER_TOKEN` de l'API. Côté API : `JOBS_MODE=http` et `CAD_WORKER_URL` = l'adresse rendue
par le déploiement, suivie de `/jobs`.

Chaque job tourne dans son propre conteneur (un fichier = un processus), sans GPU, avec une durée
maximale. Le conteneur n'a ni base ni clé de stockage : seulement les liens signés du job.
"""
from __future__ import annotations

import os

import modal

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libgl1", "libglu1-mesa", "libxrender1", "libxext6")
    .pip_install_from_requirements(os.path.join(os.path.dirname(__file__), "requirements.txt"))
    .add_local_python_source("spacefit_cad")
)
app = modal.App("spacefit-cad", image=image)


@app.function(timeout=20 * 60, cpu=2.0, memory=4096, max_containers=4)
def run_job(payload: dict) -> None:
    from spacefit_cad.job import run

    run(payload)


@app.function(secrets=[modal.Secret.from_name("spacefit-cad")])
@modal.fastapi_endpoint(method="POST", label="spacefit-cad")
def jobs(payload: dict, authorization: str = "") -> dict:
    from fastapi import HTTPException

    if authorization != f"Bearer {os.environ['CAD_WORKER_TOKEN']}":
        raise HTTPException(status_code=401)
    if payload.get("kind") not in ("cad_analysis", "cad_conversion"):
        raise HTTPException(status_code=400)
    run_job.spawn(payload)
    return {"ok": True}
