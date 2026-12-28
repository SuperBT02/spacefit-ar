"""Proposition de la face avant (§10.8, règle 3) : symétrie gauche-droite pour trouver la
largeur, puis le côté du dossier pour le sens. Une proposition seulement : l'artisan valide."""
from __future__ import annotations

import numpy as np
import trimesh

_SYMMETRY_THRESHOLD = 0.004
_BACKREST_SHIFT = 0.08


def _symmetry(mesh: trimesh.Trimesh, axis: int, samples: int = 2000) -> float:
    points, _ = trimesh.sample.sample_surface(mesh, samples, seed=2)
    center = (mesh.bounds[0][axis] + mesh.bounds[1][axis]) / 2
    mirrored = points.copy()
    mirrored[:, axis] = 2 * center - mirrored[:, axis]
    _, distances, _ = trimesh.proximity.closest_point(mesh, mirrored)
    return float(np.mean(distances) / np.linalg.norm(mesh.bounds[1] - mesh.bounds[0]))


def _top_shift(mesh: trimesh.Trimesh, depth_axis: int) -> float:
    """Décalage du haut du meuble le long de la profondeur, en fraction de la profondeur."""
    points, _ = trimesh.sample.sample_surface(mesh, 5000, seed=3)
    low, high = mesh.bounds
    top = points[points[:, 1] > low[1] + 0.6 * (high[1] - low[1])]
    if len(top) < 50:
        return 0.0
    return float((top[:, depth_axis].mean() - (low[depth_axis] + high[depth_axis]) / 2) / max(high[depth_axis] - low[depth_axis], 1e-9))


def propose_front(mesh: trimesh.Trimesh) -> tuple[str, bool]:
    """Rend (côté du fichier proposé comme face avant, proposition sûre ?). `mesh` est Y vers le haut."""
    try:
        along_x, along_z = _symmetry(mesh, 0) < _SYMMETRY_THRESHOLD, _symmetry(mesh, 2) < _SYMMETRY_THRESHOLD
    except Exception:  # un maillage dégénéré ne doit pas faire échouer l'analyse
        return "front", False
    size = mesh.bounds[1] - mesh.bounds[0]
    if along_x and along_z:
        # Deux symétries : la largeur est la plus grande cote, mais avant et arrière se valent.
        return ("front" if size[0] >= size[2] else "right"), False
    if not along_x and not along_z:
        return "front", False
    width_axis = 0 if along_x else 2
    depth_axis = 2 if along_x else 0
    shift = _top_shift(mesh, depth_axis)
    if abs(shift) <= _BACKREST_SHIFT:
        return ("front" if width_axis == 0 else "right"), False
    # L'avant est à l'opposé du dossier.
    toward_positive = shift < 0
    if width_axis == 0:
        return ("front" if toward_positive else "back"), True
    return ("right" if toward_positive else "left"), True
