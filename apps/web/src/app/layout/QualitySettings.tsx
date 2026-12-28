import { Settings2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { usePrefsStore } from '@/stores/prefsStore';
import { QUALITY_LABELS, resolveQuality, type QualityOverrides, type QualityPreset } from '@/three/quality';
import { AMBIANCE_LIST } from '@/three/stage/ambiances';

const PRESETS: readonly QualityPreset[] = ['auto', 'low', 'medium', 'high'];

const PRESET_HINTS: Record<QualityPreset, string> = {
  auto: 'S’adapte à votre appareil et baisse la netteté si l’affichage ralentit.',
  low: 'Pour les machines modestes : sans ombres, textures légères.',
  medium: 'Bon équilibre entre fluidité et rendu.',
  high: 'Rendu le plus détaillé : ombres fines, textures haute définition.',
};

const OPTIONS: ReadonlyArray<{ key: keyof QualityOverrides; label: string; hint: string }> = [
  { key: 'shadows', label: 'Ombres portées', hint: 'Ancrent le meuble au sol ; coûteuses sur mobile' },
  { key: 'detailedTextures', label: 'Textures détaillées', hint: 'Fil du bois, veines du marbre, grain du tissu' },
  { key: 'retina', label: 'Netteté Retina', hint: 'Rendu à la résolution native de l’écran' },
];

interface QualitySettingsProps {
  open: boolean;
  onClose: () => void;
}

/** Réglages d'affichage : qualité graphique (performance) et ambiance lumineuse. */
export function QualitySettings({ open, onClose }: QualitySettingsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const prefs = usePrefsStore();
  const effective = resolveQuality(prefs.quality, prefs);
  const values: Record<keyof QualityOverrides, boolean> = {
    shadows: effective.shadows,
    detailedTextures: effective.textureSize >= 512,
    retina: effective.maxDpr >= 2,
  };

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(event) => {
        // Un clic sur le fond (l'élément <dialog> lui-même) ferme la fenêtre.
        if (event.target === dialog.current) onClose();
      }}
      aria-labelledby="quality-title"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-card border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-ink/40"
    >
      <div className="flex flex-col gap-6 p-5">
        <header className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand">
            <Settings2 size={20} aria-hidden />
          </span>
          <h2 id="quality-title" className="flex-1 text-lg font-semibold tracking-tight">
            Affichage 3D
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="grid size-11 place-items-center rounded-full text-ink-soft hover:bg-sunken"
          >
            <X size={20} aria-hidden />
          </button>
        </header>

        <section aria-labelledby="quality-preset">
          <h3 id="quality-preset" className="mb-2 text-sm font-semibold">
            Qualité graphique
          </h3>
          <div className="grid grid-cols-4 gap-1 rounded-full bg-sunken p-1" role="radiogroup" aria-labelledby="quality-preset">
            {PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                role="radio"
                aria-checked={prefs.quality === preset}
                onClick={() => prefs.setQuality(preset)}
                className={cn(
                  'min-h-10 rounded-full text-sm font-semibold transition-colors',
                  prefs.quality === preset ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink',
                )}
              >
                {QUALITY_LABELS[preset]}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">
            {PRESET_HINTS[prefs.quality]}
            {prefs.quality === 'auto' && ` Niveau détecté : ${QUALITY_LABELS[effective.level]}.`}
          </p>

          <ul className="mt-4 flex flex-col gap-3">
            {OPTIONS.map((option) => (
              <li key={option.key} className="flex items-center gap-3">
                <div className="flex-1">
                  <p className="text-sm font-semibold" id={`quality-${option.key}`}>
                    {option.label}
                  </p>
                  <p className="text-xs text-muted">{option.hint}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={values[option.key]}
                  aria-labelledby={`quality-${option.key}`}
                  onClick={() => prefs.setOverride(option.key, !values[option.key])}
                  className={cn(
                    'flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors',
                    values[option.key] ? 'justify-end bg-brand' : 'justify-start bg-line-strong',
                  )}
                >
                  <span className="size-6 rounded-full bg-white shadow-sm" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="quality-ambiance">
          <h3 id="quality-ambiance" className="mb-2 text-sm font-semibold">
            Ambiance lumineuse
          </h3>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-labelledby="quality-ambiance">
            {AMBIANCE_LIST.map((ambiance) => (
              <button
                key={ambiance.id}
                type="button"
                role="radio"
                aria-checked={prefs.ambiance === ambiance.id}
                onClick={() => prefs.setAmbiance(ambiance.id)}
                className={cn(
                  'flex flex-col items-start gap-2 rounded-2xl border p-2.5 text-left transition-colors',
                  prefs.ambiance === ambiance.id ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-line-strong',
                )}
              >
                <span
                  aria-hidden
                  className="h-10 w-full rounded-lg ring-1 ring-ink/10"
                  style={{
                    background: `radial-gradient(circle at 30% 25%, ${ambiance.key.color}, transparent 60%), linear-gradient(${ambiance.backdrop[0]}, ${ambiance.backdrop[1]})`,
                  }}
                />
                <span className="text-xs leading-tight font-semibold">{ambiance.label}</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">
            {AMBIANCE_LIST.find((ambiance) => ambiance.id === prefs.ambiance)?.hint}. Les matières réfléchissent la
            lumière de l’ambiance choisie.
          </p>
        </section>
      </div>
    </dialog>
  );
}
