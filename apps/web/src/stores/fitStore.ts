import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { FitDoor, FitSpace } from '@spacefit/core/fit';
import { cm } from '@spacefit/core/units';

/** Cotes saisies par l'utilisateur, en CENTIMÈTRES (`null` = non renseignée). */
export interface SpaceCm {
  width: number | null;
  depth: number | null;
  height: number | null;
}

export interface DoorCm {
  width: number | null;
  height: number | null;
}

interface FitState {
  space: SpaceCm;
  door: DoorCm;
  setSpace: (space: Partial<SpaceCm>) => void;
  setDoor: (door: Partial<DoorCm>) => void;
  reset: () => void;
}

const EMPTY_SPACE: SpaceCm = { width: null, depth: null, height: null };
const EMPTY_DOOR: DoorCm = { width: null, height: null };

/**
 * « Mon emplacement » : la place disponible et la porte à franchir. Saisies une fois,
 * conservées sur l'appareil, elles servent au verdict de chaque meuble et de chaque modèle
 * réglable.
 */
export const useFitStore = create<FitState>()(
  persist(
    (set) => ({
      space: EMPTY_SPACE,
      door: EMPTY_DOOR,
      setSpace: (space) => set((state) => ({ space: { ...state.space, ...space } })),
      setDoor: (door) => set((state) => ({ door: { ...state.door, ...door } })),
      reset: () => set({ space: EMPTY_SPACE, door: EMPTY_DOOR }),
    }),
    { name: 'spacefit:emplacement', version: 1 },
  ),
);

const meters = (value: number | null) => (value === null ? null : cm(value));

/** Conversion vers le core, qui travaille en mètres. */
export const toFitSpace = (space: SpaceCm): FitSpace => ({ width: meters(space.width), depth: meters(space.depth), height: meters(space.height) });
export const toFitDoor = (door: DoorCm): FitDoor => ({ width: meters(door.width), height: meters(door.height) });
export const hasSpace = (space: SpaceCm): boolean => space.width !== null || space.depth !== null || space.height !== null;
