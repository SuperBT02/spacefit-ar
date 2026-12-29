"""Convertisseur CAO sur Modal : même code et même protocole que le serveur local.

Le convertisseur doit pouvoir joindre l'API pour lire l'original et rendre son résultat : il ne
sert donc qu'une API en ligne (version de test ou production), jamais un poste de développement.

    cd workers/cad && .venv/Scripts/python -m modal deploy modal_app.py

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


# Le point d'entrée ne fait que vérifier le jeton et lancer le job : une image légère lui suffit.
web_image = modal.Image.debian_slim(python_version="3.12").pip_install("fastapi[standard]==0.170.1")


@app.function(image=web_image, secrets=[modal.Secret.from_name("spacefit-cad")], max_containers=2)
@modal.asgi_app(label="spacefit-cad")
def web():
    from fastapi import FastAPI, Header, HTTPException

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @api.post("/jobs", status_code=202)
    def jobs(payload: dict, authorization: str = Header(default="")) -> dict:
        # Même contrôle que le serveur local (`spacefit_cad.serve`) : jeton, puis forme de la demande.
        if authorization != f"Bearer {os.environ['CAD_WORKER_TOKEN']}":
            raise HTTPException(status_code=401)
        if payload.get("kind") not in ("cad_analysis", "cad_conversion") or not isinstance(payload.get("callbackSecret"), str):
            raise HTTPException(status_code=400)
        run_job.spawn(payload)
        return {"ok": True}

    return api
