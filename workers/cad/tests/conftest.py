"""Fichiers d'essai FABRIQUÉS par les tests : aucun fichier tiers n'entre dans le dépôt."""
from __future__ import annotations

import os
import sys

import numpy as np
import pytest
import trimesh

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _write_step(path: str, shapes: list[tuple[str, object, object]]) -> None:
    from OCP.STEPCAFControl import STEPCAFControl_Writer
    from OCP.STEPControl import STEPControl_AsIs
    from OCP.TCollection import TCollection_ExtendedString
    from OCP.TDataStd import TDataStd_Name
    from OCP.TDocStd import TDocStd_Document
    from OCP.XCAFDoc import XCAFDoc_DocumentTool

    document = TDocStd_Document(TCollection_ExtendedString("essai"))
    tool = XCAFDoc_DocumentTool.ShapeTool_s(document.Main())
    assembly = tool.NewShape()
    TDataStd_Name.Set_s(assembly, TCollection_ExtendedString("Buffet"))
    labels: dict[str, object] = {}
    for name, shape, location in shapes:
        if name not in labels:
            labels[name] = tool.AddShape(shape, False)
            TDataStd_Name.Set_s(labels[name], TCollection_ExtendedString(name))
        tool.AddComponent(assembly, labels[name], location)
    tool.UpdateAssemblies()
    writer = STEPCAFControl_Writer()
    writer.SetNameMode(True)
    writer.Transfer(document, STEPControl_AsIs)
    writer.Write(path)


@pytest.fixture(scope="session")
def buffet_step(tmp_path_factory) -> str:
    """Buffet de 1600 × 450 × 800 mm, Z vers le haut : caisse en panneaux de 18 mm, 4 portes, 4 pieds ronds."""
    from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox, BRepPrimAPI_MakeCylinder
    from OCP.gp import gp_Ax2, gp_Dir, gp_Pnt, gp_Trsf, gp_Vec
    from OCP.TopLoc import TopLoc_Location

    def at(x: float, y: float, z: float) -> TopLoc_Location:
        transform = gp_Trsf()
        transform.SetTranslation(gp_Vec(x, y, z))
        return TopLoc_Location(transform)

    def box(dx: float, dy: float, dz: float):
        return BRepPrimAPI_MakeBox(gp_Pnt(0, 0, 0), dx, dy, dz).Shape()

    top, bottom, side, door = box(1600, 432, 18), box(1600, 432, 18), box(18, 432, 644), box(398, 18, 676)
    leg = BRepPrimAPI_MakeCylinder(gp_Ax2(gp_Pnt(0, 0, 0), gp_Dir(0, 0, 1)), 20, 120).Shape()
    shapes = [
        ("Dessus", top, at(0, 18, 782)),
        ("Dessous", bottom, at(0, 18, 120)),
        ("Côté", side, at(0, 18, 138)),
        ("Côté", side, at(1582, 18, 138)),
        *[("Porte", door, at(2 + 399.5 * index, 0, 122)) for index in range(4)],
        *[("Pied", leg, at(x, y, 0)) for x in (60, 1540) for y in (60, 390)],
    ]
    path = str(tmp_path_factory.mktemp("step") / "buffet.step")
    _write_step(path, shapes)
    return path


@pytest.fixture(scope="session")
def table_meshes(tmp_path_factory) -> dict[str, str]:
    """Table de 1,2 × 0,8 × 0,75 : plateau et quatre pieds, écrite en GLB (m, Y haut), OBJ (cm, Y haut) et STL (mm, Z haut)."""
    folder = tmp_path_factory.mktemp("mesh")
    top = trimesh.creation.box(extents=(1.2, 0.04, 0.8))
    top.apply_translation((0, 0.73, 0))
    legs = []
    for x in (-0.55, 0.55):
        for z in (-0.35, 0.35):
            leg = trimesh.creation.cylinder(radius=0.025, height=0.71, sections=48)
            leg.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, (1, 0, 0)))
            leg.apply_translation((x, 0.355, z))
            legs.append(leg)
    scene = trimesh.Scene()
    scene.add_geometry(top, node_name="Plateau", geom_name="Plateau")
    for index, leg in enumerate(legs):
        scene.add_geometry(leg, node_name=f"Pied{index}", geom_name=f"Pied{index}")
    paths = {kind: str(folder / f"table.{kind}") for kind in ("glb", "obj", "stl")}
    scene.export(paths["glb"])
    merged = trimesh.util.concatenate([top, *legs])
    centimetres = merged.copy()
    centimetres.apply_scale(100)
    centimetres.export(paths["obj"])
    millimetres = merged.copy()
    millimetres.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, (1, 0, 0)))  # Y haut -> Z haut
    millimetres.apply_scale(1000)
    millimetres.export(paths["stl"])
    return paths
