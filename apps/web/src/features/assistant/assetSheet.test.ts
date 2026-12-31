import { assetSheetSchema } from '@spacefit/contracts';
import { setAssetPartMaterial } from '@spacefit/core/commands';
import { applyCommand, EMPTY_HISTORY } from '@spacefit/core/history';
import { createAssetDocument, getAssetNodes } from '@spacefit/core/scene';
import { describe, expect, it } from 'vitest';
import { assetContext, resolveMaterialsProposal } from './assetSheet';

const parts = [
  { id: 'caisson_1', name: 'Caisson 1', triangles: 12 },
  { id: 'caisson_2', name: 'Caisson 2', triangles: 12 },
  { id: 'porte_1', name: 'Porte 1', triangles: 12 },
];
const palette = [
  { material: 'walnut', label: 'Noyer huilé' },
  { material: 'oak', label: null },
];

function document() {
  const doc = createAssetDocument({ assetId: 'a1', sha256: 'f'.repeat(64), name: 'bibliotheque trame', size: { width: 1.8, depth: 0.34, height: 2.1 } });
  const [node] = getAssetNodes(doc);
  if (!node) throw new Error('asset node');
  return applyCommand({ doc, history: EMPTY_HISTORY }, setAssetPartMaterial(node.id, ['porte_1'], { preset: 'oak' }), 'test').doc;
}

function context(withPalette = palette) {
  const built = assetContext(document(), parts, withPalette);
  if (!built) throw new Error('context');
  return built;
}

describe('fiche d’un fichier importé (EF-33)', () => {
  it('liste les groupes de pièces et la palette, sans aucune cote', () => {
    const { sheet, partIds } = context();
    expect(assetSheetSchema.safeParse(sheet).success).toBe(true);
    expect(sheet.parts).toEqual([
      { id: 'g1', name: 'Caisson', count: 2, material: null },
      { id: 'g2', name: 'Porte', count: 1, material: 'Chêne clair' },
    ]);
    expect(sheet.materials[0]).toEqual({ id: 'walnut', label: 'Noyer huilé' });
    expect(partIds.g1).toEqual(['caisson_1', 'caisson_2']);
    expect(JSON.stringify(sheet)).not.toMatch(/width|height|depth|1\.8|2\.1/);
  });

  it('propose toute la bibliothèque quand la palette est vide', () => {
    expect(context([]).sheet.materials.length).toBeGreaterThan(40);
  });
});

describe('proposition de matières', () => {
  it('prépare les matières à appliquer, pièce par pièce', () => {
    const proposal = resolveMaterialsProposal(context(), {
      outcome: 'apply',
      operations: [{ op: 'set_part_material', part: 'g1', material: 'walnut' }],
      message: 'Caisson en noyer huilé.',
    });
    if (proposal.kind !== 'materials') throw new Error(proposal.kind);
    expect(proposal.changes).toEqual([{ partIds: ['caisson_1', 'caisson_2'], preset: 'walnut' }]);
    expect(proposal.rows).toEqual([
      { group: 'Caisson', before: 'Gris neutre', after: 'Noyer huilé', changed: true },
      { group: 'Porte', before: 'Chêne clair', after: 'Chêne clair', changed: false },
    ]);
  });

  it('écarte en entier un plan qui touche une cote ou sort de la palette', () => {
    const withDimension = resolveMaterialsProposal(context(), {
      outcome: 'apply',
      operations: [
        { op: 'set_part_material', part: 'g1', material: 'walnut' },
        { op: 'set_param', key: 'h', mode: 'absolute', value: 230, unit: 'cm' },
      ],
      message: 'x',
    });
    expect(withDimension).toMatchObject({ kind: 'rejected', reasons: ['Les cotes d’un fichier importé restent celles du fichier d’origine.'] });
    const outside = resolveMaterialsProposal(context(), { outcome: 'apply', operations: [{ op: 'set_part_material', part: 'g1', material: 'hetre' }], message: 'x' });
    expect(outside).toMatchObject({ kind: 'rejected', reasons: ['Cette matière ne fait pas partie de votre palette.'] });
  });

  it('une question ou un refus ne prépare rien', () => {
    expect(resolveMaterialsProposal(context(), { outcome: 'refuse', operations: [], message: 'Modifiez le fichier.' })).toEqual({ kind: 'refusal', message: 'Modifiez le fichier.' });
  });
});
