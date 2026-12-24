import { produce } from 'immer';
import { addPrimitive, groupNodes, hollowNode, type Recipe } from '@spacefit/core/commands';
import type { MaterialSpec, NodeId, SceneDocument } from '@spacefit/core/scene';
import { cm } from '@spacefit/core/units';
import { createEmptyDocument } from './store/studioStore';

export interface Template {
  id: string;
  label: string;
  hint: string;
  create: () => SceneDocument;
}

const OAK: MaterialSpec = { preset: 'oak' };
const BLACK: MaterialSpec = { preset: 'blackMetal' };

function build(name: string, recipes: Recipe[]): SceneDocument {
  return produce(createEmptyDocument(name), (draft) => {
    for (const recipe of recipes) recipe(draft as SceneDocument);
  });
}

const id = (name: string) => name as NodeId;

/** Modèles de départ : de vrais documents, construits avec les mêmes commandes que l'interface. */
export const TEMPLATES: readonly Template[] = [
  {
    id: 'shelf',
    label: 'Étagère cube',
    hint: 'Caisson évidé 60 × 40 × 72 cm sur pieds',
    create: () => {
      const legs = [
        ['pied_ag', -25, 15],
        ['pied_ad', 25, 15],
        ['pied_rg', -25, -15],
        ['pied_rd', 25, -15],
      ] as const;
      return build('Étagère cube', [
        addPrimitive({ id: id('bloc'), name: 'Bloc', shape: { type: 'box', width: cm(60), depth: cm(40), height: cm(60) }, material: OAK, position: [0, cm(42), 0] }),
        hollowNode({ id: id('caisson'), sourceId: id('bloc'), wall: cm(1.8), openFaces: ['front'] }),
        addPrimitive({ id: id('tablette'), name: 'Tablette', shape: { type: 'panel', width: cm(56.4), depth: cm(37), thickness: cm(1.8) }, material: OAK, position: [0, cm(42), cm(0.6)] }),
        ...legs.map(([name, x, z]) =>
          addPrimitive({ id: id(name), name: 'Pied', shape: { type: 'cylinder', radius: cm(1.4), height: cm(12) }, material: BLACK, position: [cm(x), cm(6), cm(z)] }),
        ),
        groupNodes(legs.map(([name]) => id(name)), id('pietement'), 'Piètement'),
      ]);
    },
  },
  {
    id: 'side-table',
    label: 'Table d’appoint',
    hint: 'Plateau rond Ø 45 cm, pied central',
    create: () =>
      build('Table d’appoint', [
        addPrimitive({ id: id('socle'), name: 'Socle', shape: { type: 'cylinder', radius: cm(14), height: cm(2) }, material: BLACK, position: [0, cm(1), 0] }),
        addPrimitive({ id: id('pied'), name: 'Pied', shape: { type: 'tube', profile: 'round', outer: cm(4), wall: cm(0.3), length: cm(46) }, material: BLACK, position: [0, cm(25), 0] }),
        addPrimitive({ id: id('plateau'), name: 'Plateau', shape: { type: 'cylinder', radius: cm(22.5), height: cm(3) }, material: { preset: 'marble' }, position: [0, cm(49.5), 0] }),
      ]),
  },
];
