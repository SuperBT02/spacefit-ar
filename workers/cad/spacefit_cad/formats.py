"""Vérifie le type RÉEL d'un fichier sur son contenu : l'extension ne prouve rien."""
from __future__ import annotations

import os
import struct

from .model import Rejected


def sniff(path: str) -> str | None:
    """Format reconnu d'après les premiers octets, ou None."""
    size = os.path.getsize(path)
    with open(path, "rb") as handle:
        head = handle.read(4096)
    text = head.lstrip(b"\xef\xbb\xbf \t\r\n")
    if text.startswith(b"ISO-10303-21"):
        return "step"
    if head[:4] == b"glTF":
        return "glb"
    if head.startswith(b"Kaydara FBX Binary") or text.startswith(b"; FBX"):
        return "fbx"
    if len(head) >= 84:
        (count,) = struct.unpack("<I", head[80:84])
        if size == 84 + 50 * count and count > 0:
            return "stl"
    if text[:5].lower() == b"solid" and b"facet" in head.lower():
        return "stl"
    lines = [line.strip() for line in head.split(b"\n")]
    if any(line.startswith((b"v ", b"vn ", b"f ", b"o ", b"g ", b"mtllib ")) for line in lines):
        return "obj"
    return None


def check(path: str, expected: str) -> None:
    """Refuse un fichier vide, ou dont le contenu n'est pas du format annoncé."""
    if os.path.getsize(path) == 0:
        raise Rejected("empty", "Le fichier est vide.")
    found = sniff(path)
    if found is None:
        raise Rejected("unreadable", "Le contenu du fichier n'est pas reconnu.")
    if found != expected:
        raise Rejected("wrong_type", f"Le fichier est annoncé en {expected.upper()} mais contient du {found.upper()}.")
