"""Rendu Cycles d'un modèle GLB. Seul module qui importe Blender (`bpy`).

Le meuble n'est ni redimensionné, ni déplacé, ni retouché : le modèle est importé tel quel,
remesuré, puis photographié. La recette ne règle que l'ambiance, l'angle et le format.
"""
from __future__ import annotations

import math
import time

from .camera import frame
from .recipe import AMBIANCES, Job

SAMPLES = 160
# Cartes essayées dans l'ordre ; sans carte, le rendu se fait sur le processeur.
_DEVICE_KINDS = ("OPTIX", "CUDA")


def _use_gpu(bpy) -> str:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in _DEVICE_KINDS:
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            found = [device for device in prefs.devices if device.type == kind]
        except Exception:  # noqa: BLE001 - une carte absente ne doit pas arrêter le rendu
            continue
        if found:
            for device in prefs.devices:
                device.use = device.type == kind
            bpy.context.scene.cycles.device = "GPU"
            return f"{kind}: {found[0].name}"
    bpy.context.scene.cycles.device = "CPU"
    return "CPU"


def _lay_backdrop(bpy, image_path: str, color: tuple[float, float, float]) -> None:
    """Pose le meuble et son ombre sur un fond uni, légèrement plus clair vers le haut."""
    import numpy as np  # noqa: PLC0415 - fourni avec Blender

    image = bpy.data.images.load(image_path)
    width, height = image.size
    pixels = np.array(image.pixels[:], dtype=np.float32).reshape(height, width, 4)
    # Ligne 0 = bas de l'image. Le fond s'éclaircit de 12 % du bas vers le haut.
    lift = np.linspace(0.94, 1.06, height, dtype=np.float32).reshape(height, 1, 1)
    backdrop = np.clip(np.array(color, dtype=np.float32).reshape(1, 1, 3) * lift, 0.0, 1.0)
    alpha = pixels[..., 3:4]
    # Le PNG relu est en alpha droit : la couleur se pondère par son alpha avant de poser le fond.
    pixels[..., :3] = pixels[..., :3] * alpha + backdrop * (1.0 - alpha)
    pixels[..., 3] = 1.0
    image.pixels = pixels.ravel().tolist()
    image.filepath_raw = image_path
    image.file_format = "PNG"
    image.save()


def render(job: Job, glb_path: str, image_path: str) -> dict:
    """Rend l'image. Rend `{ measured, minZ, device, computeSeconds }` ; `measured` en mètres."""
    import bpy  # noqa: PLC0415 - Blender n'est présent que dans l'image du worker
    from mathutils import Vector  # noqa: PLC0415

    started = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=glb_path)
    bpy.context.view_layer.update()

    meshes = [obj for obj in scene.objects if obj.type == "MESH"]
    if not meshes:
        raise ValueError("empty model")
    corners = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
    lo = tuple(min(corner[i] for corner in corners) for i in range(3))
    hi = tuple(max(corner[i] for corner in corners) for i in range(3))
    # Blender : X largeur, Y profondeur, Z hauteur.
    measured = (hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])

    ambiance = AMBIANCES[job.ambiance]
    shot = frame(lo, hi, job.angle, job.width, job.height)
    cam_data = bpy.data.cameras.new("camera")
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle_y = math.radians(shot.fov_deg)
    cam_data.clip_start, cam_data.clip_end = shot.clip_start, shot.clip_end
    camera = bpy.data.objects.new("camera", cam_data)
    scene.collection.objects.link(camera)
    camera.location = shot.position
    camera.rotation_euler = (Vector(shot.target) - Vector(shot.position)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = camera

    scene.render.engine = "CYCLES"
    scene.render.resolution_x, scene.render.resolution_y = job.width, job.height
    scene.render.resolution_percentage = 100
    # Fond transparent : le décor est posé ensuite, uni, sous le meuble et son ombre.
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    device = _use_gpu(bpy)

    world = bpy.data.worlds.new("ambiance")
    world.use_nodes = True
    background = world.node_tree.nodes["Background"]
    background.inputs[0].default_value = (*ambiance.backdrop, 1.0)
    background.inputs[1].default_value = ambiance.world_strength
    scene.world = world

    sun_data = bpy.data.lights.new("sun", "SUN")
    sun_data.energy = ambiance.sun_energy
    sun_data.color = ambiance.sun_color
    sun_data.angle = math.radians(ambiance.sun_softness)
    sun = bpy.data.objects.new("sun", sun_data)
    sun.rotation_euler = (math.radians(90 - ambiance.sun_elevation), 0, math.radians(ambiance.sun_azimuth))
    scene.collection.objects.link(sun)

    # Sol invisible qui ne garde que l'ombre du meuble : il ne touche pas au modèle.
    bpy.ops.mesh.primitive_plane_add(size=80, location=((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]))
    bpy.context.object.is_shadow_catcher = True

    scene.render.filepath = image_path
    bpy.ops.render.render(write_still=True)
    _lay_backdrop(bpy, image_path, ambiance.backdrop)
    return {"measured": measured, "minZ": lo[2], "device": device, "computeSeconds": round(time.time() - started, 2)}
