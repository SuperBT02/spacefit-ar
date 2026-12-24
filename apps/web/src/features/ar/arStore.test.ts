import { beforeEach, describe, expect, it } from 'vitest';
import type { SceneDocument } from '@spacefit/core/scene';
import { MAX_ITEMS, useArStore } from './arStore';
import { collidingItems, itemAt } from './overlap';
import type { ArSubject } from './subject';

const EMPTY_DOC: SceneDocument = { schemaVersion: 1, id: 'd', name: 'd', rootIds: [], nodes: {}, materials: {}, meta: { source: 'studio', createdAt: 0, updatedAt: 0 } };
const subject = (name: string, width = 2, depth = 1): ArSubject => ({ key: name, name, caption: '', doc: EMPTY_DOC, size: { width, depth, height: 1 } });

describe('scène AR à plusieurs meubles', () => {
  beforeEach(() => useArStore.getState().resetScene());

  it('pose le premier meuble seul dans la scène', () => {
    useArStore.getState().addItem(subject('canapé'));
    const state = useArStore.getState();
    expect(state.subject?.name).toBe('canapé');
    expect(state.others).toHaveLength(0);
  });

  it('ajoute un meuble devant le précédent, sans chevauchement', () => {
    const store = useArStore.getState();
    store.setSubject(subject('canapé'));
    store.setPlaced(true);
    store.addItem(subject('fauteuil', 0.8, 0.8));
    const state = useArStore.getState();
    expect(state.subject?.name).toBe('fauteuil');
    expect(state.others.map((item) => item.subject.name)).toEqual(['canapé']);
    // En AR native, le nouveau meuble est à viser puis à placer.
    expect(state.placed).toBe(false);
    expect(collidingItems(state.subject, state.placement, state.others)).toHaveLength(0);
  });

  it('signale le chevauchement quand on glisse un meuble sur un autre', () => {
    const store = useArStore.getState();
    store.setSubject(subject('canapé'));
    store.addItem(subject('table', 1, 1));
    const sofa = useArStore.getState().others[0]!;
    store.setPlacement({ x: sofa.placement.x + 0.4, z: sofa.placement.z });
    expect(useArStore.getState().placement.rotation).toBe(sofa.placement.rotation);
    const state = useArStore.getState();
    expect(collidingItems(state.subject, state.placement, state.others).map((item) => item.subject.name)).toEqual(['canapé']);
    // Tourner la table ne suffit pas, l'éloigner si.
    store.setPlacement({ x: sofa.placement.x + 1.6 });
    const moved = useArStore.getState();
    expect(collidingItems(moved.subject, moved.placement, moved.others)).toHaveLength(0);
  });

  it('rend la main à un meuble déjà posé, à sa place', () => {
    const store = useArStore.getState();
    store.setSubject(subject('canapé'));
    store.setPlaced(true);
    const sofaPlacement = useArStore.getState().placement;
    store.addItem(subject('table', 1, 1));
    store.setPlaced(true);
    const sofaId = useArStore.getState().others[0]!.id;
    store.selectItem(sofaId);
    const state = useArStore.getState();
    expect(state.subject?.name).toBe('canapé');
    expect(state.placement).toEqual(sofaPlacement);
    expect(state.others.map((item) => item.subject.name)).toEqual(['table']);
    expect(state.placed).toBe(true);
  });

  it('retire le meuble manipulé mais en garde toujours un', () => {
    const store = useArStore.getState();
    store.setSubject(subject('canapé'));
    store.addItem(subject('table', 1, 1));
    store.removeActive();
    expect(useArStore.getState().subject?.name).toBe('canapé');
    expect(useArStore.getState().others).toHaveLength(0);
    store.removeActive();
    expect(useArStore.getState().subject?.name).toBe('canapé');
  });

  it('plafonne le nombre de meubles', () => {
    const store = useArStore.getState();
    store.setSubject(subject('1'));
    for (let i = 2; i <= MAX_ITEMS + 3; i += 1) {
      useArStore.getState().setPlaced(true);
      useArStore.getState().addItem(subject(String(i)));
    }
    expect(useArStore.getState().others.length + 1).toBe(MAX_ITEMS);
  });

  it('retrouve le meuble posé sous un point du sol', () => {
    const store = useArStore.getState();
    store.setSubject(subject('canapé'));
    store.addItem(subject('table', 1, 1));
    const { others } = useArStore.getState();
    const sofa = others[0]!;
    expect(itemAt(others, sofa.placement.x + 0.9, sofa.placement.z)?.subject.name).toBe('canapé');
    expect(itemAt(others, sofa.placement.x + 1.2, sofa.placement.z)).toBeNull();
  });
});
