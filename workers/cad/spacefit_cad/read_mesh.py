"""Lecture d'un maillage (GLB, OBJ, STL) avec trimesh.

Le fichier est non fiable : il est lu depuis un flux, sans résolveur, donc aucune référence à un
autre fichier ou à une adresse n'est suivie. Les échelles et rotations propres à chaque pièce
sont appliquées avant toute mesure (§10.8, règle 5). Les matières d'origine ne sont pas reprises :
l'artisan choisit les siennes (EF-23).
"""
from __future__ import annotations

import os

import numpy as np
import trimesh

from .model import Part, Rejected, Source

_MAX_PARTS = 5000
_UP_AXIS = {"glb": "y", "obj": "y", "stl": "z"}
_DECLARED_UNIT = {"glb": "m", "obj": None, "stl": None}


def read_mesh(path: str, file_format: str) -> Source:
    try:
        with open(path, "rb") as handle:
            loaded = trimesh.load(handle, file_type=file_format, force="scene", process=False)
    except Exception as error:  # trimesh lève des types variés selon le lecteur
        raise Rejected("unreadable", f"Ce fichier {file_format.upper()} est illisible.") from error

    stem = os.path.splitext(os.path.basename(path))[0]
    parts: list[Part] = []
    ignored: dict[str, int] = {}
    notes: list[str] = []
    textured = False
    for node in loaded.graph.nodes_geometry:
        transform, geometry_name = loaded.graph[node]
        geometry = loaded.geometry[geometry_name]
        if not isinstance(geometry, trimesh.Trimesh) or len(geometry.faces) == 0:
            ignored["not_a_mesh"] = ignored.get("not_a_mesh", 0) + 1
            continue
        vertices = trimesh.transformations.transform_points(np.asarray(geometry.vertices, dtype=np.float64), transform)
        faces = np.asarray(geometry.faces, dtype=np.int64)
        if not np.isfinite(vertices).all():
            ignored["invalid_geometry"] = ignored.get("invalid_geometry", 0) + 1
            continue
        # Une matrice qui retourne la pièce (déterminant négatif) inverse le sens des faces.
        if np.linalg.det(transform[:3, :3]) < 0:
            faces = faces[:, ::-1]
        material = getattr(geometry.visual, "material", None)
        if material is not None and getattr(material, "baseColorTexture", None) is not None:
            textured = True
        name = str(node if file_format == "glb" else geometry_name)
        if name in ("", "world", "geometry_0") or name.startswith(stem):
            name = "Pièce"
        parts.append(Part(name=name[:120], vertices=vertices, faces=faces))
    if not parts:
        raise Rejected("empty", "Ce fichier ne contient aucune géométrie.")
    if len(parts) > _MAX_PARTS:
        raise Rejected("unreadable", f"Ce fichier contient {len(parts)} pièces : c'est trop pour un meuble.")
    if len(parts) > 1:
        seen: dict[str, int] = {}
        totals: dict[str, int] = {}
        for part in parts:
            totals[part.name] = totals.get(part.name, 0) + 1
        for part in parts:
            if totals[part.name] > 1:
                seen[part.name] = seen.get(part.name, 0) + 1
                part.name = f"{part.name} {seen[part.name]}"
    if textured:
        ignored["texture"] = 1
    notes.append("materials_not_imported")
    return Source(parts=parts, declared_unit=_DECLARED_UNIT[file_format], up_axis=_UP_AXIS[file_format], exact=False, ignored=ignored, notes=notes)
