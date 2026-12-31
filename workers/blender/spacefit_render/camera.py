"""Cadrage : la même caméra que le moteur de l'application, exprimée dans le repère de Blender.

Python pur, sans Blender : ce module se teste sur un poste de développement.

L'application (three.js, glTF) a Y vers le haut et la face avant vers +Z. Blender a Z vers le
haut : un point three `(x, y, z)` devient `(x, -z, y)`. Le cadrage reprend `frameBounds`
(`apps/web/src/three/stage/framing.ts`) : l'objet tient en entier dans l'image, quel que soit
son format.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

# Champ vertical de la caméra, en degrés : celui des vues de l'application.
FOV_DEG = 30.0

# Angles de prise de vue de la recette : azimut (0 = face, positif = vers la droite du meuble),
# élévation au-dessus de l'horizon, et marge autour du meuble (1 = au plus juste).
ANGLES: dict[str, tuple[float, float, float]] = {
    "three_quarter": (32.0, 16.0, 1.12),
    "front": (0.0, 8.0, 1.12),
    # Plan serré sur la matière : le meuble déborde volontairement du cadre.
    "detail": (38.0, 22.0, 0.55),
}


@dataclass(frozen=True)
class Shot:
    position: tuple[float, float, float]
    target: tuple[float, float, float]
    fov_deg: float
    clip_start: float
    clip_end: float


def to_blender(point: tuple[float, float, float]) -> tuple[float, float, float]:
    """Point du repère de l'application (Y haut) dans celui de Blender (Z haut)."""
    x, y, z = point
    return (x, -z, y)


def frame(lo: tuple[float, float, float], hi: tuple[float, float, float], angle: str, width: int, height: int) -> Shot:
    """Caméra qui cadre la boîte `lo`–`hi` (repère de Blender, mètres) pour l'angle de la recette."""
    azimuth_deg, elevation_deg, margin = ANGLES[angle]
    size = [hi[i] - lo[i] for i in range(3)]
    center = tuple((lo[i] + hi[i]) / 2 for i in range(3))
    radius = math.sqrt(sum(s * s for s in size)) / 2
    vertical = math.radians(FOV_DEG)
    horizontal = 2 * math.atan(math.tan(vertical / 2) * (width / height))
    distance = (radius * margin) / math.sin(min(vertical, horizontal) / 2)
    azimuth, elevation = math.radians(azimuth_deg), math.radians(elevation_deg)
    # Dans le repère de l'application : face avant vers +Z, donc vers -Y dans Blender.
    position = (
        center[0] + distance * math.sin(azimuth) * math.cos(elevation),
        center[1] - distance * math.cos(azimuth) * math.cos(elevation),
        center[2] + distance * math.sin(elevation),
    )
    return Shot(position=position, target=center, fov_deg=FOV_DEG, clip_start=max(distance / 100, 0.01), clip_end=distance * 20)
