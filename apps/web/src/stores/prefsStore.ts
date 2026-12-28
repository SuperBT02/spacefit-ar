import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DisplayUnit } from '@spacefit/core/units';
import type { QualityOverrides, QualityPreset } from '@/three/quality';
import type { AmbianceId } from '@/three/stage/ambiances';

interface PrefsState extends QualityOverrides {
  /** Unité d'affichage des longueurs dans toute l'interface. */
  unit: DisplayUnit;
  /** Préréglage de qualité graphique (Auto s'adapte à l'appareil). */
  quality: QualityPreset;
  /** Ambiance lumineuse des vues 3D. */
  ambiance: AmbianceId;
  /** Essai AR : les étapes du scan sont aussi dites à voix haute. */
  voiceGuidance: boolean;
  /** Essai AR natif : un objet réel placé devant le meuble le masque (expérimental). */
  arOcclusion: boolean;
  setUnit: (unit: DisplayUnit) => void;
  setQuality: (quality: QualityPreset) => void;
  setAmbiance: (ambiance: AmbianceId) => void;
  setOverride: (key: keyof QualityOverrides, value: boolean | null) => void;
  setVoiceGuidance: (enabled: boolean) => void;
  setArOcclusion: (enabled: boolean) => void;
}

/** Préférences utilisateur légères, conservées dans `localStorage`. */
export const usePrefsStore = create<PrefsState>()(
  persist(
    (set) => ({
      unit: 'cm',
      quality: 'auto',
      ambiance: 'studio',
      shadows: null,
      detailedTextures: null,
      retina: null,
      voiceGuidance: false,
      arOcclusion: false,
      setUnit: (unit) => set({ unit }),
      // Changer de préréglage réinitialise les options fines, qui en dépendent.
      setQuality: (quality) => set({ quality, shadows: null, detailedTextures: null, retina: null }),
      setAmbiance: (ambiance) => set({ ambiance }),
      setOverride: (key, value) => set({ [key]: value }),
      setVoiceGuidance: (voiceGuidance) => set({ voiceGuidance }),
      setArOcclusion: (arOcclusion) => set({ arOcclusion }),
    }),
    { name: 'spacefit:prefs', version: 2 },
  ),
);
