"""Remesure d'une sortie face à sa référence (EF-22). Tout est en mètres."""
from __future__ import annotations

import numpy as np
import trimesh


def merged(meshes: list[tuple[np.ndarray, np.ndarray]]) -> trimesh.Trimesh:
    vertices, faces, offset = [], [], 0
    for points, indices in meshes:
        vertices.append(points)
        faces.append(indices + offset)
        offset += len(points)
    return trimesh.Trimesh(vertices=np.vstack(vertices), faces=np.vstack(faces), process=False)


def one_way(source: trimesh.Trimesh, target: trimesh.Trimesh, samples: int, seed: int) -> float:
    """Plus grande distance d'un point de `source` (surface et sommets extrêmes) à la surface `target`."""
    points, _ = trimesh.sample.sample_surface(source, samples, seed=seed)
    # Les sommets les plus excentrés sont ceux qu'un allègement déplace le plus.
    center = source.vertices.mean(axis=0)
    far = np.argsort(-np.linalg.norm(source.vertices - center, axis=1))[: min(400, len(source.vertices))]
    points = np.vstack([points, source.vertices[far]])
    _, distances, _ = trimesh.proximity.closest_point(target, points)
    return float(distances.max())


def surface_deviation(a: trimesh.Trimesh, b: trimesh.Trimesh, samples: int = 4000) -> float:
    """Écart maximal entre deux surfaces, mesuré dans les deux sens."""
    return max(one_way(a, b, samples, 1), one_way(b, a, samples, 2))


def bounds_error(low: np.ndarray, high: np.ndarray, expected_low: np.ndarray, expected_high: np.ndarray) -> float:
    """Plus grand écart sur une cote hors-tout."""
    return float(np.abs((high - low) - (expected_high - expected_low)).max())
