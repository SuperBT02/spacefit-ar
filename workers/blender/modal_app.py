"""Worker de rendu sur Modal : Blender Cycles, GPU en région UE.

Le worker doit pouvoir joindre l'API pour lire le modèle et rendre son résultat : il ne sert donc
qu'une API en ligne (version de test ou production), jamais un poste de développement.

    cd workers/blender && ../cad/.venv/Scripts/python -m modal deploy modal_app.py

Réglages côté Modal : un secret `spacefit-render` portant `RENDER_WORKER_TOKEN`, le même jeton que
`RENDER_WORKER_TOKEN` de l'API. Côté API : `RENDER_MODE=http` et `RENDER_WORKER_URL` = l'adresse
rendue par le déploiement, suivie de `/jobs`.

Chaque rendu tourne dans son propre conteneur, avec une durée maximale. Le conteneur n'a ni base
ni clé de stockage : seulement les liens signés du rendu.
"""
from __future__ import annotations

import os

import modal

# Blender 5.2 LTS en module Python (Python 3.13). Versions figées : celles de l'essai du 31/12/2026.
image = (
    modal.Image.debian_slim(python_version="3.13")
    .apt_install("libxrender1", "libxi6", "libxkbcommon0", "libgl1", "libegl1", "libsm6", "libxxf86vm1", "libxfixes3", "libgomp1", "libice6")
    .pip_install("bpy==5.2.6")
    .add_local_python_source("spacefit_render")
)
app = modal.App("spacefit-render", image=image)

# Plusieurs cartes acceptées : le 31/12/2026, aucun L4 n'a été disponible en région `eu` pendant
# 25 minutes. `region="eu"` garde le calcul en Europe (majoration de 15 %).
GPUS = ["L4", "A10", "T4", "L40S", "A100"]


@app.function(gpu=GPUS, region="eu", timeout=15 * 60, max_containers=3)
def run_render(payload: dict) -> None:
    from spacefit_render.job import run

    run(payload)


# Le point d'entrée ne fait que vérifier le jeton et lancer le rendu : une image légère lui suffit.
web_image = modal.Image.debian_slim(python_version="3.12").pip_install("fastapi[standard]==0.170.1")


@app.function(image=web_image, secrets=[modal.Secret.from_name("spacefit-render")], max_containers=2, region="eu")
@modal.asgi_app(label="spacefit-render")
def web():
    from fastapi import FastAPI, Header, HTTPException

    api = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @api.post("/jobs", status_code=202)
    def jobs(payload: dict, authorization: str = Header(default="")) -> dict:
        if authorization != f"Bearer {os.environ['RENDER_WORKER_TOKEN']}":
            raise HTTPException(status_code=401)
        if payload.get("kind") != "render" or not isinstance(payload.get("callbackSecret"), str):
            raise HTTPException(status_code=400)
        run_render.spawn(payload)
        return {"ok": True}

    return api
