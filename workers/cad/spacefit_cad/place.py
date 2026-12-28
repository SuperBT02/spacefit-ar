"""Mise en place d'un modèle : mètres, Y vers le haut, face avant vers +Z, centré, posé au sol.

RÈGLE D'OR du projet : 1 unité = 1 mètre, sol à y = 0, `min.y == 0`. Aucune autre mise à l'échelle
que celle que l'artisan a confirmée.
"""
from __future__ import annotations

import numpy as np

# Quarts de tour autour de Y pour amener le côté désigné vers +Z (mêmes valeurs que
# `FRONT_QUARTER_TURNS` de packages/core/src/import/scale.ts).
QUARTER_TURNS = {"front": 0, "right": -1, "back": 2, "left": 1}


def to_y_up(points: np.ndarray, up_axis: str) -> np.ndarray:
    """Repère du fichier -> X à droite, Y en haut, Z vers l'avant."""
    if up_axis == "z":
        return np.column_stack([points[:, 0], points[:, 2], -points[:, 1]])
    return np.asarray(points, dtype=np.float64).copy()


def turn(points: np.ndarray, front: str) -> np.ndarray:
    """Tourne autour de Y, par quarts de tour exacts (aucune erreur d'arrondi)."""
    turns = QUARTER_TURNS[front] % 4
    x, y, z = points[:, 0], points[:, 1], points[:, 2]
    if turns == 0:
        return points.copy()
    if turns == 1:  # +90° : x -> -z, z -> x
        return np.column_stack([z, y, -x])
    if turns == 2:
        return np.column_stack([-x, y, -z])
    return np.column_stack([-z, y, x])  # -90° : x -> z


def orient(points: np.ndarray, up_axis: str, scale: float, front: str) -> np.ndarray:
    return turn(to_y_up(points, up_axis) * scale, front)


def settle(groups: list[np.ndarray], bounds: tuple[np.ndarray, np.ndarray] | None = None) -> tuple[list[np.ndarray], np.ndarray]:
    """Centre en X et Z et pose à y = 0. `bounds` : boîte de référence (exacte) si elle est connue.

    Rend les groupes déplacés et le décalage appliqué.
    """
    if bounds is None:
        stacked = np.vstack(groups)
        low, high = stacked.min(axis=0), stacked.max(axis=0)
    else:
        low, high = bounds
    shift = np.array([-(low[0] + high[0]) / 2, -low[1], -(low[2] + high[2]) / 2])
    return [group + shift for group in groups], shift


def oriented_bounds(bounds: tuple[np.ndarray, np.ndarray], up_axis: str, scale: float, front: str) -> tuple[np.ndarray, np.ndarray]:
    """Boîte englobante après orientation : les quarts de tour gardent une boîte alignée sur les axes."""
    corners = np.array([[x, y, z] for x in (bounds[0][0], bounds[1][0]) for y in (bounds[0][1], bounds[1][1]) for z in (bounds[0][2], bounds[1][2])])
    moved = orient(corners, up_axis, scale, front)
    return moved.min(axis=0), moved.max(axis=0)


def size_of(low: np.ndarray, high: np.ndarray) -> dict[str, float]:
    """Cotes hors-tout : L = X, P = Z, H = Y."""
    extent = high - low
    return {"width": float(extent[0]), "depth": float(extent[2]), "height": float(extent[1])}
