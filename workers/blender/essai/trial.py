"""Essai du rendu Cycles (phase 5) : trois meubles, même caméra que le moteur, silhouettes comparées."""
import json
import pathlib
import sys

import modal

image = (
    modal.Image.debian_slim(python_version="3.13")
    .apt_install("libxrender1", "libxi6", "libxkbcommon0", "libgl1", "libegl1", "libsm6", "libxxf86vm1", "libxfixes3", "libgomp1", "libice6")
    .pip_install("bpy==5.2.6", "numpy", "pillow", "scipy")
)
app = modal.App("spacefit-render-trial", image=image)


@app.function(gpu=["L4", "A10", "T4", "L40S", "A100"], region="eu", timeout=900)
def render(glb: bytes, meta: dict, engine_png: bytes, samples: int = 128) -> dict:
    import io
    import math
    import time

    import bpy
    import numpy as np
    from mathutils import Vector
    from PIL import Image
    from scipy.ndimage import binary_dilation

    started = time.time()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    with open("/tmp/in.glb", "wb") as handle:
        handle.write(glb)
    bpy.ops.import_scene.gltf(filepath="/tmp/in.glb")
    bpy.context.view_layer.update()

    meshes = [o for o in scene.objects if o.type == "MESH"]
    corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
    lo = [min(c[i] for c in corners) for i in range(3)]
    hi = [max(c[i] for c in corners) for i in range(3)]
    # Blender : X largeur, Y profondeur (vers l'arrière), Z hauteur.
    measured = {"width": hi[0] - lo[0], "depth": hi[1] - lo[1], "height": hi[2] - lo[2], "minZ": lo[2]}

    conv = lambda p: Vector((p[0], -p[2], p[1]))  # three (Y haut) -> Blender (Z haut)
    cam_meta = meta["camera"]
    cam_data = bpy.data.cameras.new("cam")
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle_y = math.radians(cam_meta["fovDeg"])
    cam_data.clip_start, cam_data.clip_end = 0.05, 200
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = conv(cam_meta["position"])
    cam.rotation_euler = (conv(cam_meta["target"]) - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    scene.render.engine = "CYCLES"
    scene.render.resolution_x, scene.render.resolution_y = cam_meta["width"], cam_meta["height"]
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    device = "CPU"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            found = [d for d in prefs.devices if d.type == kind]
            if found:
                for d in prefs.devices:
                    d.use = d.type == kind
                device = f"{kind}: {found[0].name}"
                break
        except Exception as error:  # noqa: BLE001
            device = f"CPU ({kind}: {error})"
    scene.cycles.device = "GPU" if not device.startswith("CPU") else "CPU"

    world = bpy.data.worlds.new("studio")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.9, 0.9, 0.92, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.9
    scene.world = world
    sun_data = bpy.data.lights.new("sun", "SUN")
    sun_data.energy, sun_data.angle = 3.0, math.radians(12)
    sun = bpy.data.objects.new("sun", sun_data)
    sun.rotation_euler = (math.radians(50), 0, math.radians(35))
    scene.collection.objects.link(sun)

    def shoot(path: str, count: int) -> float:
        scene.cycles.samples = count
        scene.cycles.use_denoising = count > 8
        scene.render.filepath = path
        t = time.time()
        bpy.ops.render.render(write_still=True)
        return time.time() - t

    mask_seconds = shoot("/tmp/mask.png", 4)
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    bpy.context.object.is_shadow_catcher = True
    beauty_seconds = shoot("/tmp/beauty.png", samples)

    cycles = np.asarray(Image.open("/tmp/mask.png").convert("RGBA"))[..., 3] > 127
    engine = np.asarray(Image.open(io.BytesIO(engine_png)).convert("RGBA"))[..., 3] > 127
    def outside(a, b, tolerance):
        return int((a & ~binary_dilation(b, iterations=tolerance)).sum()) if tolerance else int((a & ~b).sum())
    compare = {
        "pixelsEngine": int(engine.sum()),
        "pixelsCycles": int(cycles.sum()),
        "iou": float((engine & cycles).sum() / max(1, (engine | cycles).sum())),
        **{f"beyond{t}px": outside(cycles, engine, t) + outside(engine, cycles, t) for t in (0, 1, 2, 3)},
    }
    with open("/tmp/beauty.png", "rb") as handle:
        beauty = handle.read()
    with open("/tmp/mask.png", "rb") as handle:
        mask = handle.read()
    return {"measured": measured, "device": device, "maskSeconds": mask_seconds, "beautySeconds": beauty_seconds, "totalSeconds": time.time() - started, "compare": compare, "beauty": beauty, "mask": mask}


@app.local_entrypoint()
def main(folder: str, only: str = ""):
    base = pathlib.Path(folder)
    ids = [only] if only else ["bibliotheque", "table", "buffet"]
    calls = []
    for name in ids:
        meta = json.loads((base / f"{name}.json").read_text(encoding="utf-8"))
        calls.append((name, meta, render.spawn((base / f"{name}.glb").read_bytes(), meta, (base / f"{name}-moteur.png").read_bytes())))
    summary = {}
    for name, meta, call in calls:
        result = call.get()
        (base / f"{name}-cycles.png").write_bytes(result.pop("beauty"))
        (base / f"{name}-masque.png").write_bytes(result.pop("mask"))
        result["expected"] = meta["size"]
        summary[name] = result
    (base / "resultats.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    print(json.dumps(summary, indent=1))
