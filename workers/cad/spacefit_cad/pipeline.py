"""Analyse et conversion d'un fichier d'atelier.

`analyse` lit l'unité, les cotes et les pièces, et propose une face avant : rien n'est converti
avant que l'artisan ait confirmé l'échelle (EF-21). `convert` produit le modèle web, le modèle
téléphone et la version iPhone, puis REMESURE chaque sortie face à l'original : au-delà de la
tolérance, tout est refusé (EF-22).
"""
from __future__ import annotations

import hashlib
import time

import numpy as np
import trimesh

from . import formats, measure, outputs, place
from .front import propose_front
from .model import Part, Rejected, Source
from .simplify import lighten

# Limites de fluidité du cahier des charges : 500 000 triangles sur ordinateur, 150 000 en AR.
WEB_TRIANGLES = 500_000
MOBILE_TRIANGLES = 150_000
# Finesse de maillage d'une source exacte, en mètres : (flèche, angle en radians).
WEB_FINENESS = (0.0001, 0.35)
MOBILE_FINENESS = (0.0003, 0.6)
MAX_PARTS_IN_REPORT = 2000

Mesh = tuple[np.ndarray, np.ndarray]


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read(path: str, file_format: str, deflection_mm: float = 0.3, angle: float = 0.6) -> Source:
    formats.check(path, file_format)
    if file_format == "step":
        from .read_step import read_step

        return read_step(path, deflection_mm, angle)
    if file_format in ("glb", "obj", "stl"):
        from .read_mesh import read_mesh

        return read_mesh(path, file_format)
    if file_format == "fbx":
        raise Rejected("failed", "La lecture du FBX demande Blender, absent de cet environnement.")
    raise Rejected("wrong_type", "Format non pris en charge.")


def _raw_bounds(source: Source) -> tuple[np.ndarray, np.ndarray]:
    """Boîte englobante dans le repère Y-haut, en unités du fichier. Exacte quand elle existe."""
    if source.exact_bounds is not None:
        return place.oriented_bounds(source.exact_bounds, source.up_axis, 1.0, "front")
    points = np.vstack([place.to_y_up(part.vertices, source.up_axis) for part in source.parts])
    return points.min(axis=0), points.max(axis=0)


def analyse(path: str, file_format: str) -> dict:
    """Rend `{ sha256, analysis, preview }` ; `preview` est un GLB réduit (plus grande cote = 1)."""
    source = read(path, file_format, deflection_mm=1.0, angle=0.8)
    low, high = _raw_bounds(source)
    size = place.size_of(low, high)
    if min(size.values()) <= 0 or not np.isfinite(list(size.values())).all():
        raise Rejected("empty", "Ce fichier n'a pas de volume mesurable.")

    scale = 1.0 / max(size.values())
    groups = [place.orient(part.vertices, source.up_axis, scale, "front") for part in source.parts]
    settled, _ = place.settle(groups, (low * scale, high * scale))
    meshes = [(points, part.faces) for points, part in zip(settled, source.parts)]
    proposed, confident = propose_front(measure.merged(meshes))
    preview = outputs.write_glb(meshes)
    return {
        "sha256": sha256_file(path),
        "analysis": {
            "declaredUnit": source.declared_unit,
            "rawSize": size,
            "exact": source.exact,
            "parts": len(source.parts),
            "triangles": source.triangles,
            "proposedFront": proposed,
            "frontConfident": confident,
        },
        "preview": preview,
    }


def _exact_lod(source: Source, unit_scale: float, fineness: tuple[float, float], budget: int) -> tuple[list[Mesh], float, list[str]]:
    """Niveau de détail d'une source exacte : on REMAILLE la géométrie, on n'allège pas un maillage.

    Rend (maillages en unités du fichier, écart de tessellation en mètres, remarques).
    """
    deflection_m, angle = fineness
    notes: list[str] = []
    while True:
        meshes: list[Mesh] = []
        deviation = 0.0
        for part in source.parts:
            if part.remesh is None:
                meshes.append((part.vertices, part.faces))
                continue
            vertices, faces, worst = part.remesh(deflection_m / unit_scale, angle)
            deviation = max(deviation, worst)
            meshes.append((vertices, faces))
        triangles = sum(len(faces) for _, faces in meshes)
        if triangles <= budget or deflection_m >= 0.00045:
            if triangles > budget:
                notes.append("heavy_model")
            return meshes, deviation * unit_scale, notes
        deflection_m, angle = deflection_m * 1.5, min(angle * 1.25, 0.9)


def convert(path: str, file_format: str, unit_scale: float, front: str, tolerance: float) -> dict:
    """Convertit et remesure. Rend `{ ok, ... }` au format du rapport de conversion de l'API,
    avec en plus `files` : les octets de chaque sortie, quand `ok` est vrai."""
    started = time.monotonic()
    source = read(path, file_format, deflection_mm=1.0, angle=0.8)
    notes = list(source.notes)

    # Référence : la boîte exacte quand elle existe, sinon le maillage d'origine en pleine finesse.
    if source.exact:
        web_raw, web_lod, web_notes = _exact_lod(source, unit_scale, WEB_FINENESS, WEB_TRIANGLES)
        mobile_raw, mobile_lod, mobile_notes = _exact_lod(source, unit_scale, MOBILE_FINENESS, MOBILE_TRIANGLES)
        notes += [note for note in web_notes + mobile_notes if note not in notes]
        assert source.exact_bounds is not None
        reference = place.oriented_bounds(source.exact_bounds, source.up_axis, unit_scale, front)
    else:
        web_raw = [(part.vertices, part.faces) for part in source.parts]
        web_lod, mobile_lod = 0.0, 0.0
        mobile_raw = web_raw
        oriented = [place.orient(vertices, source.up_axis, unit_scale, front) for vertices, _ in web_raw]
        stacked = np.vstack(oriented)
        reference = (stacked.min(axis=0), stacked.max(axis=0))

    def settle(raw: list[Mesh]) -> list[Mesh]:
        groups = [place.orient(vertices, source.up_axis, unit_scale, front) for vertices, _ in raw]
        settled, _ = place.settle(groups, reference)
        return [(points, faces) for points, (_, faces) in zip(settled, raw)]

    web = settle(web_raw)
    mobile = settle(mobile_raw) if source.exact else web
    if not source.exact:
        web, web_lod, web_lightened = lighten(web, WEB_TRIANGLES, tolerance)
        mobile, mobile_lod, mobile_lightened = lighten(web, MOBILE_TRIANGLES, tolerance)
        mobile_lod = max(mobile_lod, web_lod) if mobile_lightened else web_lod
        if web_lightened or mobile_lightened:
            notes.append("simplified_mesh")
        if sum(len(faces) for _, faces in mobile) > MOBILE_TRIANGLES:
            notes.append("heavy_for_phone")

    expected_low = np.array([-(reference[1][0] - reference[0][0]) / 2, 0.0, -(reference[1][2] - reference[0][2]) / 2])
    expected_high = np.array([(reference[1][0] - reference[0][0]) / 2, reference[1][1] - reference[0][1], (reference[1][2] - reference[0][2]) / 2])
    source_size = place.size_of(expected_low, expected_high)

    files: dict[str, bytes] = {}
    results = []
    model_size = source_size
    for kind, meshes, lod_deviation in (("web", web, web_lod), ("mobile", mobile, mobile_lod)):
        data = outputs.write_glb(meshes)
        # Remesure du fichier ÉCRIT, pas de ce qu'on croit y avoir mis.
        back = outputs.read_glb(data)
        stacked = np.vstack([points for _, points, _ in back])
        low, high = stacked.min(axis=0), stacked.max(axis=0)
        written = {name: points for name, points, _ in back}
        roundtrip = 0.0
        for index, (original, _) in enumerate(meshes):
            points = written.get(outputs.part_id(index))
            # Une pièce absente ou modifiée à l'écriture rend la sortie inutilisable.
            roundtrip = float("inf") if points is None or points.shape != original.shape else max(roundtrip, float(np.abs(points - original).max()))
        position = float(max(abs(low[1]), abs(low[0] + high[0]) / 2, abs(low[2] + high[2]) / 2))
        deviation = max(lod_deviation, roundtrip, measure.bounds_error(low, high, expected_low, expected_high), position if source.exact else 0.0)
        if kind == "web":
            model_size = place.size_of(low, high)
        files[kind] = data
        results.append({"kind": kind, "sizeBytes": len(data), "triangles": int(sum(len(faces) for _, faces in meshes)), "maxDeviationM": deviation, "sha256": sha256_bytes(data)})

    try:
        usdz, check = outputs.write_usdz(mobile)
        if check["problems"] or check["up_axis"] != "Y" or abs(check["meters_per_unit"] - 1.0) > 1e-9:
            notes.append("usdz_not_compliant")
        else:
            deviation = max(mobile_lod, measure.bounds_error(check["low"], check["high"], expected_low, expected_high))
            files["usdz"] = usdz
            results.append({"kind": "usdz", "sizeBytes": len(usdz), "triangles": int(sum(len(faces) for _, faces in mobile)), "maxDeviationM": deviation, "sha256": sha256_bytes(usdz)})
    except Exception:  # la version iPhone est un plus : son échec ne fait pas échouer le modèle
        notes.append("usdz_failed")

    parts = [{"id": outputs.part_id(index), "name": part.name, "triangles": int(len(web[index][1]))} for index, part in enumerate(source.parts)]
    if len(parts) > MAX_PARTS_IN_REPORT:
        parts = parts[:MAX_PARTS_IN_REPORT]
        notes.append("too_many_parts")
    worst = max(result["maxDeviationM"] for result in results)
    report = {
        "toleranceM": tolerance,
        "maxDeviationM": worst,
        "sourceDimensions": source_size,
        "modelDimensions": model_size,
        "parts": parts,
        "partCount": len(source.parts),
        "ignored": [{"code": code, "count": count} for code, count in sorted(source.ignored.items())],
        "notes": notes,
        "durationSeconds": round(time.monotonic() - started, 2),
    }
    if worst > tolerance or not np.isfinite(worst):
        return {"ok": False, "reason": "out_of_tolerance", "message": "", "report": report}
    return {"ok": True, "editability": "solid" if source.exact else "mesh", "dimensions": model_size, "report": report, "outputs": results, "files": files}
