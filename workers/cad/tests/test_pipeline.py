"""Analyse, conversion et remesure, sur des fichiers fabriqués dont les cotes sont connues."""
from __future__ import annotations

import io

import numpy as np
import pytest
import trimesh

from spacefit_cad import formats, outputs, pipeline, place
from spacefit_cad.model import Rejected

TOLERANCE = 0.0005


def _bounds(glb: bytes) -> tuple[np.ndarray, np.ndarray]:
    mesh = trimesh.load(io.BytesIO(glb), file_type="glb", force="mesh", process=False)
    return mesh.bounds[0], mesh.bounds[1]


def test_step_analysis_reads_exact_dimensions_and_parts(buffet_step):
    result = pipeline.analyse(buffet_step, "step")
    analysis = result["analysis"]
    assert analysis["declaredUnit"] == "mm"
    assert analysis["exact"] is True
    assert analysis["parts"] == 12
    # Cotes de la géométrie exacte, redressées : L = X, P = Y du fichier, H = Z du fichier.
    assert analysis["rawSize"] == pytest.approx({"width": 1600, "depth": 450, "height": 800}, abs=1e-6)
    assert len(result["sha256"]) == 64
    low, high = _bounds(result["preview"])
    assert max(high - low) == pytest.approx(1.0, abs=1e-3)
    assert low[1] == pytest.approx(0, abs=1e-6)


def test_step_conversion_is_metres_y_up_on_the_floor_and_under_tolerance(buffet_step):
    result = pipeline.convert(buffet_step, "step", 0.001, "front", TOLERANCE)
    assert result["ok"] is True
    assert result["editability"] == "solid"
    assert result["dimensions"] == pytest.approx({"width": 1.6, "depth": 0.45, "height": 0.8}, abs=1e-6)
    report = result["report"]
    assert report["maxDeviationM"] <= TOLERANCE
    assert report["partCount"] == 12
    assert [part["name"] for part in report["parts"]][:4] == ["Dessus", "Dessous", "Côté 1", "Côté 2"]
    assert {output["kind"] for output in result["outputs"]} == {"web", "mobile", "usdz"}
    for kind in ("web", "mobile"):
        low, high = _bounds(result["files"][kind])
        assert low[1] == pytest.approx(0, abs=1e-6), "min.y doit valoir 0"
        assert (low[0] + high[0]) / 2 == pytest.approx(0, abs=1e-6)
        assert (low[2] + high[2]) / 2 == pytest.approx(0, abs=1e-6)
    names = sorted(name for name, _, _ in outputs.read_glb(result["files"]["web"]))
    assert names == sorted(f"part-{index}" for index in range(12))
    # Le téléphone reçoit un maillage plus léger, remaillé sur la géométrie exacte.
    triangles = {output["kind"]: output["triangles"] for output in result["outputs"]}
    assert triangles["mobile"] <= triangles["web"]


def test_front_turns_the_model_and_swaps_width_and_depth(buffet_step):
    result = pipeline.convert(buffet_step, "step", 0.001, "right", TOLERANCE)
    assert result["dimensions"] == pytest.approx({"width": 0.45, "depth": 1.6, "height": 0.8}, abs=1e-6)
    # Les portes sont sur le côté -Y du fichier, donc vers +Z après redressement.
    front = pipeline.convert(buffet_step, "step", 0.001, "front", TOLERANCE)
    doors = [points for name, points, _ in outputs.read_glb(front["files"]["web"]) if name in ("part-4", "part-5", "part-6", "part-7")]
    assert min(points[:, 2].max() for points in doors) == pytest.approx(0.225, abs=1e-6)
    back = pipeline.convert(buffet_step, "step", 0.001, "back", TOLERANCE)
    doors = [points for name, points, _ in outputs.read_glb(back["files"]["web"]) if name in ("part-4", "part-5", "part-6", "part-7")]
    assert max(points[:, 2].min() for points in doors) == pytest.approx(-0.225, abs=1e-6)


def test_quarter_turns_match_the_application_convention():
    side = np.array([[1.0, 0.0, 0.0]])
    assert place.turn(side, "right")[0] == pytest.approx([0, 0, 1])  # le côté +X devient la face avant
    assert place.turn(-side, "left")[0] == pytest.approx([0, 0, 1])
    assert place.turn(np.array([[0.0, 0.0, -1.0]]), "back")[0] == pytest.approx([0, 0, 1])


@pytest.mark.parametrize(("kind", "unit_scale", "declared"), [("glb", 1.0, "m"), ("obj", 0.01, None), ("stl", 0.001, None)])
def test_meshes_keep_their_dimensions_whatever_the_unit_and_up_axis(table_meshes, kind, unit_scale, declared):
    analysis = pipeline.analyse(table_meshes[kind], kind)["analysis"]
    assert analysis["declaredUnit"] == declared
    assert analysis["exact"] is False
    assert {key: value * unit_scale for key, value in analysis["rawSize"].items()} == pytest.approx({"width": 1.2, "depth": 0.8, "height": 0.75}, abs=1e-4)
    result = pipeline.convert(table_meshes[kind], kind, unit_scale, "front", TOLERANCE)
    assert result["ok"] is True
    assert result["editability"] == "mesh"
    assert result["dimensions"] == pytest.approx({"width": 1.2, "depth": 0.8, "height": 0.75}, abs=1e-4)
    assert result["report"]["maxDeviationM"] <= TOLERANCE
    assert "materials_not_imported" in result["report"]["notes"]


def test_glb_parts_stay_separate(table_meshes):
    result = pipeline.convert(table_meshes["glb"], "glb", 1.0, "front", TOLERANCE)
    assert result["report"]["partCount"] == 5
    assert sorted(part["name"] for part in result["report"]["parts"]) == ["Pied0", "Pied1", "Pied2", "Pied3", "Plateau"]


def test_a_heavy_mesh_is_lightened_only_within_the_tolerance(tmp_path, monkeypatch):
    sphere = trimesh.creation.icosphere(subdivisions=6, radius=0.4)  # 81 920 triangles
    path = str(tmp_path / "boule.stl")
    sphere.export(path)
    monkeypatch.setattr(pipeline, "MOBILE_TRIANGLES", 20_000)
    result = pipeline.convert(path, "stl", 1.0, "front", TOLERANCE)
    assert result["ok"] is True
    triangles = {output["kind"]: output["triangles"] for output in result["outputs"]}
    assert triangles["web"] == 81_920
    if "simplified_mesh" in result["report"]["notes"]:
        assert triangles["mobile"] < triangles["web"]
        assert result["report"]["maxDeviationM"] <= TOLERANCE
    else:
        # Aucun allègement ne tenait sous 0,5 mm : l'original est gardé et signalé.
        assert triangles["mobile"] == triangles["web"]
        assert "heavy_for_phone" in result["report"]["notes"]


def test_a_lightening_beyond_the_tolerance_is_never_kept(tmp_path, monkeypatch):
    sphere = trimesh.creation.icosphere(subdivisions=5, radius=0.4)  # 20 480 triangles
    path = str(tmp_path / "boule.stl")
    sphere.export(path)
    monkeypatch.setattr(pipeline, "MOBILE_TRIANGLES", 300)  # impossible sans déformer la boule
    result = pipeline.convert(path, "stl", 1.0, "front", TOLERANCE)
    assert result["ok"] is True
    assert result["report"]["maxDeviationM"] <= TOLERANCE
    assert "heavy_for_phone" in result["report"]["notes"]


def test_refuses_empty_unreadable_and_mislabelled_files(tmp_path, table_meshes):
    empty = tmp_path / "vide.step"
    empty.write_bytes(b"")
    with pytest.raises(Rejected) as error:
        pipeline.analyse(str(empty), "step")
    assert error.value.reason == "empty"

    noise = tmp_path / "bruit.glb"
    noise.write_bytes(b"\x00\x01\x02 pas un modele" * 40)
    with pytest.raises(Rejected) as error:
        pipeline.analyse(str(noise), "glb")
    assert error.value.reason == "unreadable"

    with pytest.raises(Rejected) as error:
        pipeline.analyse(table_meshes["glb"], "step")
    assert error.value.reason == "wrong_type"

    no_geometry = tmp_path / "sans-face.obj"
    no_geometry.write_text("o rien\nv 0 0 0\nv 1 0 0\n")
    with pytest.raises(Rejected) as error:
        pipeline.analyse(str(no_geometry), "obj")
    assert error.value.reason == "empty"


def test_sniffs_the_real_format(buffet_step, table_meshes):
    assert formats.sniff(buffet_step) == "step"
    assert {kind: formats.sniff(path) for kind, path in table_meshes.items()} == {"glb": "glb", "obj": "obj", "stl": "stl"}


def test_usdz_is_valid_metres_and_measured(buffet_step):
    result = pipeline.convert(buffet_step, "step", 0.001, "front", TOLERANCE)
    usdz = next(output for output in result["outputs"] if output["kind"] == "usdz")
    assert usdz["maxDeviationM"] <= TOLERANCE
    assert "usdz_not_compliant" not in result["report"]["notes"]
    assert result["files"]["usdz"][:2] == b"PK"
