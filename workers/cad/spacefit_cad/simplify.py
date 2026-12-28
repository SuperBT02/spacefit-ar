"""Allègement d'un maillage, gardé par remesure (§10.8, règle 6).

Jamais d'allègement à l'aveugle : chaque essai est remesuré face au maillage d'origine, et le
premier sous la tolérance est gardé. Aucun essai ne passe ? L'original est gardé tel quel.
"""
from __future__ import annotations

import fast_simplification
import numpy as np
import trimesh

from .measure import surface_deviation

Mesh = tuple[np.ndarray, np.ndarray]


def _reduce(vertices: np.ndarray, faces: np.ndarray, reduction: float) -> Mesh:
    welded = trimesh.Trimesh(vertices=vertices, faces=faces, process=False)
    welded.merge_vertices()
    points, indices = fast_simplification.simplify(np.asarray(welded.vertices, dtype=np.float32), np.asarray(welded.faces), target_reduction=reduction)
    return points.astype(np.float64), np.asarray(indices, dtype=np.int64)


def lighten(meshes: list[Mesh], budget: int, tolerance: float) -> tuple[list[Mesh], float, bool]:
    """Ramène le modèle sous `budget` triangles si c'est possible sans dépasser `tolerance` (mètres).

    Rend (maillages, écart mesuré, allégé ?). L'écart est gardé sous 90 % de la tolérance, pour
    laisser une marge à la mesure elle-même.
    """
    total = sum(len(faces) for _, faces in meshes)
    if total <= budget:
        return meshes, 0.0, False
    needed = 1.0 - budget / total
    # Du plus fort au plus doux : l'allègement visé, puis de moins en moins.
    for reduction in sorted({min(0.97, needed), 0.9, 0.75, 0.5, 0.3}, reverse=True):
        if reduction > min(0.97, needed) + 1e-9:
            continue
        candidate: list[Mesh] = []
        worst = 0.0
        for vertices, faces in meshes:
            if len(faces) < 200:
                candidate.append((vertices, faces))
                continue
            reduced = _reduce(vertices, faces, reduction)
            if len(reduced[1]) == 0:
                candidate.append((vertices, faces))
                continue
            deviation = surface_deviation(
                trimesh.Trimesh(vertices=vertices, faces=faces, process=False), trimesh.Trimesh(vertices=reduced[0], faces=reduced[1], process=False), samples=3000
            )
            worst = max(worst, deviation)
            if worst > tolerance * 0.9:
                break
            candidate.append(reduced)
        else:
            return candidate, worst, True
    return meshes, 0.0, False
