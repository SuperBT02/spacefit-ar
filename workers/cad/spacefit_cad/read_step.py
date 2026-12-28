"""Lecture d'un STEP avec OpenCASCADE : solides exacts, noms des pièces, unité, cotes exactes.

Règles (docs/ARCHITECTURE.md §10.8) : les cotes viennent de la géométrie exacte, jamais du
maillage ni du nom du fichier ; ce qui n'est pas un solide fermé est signalé, jamais inventé.
"""
from __future__ import annotations

import numpy as np
from OCP.Bnd import Bnd_Box
from OCP.BRep import BRep_Tool
from OCP.BRepBndLib import BRepBndLib
from OCP.BRepBuilderAPI import BRepBuilderAPI_MakeVertex
from OCP.BRepExtrema import BRepExtrema_DistShapeShape
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.BRepTools import BRepTools
from OCP.collections import Sequence_TCollection_AsciiString, Sequence_TDF_Label
from OCP.gp import gp_Pnt
from OCP.IFSelect import IFSelect_RetDone
from OCP.STEPCAFControl import STEPCAFControl_Reader
from OCP.TCollection import TCollection_ExtendedString
from OCP.TDataStd import TDataStd_Name
from OCP.TDF import TDF_Label
from OCP.TDocStd import TDocStd_Document
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE, TopAbs_REVERSED, TopAbs_SHELL, TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS, TopoDS_Shape
from OCP.XCAFDoc import XCAFDoc_DocumentTool

from .model import Part, Rejected, Source

# Nombre total de points de contrôle de la tessellation, répartis sur les pièces.
_SAMPLES_PER_FILE = 2400
_MAX_PARTS = 5000


def _count(shape: TopoDS_Shape, what, avoid=None) -> int:
    explorer = TopExp_Explorer(shape, what, avoid) if avoid is not None else TopExp_Explorer(shape, what)
    total = 0
    while explorer.More():
        total += 1
        explorer.Next()
    return total


def _tessellate(solid: TopoDS_Shape, deflection: float, angle: float, samples: int, seed: int):
    """Maille un solide. Rend (sommets, faces, écart maximal mesuré vers les faces exactes)."""
    BRepTools.Clean_s(solid)
    BRepMesh_IncrementalMesh(solid, deflection, False, angle, True)
    vertices: list[tuple[float, float, float]] = []
    triangles: list[tuple[int, int, int]] = []
    owners: list[int] = []
    faces = []
    offset = 0
    explorer = TopExp_Explorer(solid, TopAbs_FACE)
    while explorer.More():
        face = TopoDS.Face(explorer.Current())
        location = TopLoc_Location()
        triangulation = BRep_Tool.Triangulation_s(face, location)
        if triangulation is not None:
            transform = location.Transformation()
            count = triangulation.NbNodes()
            for index in range(1, count + 1):
                point = triangulation.Node(index).Transformed(transform)
                vertices.append((point.X(), point.Y(), point.Z()))
            reversed_face = face.Orientation() == TopAbs_REVERSED
            for index in range(1, triangulation.NbTriangles() + 1):
                a, b, c = triangulation.Triangle(index).Get()
                triangles.append((offset + a - 1, offset + c - 1, offset + b - 1) if reversed_face else (offset + a - 1, offset + b - 1, offset + c - 1))
                owners.append(len(faces))
            offset += count
            faces.append(face)
        explorer.Next()
    points = np.asarray(vertices, dtype=np.float64).reshape(-1, 3)
    indices = np.asarray(triangles, dtype=np.int64).reshape(-1, 3)
    if len(indices) == 0:
        return points, indices, 0.0

    # Écart de tessellation : centres des plus grands triangles, plus un tirage au hasard, vers
    # LEUR face exacte. C'est là qu'une courbe maillée grossièrement s'écarte le plus.
    corners = points[indices]
    areas = np.linalg.norm(np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]), axis=1)
    half = max(samples // 2, 1)
    rng = np.random.default_rng(seed)
    chosen = np.unique(np.concatenate([np.argsort(-areas)[:half], rng.choice(len(indices), min(half, len(indices)), replace=False)]))
    worst = 0.0
    for triangle in chosen:
        center = corners[triangle].mean(axis=0)
        distance = BRepExtrema_DistShapeShape(BRepBuilderAPI_MakeVertex(gp_Pnt(*center)).Vertex(), faces[owners[triangle]])
        if distance.IsDone():
            worst = max(worst, distance.Value())
    return points, indices, float(worst)


def _name(label: TDF_Label) -> str:
    attribute = TDataStd_Name()
    if not label.FindAttribute(TDataStd_Name.GetID_s(), attribute):
        return ""
    name = attribute.Get().ToExtString().strip()
    # Beaucoup de logiciels écrivent les accents en UTF-8 brut plutôt qu'en séquences STEP : le
    # lecteur les prend alors pour du Latin-1 (« CÃ´tÃ© »). On répare quand c'est sans ambiguïté.
    try:
        return name.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return name


def read_step(path: str, deflection: float, angle: float) -> Source:
    """Lit un STEP. `deflection` est la flèche de maillage, en millimètres (unité de lecture)."""
    document = TDocStd_Document(TCollection_ExtendedString("spacefit"))
    reader = STEPCAFControl_Reader()
    reader.SetNameMode(True)
    if reader.ReadFile(path) != IFSelect_RetDone:
        raise Rejected("unreadable", "Ce fichier STEP est illisible.")
    lengths, angles, solid_angles = Sequence_TCollection_AsciiString(), Sequence_TCollection_AsciiString(), Sequence_TCollection_AsciiString()
    reader.ChangeReader().FileUnits(lengths, angles, solid_angles)
    file_units = [lengths.Value(index).ToCString() for index in range(1, lengths.Length() + 1)]
    if not reader.Transfer(document):
        raise Rejected("unreadable", "Ce fichier STEP est illisible.")

    tool = XCAFDoc_DocumentTool.ShapeTool_s(document.Main())
    free = Sequence_TDF_Label()
    tool.GetFreeShapes(free)

    leaves: list[tuple[str, TopoDS_Shape]] = []

    def walk(label: TDF_Label, location: TopLoc_Location, inherited: str) -> None:
        referred = TDF_Label()
        if tool.IsReference_s(label) and tool.GetReferredShape_s(label, referred):
            walk(referred, location.Multiplied(tool.GetLocation_s(label)), _name(label) or inherited)
            return
        if tool.IsAssembly_s(label):
            components = Sequence_TDF_Label()
            tool.GetComponents_s(label, components, False)
            for index in range(1, components.Length() + 1):
                walk(components.Value(index), location, inherited)
            return
        leaves.append((_name(label) or inherited, tool.GetShape_s(label).Moved(location)))

    for index in range(1, free.Length() + 1):
        walk(free.Value(index), TopLoc_Location(), "")

    solids: list[tuple[str, TopoDS_Shape]] = []
    ignored = {"open_surface": 0, "free_edge": 0}
    for name, shape in leaves:
        explorer = TopExp_Explorer(shape, TopAbs_SOLID)
        while explorer.More():
            solids.append((name, explorer.Current()))
            explorer.Next()
        ignored["open_surface"] += _count(shape, TopAbs_SHELL, TopAbs_SOLID)
        ignored["free_edge"] += _count(shape, TopAbs_EDGE, TopAbs_FACE)
    if not solids:
        if ignored["open_surface"] > 0:
            raise Rejected("unreadable", "Ce STEP ne contient que des surfaces, aucun solide fermé. Exportez-le en solides.")
        raise Rejected("empty", "Ce fichier ne contient aucune géométrie.")
    if len(solids) > _MAX_PARTS:
        raise Rejected("unreadable", f"Ce fichier contient {len(solids)} pièces : c'est trop pour un meuble.")

    box = Bnd_Box()
    for _, solid in solids:
        BRepBndLib.AddOptimal_s(solid, box, False, False)
    low, high = box.CornerMin(), box.CornerMax()
    exact_bounds = (np.array([low.X(), low.Y(), low.Z()]), np.array([high.X(), high.Y(), high.Z()]))

    samples = int(min(120, max(8, _SAMPLES_PER_FILE // len(solids))))
    totals: dict[str, int] = {}
    for name, _ in solids:
        totals[name] = totals.get(name, 0) + 1
    seen: dict[str, int] = {}
    parts: list[Part] = []
    deviation = 0.0
    for index, (name, solid) in enumerate(solids):
        label = name or "Pièce"
        seen[label] = seen.get(label, 0) + 1
        if totals.get(name, 0) > 1 or not name:
            label = f"{label} {seen[label]}"
        vertices, faces, worst = _tessellate(solid, deflection, angle, samples, index)
        deviation = max(deviation, worst)
        if len(faces) == 0:
            ignored["empty_shape"] = ignored.get("empty_shape", 0) + 1
            continue

        def remesh(new_deflection: float, new_angle: float, solid=solid, index=index):
            return _tessellate(solid, new_deflection, new_angle, samples, index)

        parts.append(Part(name=label[:120], vertices=vertices, faces=faces, remesh=remesh))
    if not parts:
        raise Rejected("empty", "Ce fichier ne contient aucune géométrie.")

    return Source(
        parts=parts,
        # OpenCASCADE convertit les longueurs dans son unité de travail, le millimètre, d'après
        # l'unité écrite dans le fichier. Sans unité écrite, rien ne garantit ce millimètre.
        declared_unit="mm" if file_units else None,
        up_axis="z",
        exact=True,
        exact_bounds=exact_bounds,
        ignored={code: count for code, count in ignored.items() if count > 0},
        extra={"file_units": file_units, "tessellation_deviation": deviation},
    )
