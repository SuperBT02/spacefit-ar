"""Écriture des sorties : GLB (un nœud par pièce) et USDZ pour AR Quick Look."""
from __future__ import annotations

import io
import os
import tempfile

import numpy as np
import trimesh

# Gris neutre des pièces sans matière choisie : le même que dans l'application.
_NEUTRAL = [0.64, 0.66, 0.70, 1.0]


def vertex_normals(vertices: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """Normales pondérées par l'aire. Les sommets n'étant pas fusionnés entre faces, les arêtes restent vives."""
    corners = vertices[faces]
    weighted = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    normals = np.zeros_like(vertices)
    for corner in range(3):
        np.add.at(normals, faces[:, corner], weighted)
    lengths = np.linalg.norm(normals, axis=1)
    lengths[lengths == 0] = 1.0
    return normals / lengths[:, None]


def part_id(index: int) -> str:
    return f"part-{index}"


def write_glb(meshes: list[tuple[np.ndarray, np.ndarray]]) -> bytes:
    """GLB en mètres. Le nœud `part-<i>` porte la pièce i : l'application y accroche les matières."""
    scene = trimesh.Scene()
    material = trimesh.visual.material.PBRMaterial(name="neutre", baseColorFactor=_NEUTRAL, metallicFactor=0.0, roughnessFactor=0.7)
    for index, (vertices, faces) in enumerate(meshes):
        mesh = trimesh.Trimesh(vertices=vertices, faces=faces, vertex_normals=vertex_normals(vertices, faces), process=False)
        mesh.visual = trimesh.visual.TextureVisuals(material=material)
        scene.add_geometry(mesh, node_name=part_id(index), geom_name=part_id(index))
    return scene.export(file_type="glb")


def read_glb(data: bytes) -> list[tuple[str, np.ndarray, np.ndarray]]:
    """Relit un GLB écrit par `write_glb` : (nœud, sommets, faces) par pièce, transformations appliquées."""
    scene = trimesh.load(io.BytesIO(data), file_type="glb", force="scene", process=False)
    parts = []
    for node in scene.graph.nodes_geometry:
        transform, name = scene.graph[node]
        geometry = scene.geometry[name]
        parts.append((str(node), trimesh.transformations.transform_points(np.asarray(geometry.vertices, dtype=np.float64), transform), np.asarray(geometry.faces)))
    return parts


def _validate(stage) -> list[str]:
    """Règles de validation d'OpenUSD : rend les erreurs (les avertissements ne bloquent pas)."""
    from pxr import UsdValidation

    registry = UsdValidation.ValidationRegistry()
    names = [metadata.name for metadata in registry.GetAllValidatorMetadata() if not metadata.isSuite]
    context = UsdValidation.ValidationContext(registry.GetOrLoadValidatorsByName(names))
    return [f"{error.GetName()}: {error.GetMessage()}"[:200] for error in context.Validate(stage) if error.GetType() == UsdValidation.ValidationErrorType.Error]


def write_usdz(meshes: list[tuple[np.ndarray, np.ndarray]]) -> tuple[bytes, dict]:
    """USDZ en mètres, Y vers le haut, pour AR Quick Look. Rend le fichier et le contrôle fait dessus.

    Le fichier est relu avant d'être rendu : boîte englobante mesurée et règles ARKit vérifiées.
    """
    from pxr import Gf, Sdf, Usd, UsdGeom, UsdShade, UsdUtils

    with tempfile.TemporaryDirectory() as folder:
        layer_path = os.path.join(folder, "model.usdc")
        stage = Usd.Stage.CreateNew(layer_path)
        UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.y)
        UsdGeom.SetStageMetersPerUnit(stage, 1.0)
        root = UsdGeom.Xform.Define(stage, "/Model")
        stage.SetDefaultPrim(root.GetPrim())
        material = UsdShade.Material.Define(stage, "/Model/Materials/Neutre")
        shader = UsdShade.Shader.Define(stage, "/Model/Materials/Neutre/Surface")
        shader.CreateIdAttr("UsdPreviewSurface")
        shader.CreateInput("diffuseColor", Sdf.ValueTypeNames.Color3f).Set(Gf.Vec3f(*_NEUTRAL[:3]))
        shader.CreateInput("roughness", Sdf.ValueTypeNames.Float).Set(0.7)
        shader.CreateInput("metallic", Sdf.ValueTypeNames.Float).Set(0.0)
        material.CreateSurfaceOutput().ConnectToSource(shader.ConnectableAPI(), "surface")
        for index, (vertices, faces) in enumerate(meshes):
            mesh = UsdGeom.Mesh.Define(stage, f"/Model/part_{index}")
            mesh.CreatePointsAttr([Gf.Vec3f(*map(float, point)) for point in vertices])
            mesh.CreateFaceVertexCountsAttr([3] * len(faces))
            mesh.CreateFaceVertexIndicesAttr([int(value) for value in faces.reshape(-1)])
            mesh.CreateSubdivisionSchemeAttr(UsdGeom.Tokens.none)
            normals = vertex_normals(vertices, faces)
            mesh.CreateNormalsAttr([Gf.Vec3f(*map(float, normal)) for normal in normals])
            mesh.SetNormalsInterpolation(UsdGeom.Tokens.vertex)
            low, high = vertices.min(axis=0), vertices.max(axis=0)
            mesh.CreateExtentAttr([Gf.Vec3f(*map(float, low)), Gf.Vec3f(*map(float, high))])
            UsdShade.MaterialBindingAPI.Apply(mesh.GetPrim()).Bind(material)
        stage.GetRootLayer().Save()
        package_path = os.path.join(folder, "model.usdz")
        if not UsdUtils.CreateNewARKitUsdzPackage(layer_path, package_path):
            raise RuntimeError("écriture USDZ impossible")

        reopened = Usd.Stage.Open(package_path)
        problems = _validate(reopened)
        cache = UsdGeom.BBoxCache(Usd.TimeCode.Default(), [UsdGeom.Tokens.default_])
        box = cache.ComputeWorldBound(reopened.GetDefaultPrim()).ComputeAlignedRange()
        low, high = np.array(box.GetMin()), np.array(box.GetMax())
        up_axis = str(UsdGeom.GetStageUpAxis(reopened))
        meters = float(UsdGeom.GetStageMetersPerUnit(reopened))
        del reopened, stage
        with open(package_path, "rb") as handle:
            data = handle.read()
    return data, {"low": low, "high": high, "problems": [str(problem) for problem in problems], "up_axis": up_axis, "meters_per_unit": meters}
