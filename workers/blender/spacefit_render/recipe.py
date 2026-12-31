"""Recette de rendu : des choix dans des listes, jamais du code. Python pur, sans Blender."""
from __future__ import annotations

from dataclasses import dataclass

from .camera import ANGLES


@dataclass(frozen=True)
class Ambiance:
    # Couleur du fond et du sol (linéaire), force de l'éclairage ambiant.
    backdrop: tuple[float, float, float]
    world_strength: float
    # Lumière principale : énergie, couleur, hauteur et direction en degrés, douceur des ombres.
    sun_energy: float
    sun_color: tuple[float, float, float]
    sun_elevation: float
    sun_azimuth: float
    sun_softness: float


AMBIANCES: dict[str, Ambiance] = {
    # Studio clair : fond neutre, lumière large, ombres douces.
    "studio": Ambiance((0.82, 0.82, 0.83), 1.0, 3.2, (1.0, 0.98, 0.95), 52.0, 35.0, 14.0),
    # Salon de jour : fond chaud, soleil plus bas et plus doré.
    "living": Ambiance((0.80, 0.74, 0.66), 0.85, 4.2, (1.0, 0.92, 0.80), 34.0, 55.0, 6.0),
    # Atelier : fond gris plus froid, lumière franche venue du haut.
    "workshop": Ambiance((0.62, 0.64, 0.66), 0.9, 3.6, (0.96, 0.98, 1.0), 64.0, -30.0, 9.0),
}

MAX_PIXELS = 2400


class InvalidJob(ValueError):
    """La demande ne respecte pas le format attendu : le rendu est refusé avant tout calcul."""


def _positive(value: object, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 < float(value) <= 100:
        raise InvalidJob(name)
    return float(value)


@dataclass(frozen=True)
class Job:
    render_id: str
    ambiance: str
    angle: str
    width: int
    height: int
    # Cotes annoncées par l'API, en mètres : largeur (X), profondeur, hauteur.
    expected: tuple[float, float, float]
    tolerance: float
    input_url: str
    output_url: str
    output_headers: dict[str, str]
    callback_url: str
    callback_secret: str


def parse(payload: dict) -> Job:
    """Lit la demande de l'API. Tout ce qui sort des listes est refusé."""
    if not isinstance(payload, dict) or payload.get("kind") != "render":
        raise InvalidJob("kind")
    recipe = payload.get("recipe")
    size = payload.get("size")
    dims = payload.get("dimensions")
    if not isinstance(recipe, dict) or not isinstance(size, dict) or not isinstance(dims, dict):
        raise InvalidJob("shape")
    if recipe.get("ambiance") not in AMBIANCES or recipe.get("angle") not in ANGLES:
        raise InvalidJob("recipe")
    width, height = size.get("width"), size.get("height")
    if not all(isinstance(v, int) and not isinstance(v, bool) and 64 <= v <= MAX_PIXELS for v in (width, height)):
        raise InvalidJob("size")
    urls = []
    for holder, key in ((payload.get("input"), "url"), (payload.get("output"), "url"), (payload, "callbackUrl")):
        url = holder.get(key) if isinstance(holder, dict) else None
        if not isinstance(url, str) or not url.startswith(("http://", "https://")):
            raise InvalidJob("url")
        urls.append(url)
    headers = payload["output"].get("headers") or {}
    if not isinstance(headers, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in headers.items()):
        raise InvalidJob("headers")
    secret = payload.get("callbackSecret")
    if not isinstance(secret, str) or len(secret) < 16:
        raise InvalidJob("secret")
    return Job(
        render_id=str(payload.get("renderId", "")),
        ambiance=recipe["ambiance"],
        angle=recipe["angle"],
        width=width,
        height=height,
        expected=(_positive(dims.get("width"), "width"), _positive(dims.get("depth"), "depth"), _positive(dims.get("height"), "height")),
        tolerance=_positive(payload.get("toleranceM"), "toleranceM"),
        input_url=urls[0],
        output_url=urls[1],
        output_headers=dict(headers),
        callback_url=urls[2],
        callback_secret=secret,
    )


def mismatch(measured: tuple[float, float, float], expected: tuple[float, float, float], tolerance: float) -> float | None:
    """Plus grand écart entre cotes relues et cotes annoncées, s'il dépasse la tolérance."""
    gap = max(abs(measured[i] - expected[i]) for i in range(3))
    return gap if gap > tolerance else None
