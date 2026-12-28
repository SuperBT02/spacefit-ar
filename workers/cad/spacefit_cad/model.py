"""Ce que le convertisseur manipule entre la lecture d'un fichier et l'écriture des sorties."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

import numpy as np


class Rejected(Exception):
    """Le fichier ne peut pas être traité, pour une raison à dire à l'artisan."""

    def __init__(self, reason: str, message: str = "") -> None:
        super().__init__(message or reason)
        self.reason = reason
        self.message = message


@dataclass
class Part:
    """Une pièce : un maillage triangulé, dans le repère et l'unité du fichier."""

    name: str
    vertices: np.ndarray  # (n, 3) float64
    faces: np.ndarray  # (m, 3) int64
    # Distance d'un point à la géométrie exacte de la pièce (STEP), dans l'unité du fichier.
    exact_distance: Callable[[np.ndarray], float] | None = None
    # Remaille la géométrie exacte à une autre finesse : (flèche, angle) -> (sommets, faces).
    remesh: Callable[[float, float], tuple[np.ndarray, np.ndarray]] | None = None

    @property
    def triangles(self) -> int:
        return int(len(self.faces))


@dataclass
class Source:
    """Un fichier lu."""

    parts: list[Part]
    # Unité déclarée par le fichier : "mm", "cm", "m", "in", ou None.
    declared_unit: str | None
    # Axe vertical du fichier : "y" ou "z".
    up_axis: str
    # True si les cotes viennent de solides exacts (STEP), pas d'un maillage.
    exact: bool
    # Boîte englobante exacte (min, max) dans le repère du fichier, si elle est connue.
    exact_bounds: tuple[np.ndarray, np.ndarray] | None = None
    ignored: dict[str, int] = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def triangles(self) -> int:
        return sum(part.triangles for part in self.parts)
