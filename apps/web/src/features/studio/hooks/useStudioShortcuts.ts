import { useEffect } from 'react';
import { deleteNodes, duplicateNodes, moveNodes } from '@spacefit/core/commands';
import { createNodeId, isLocked } from '@spacefit/core/scene';
import { cm } from '@spacefit/core/units';
import { useStudioStore, type StudioTool } from '../store/studioStore';

const TOOL_KEYS: Record<string, StudioTool> = { v: 'select', g: 'translate', r: 'rotate', s: 'scale' };

/**
 * Raccourcis clavier du Studio : Ctrl/Cmd+Z, Ctrl+Maj+Z / Ctrl+Y, Suppr, Ctrl+D,
 * V/G/R/S pour l'outil, flèches pour déplacer (Maj = ×10), Échap pour désélectionner.
 * Ignorés pendant la saisie dans un champ.
 */
export function useStudioShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      const store = useStudioStore.getState();
      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const editable = store.selection.filter((id) => id in store.doc.nodes && !isLocked(store.doc, id));

      if (modifier && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
      } else if (modifier && key === 'y') {
        event.preventDefault();
        store.redo();
      } else if (modifier && key === 'd') {
        event.preventDefault();
        if (store.selection.length > 0) store.dispatch(duplicateNodes({ ids: store.selection, newId: createNodeId }), 'Dupliquer');
      } else if (key === 'delete' || key === 'backspace') {
        if (editable.length > 0) {
          event.preventDefault();
          store.dispatch(deleteNodes(editable), editable.length > 1 ? `Supprimer ${editable.length} pièces` : 'Supprimer');
        }
      } else if (key === 'escape') {
        if (store.cutPreview) store.setCutPreview(null);
        else store.clearSelection();
      } else if (!modifier && TOOL_KEYS[key]) {
        store.setTool(TOOL_KEYS[key]);
      } else if (key.startsWith('arrow') && editable.length > 0) {
        event.preventDefault();
        const step = (store.snap.grid > 0 ? store.snap.grid : cm(1)) * (event.shiftKey ? 10 : 1);
        // Flèches : plan du sol (X / Z) ; avec Alt : hauteur (Y).
        const delta: [number, number, number] =
          key === 'arrowleft' ? [-step, 0, 0]
          : key === 'arrowright' ? [step, 0, 0]
          : event.altKey ? [0, key === 'arrowup' ? step : -step, 0]
          : [0, 0, key === 'arrowup' ? -step : step];
        store.dispatch(moveNodes(editable, delta), 'Déplacer', { coalesceKey: `nudge:${editable.join(',')}` });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
