/**
 * GLB minimal d'un bloc, sans dépendance : sert au convertisseur simulé de l'API et aux tests.
 */

/** Bloc plein posé au sol (min.y = 0), centré en X et Z, en mètres : un GLB minimal valide. */
export function boxGlb(width: number, depth: number, height: number): Uint8Array<ArrayBuffer> {
  const [x, z] = [width / 2, depth / 2];
  // Six faces, quatre sommets chacune : normale puis coins dans le sens direct vu de l'extérieur.
  const faces: Array<[[number, number, number], Array<[number, number, number]>]> = [
    [[0, 0, 1], [[-x, 0, z], [x, 0, z], [x, height, z], [-x, height, z]]],
    [[0, 0, -1], [[x, 0, -z], [-x, 0, -z], [-x, height, -z], [x, height, -z]]],
    [[1, 0, 0], [[x, 0, z], [x, 0, -z], [x, height, -z], [x, height, z]]],
    [[-1, 0, 0], [[-x, 0, -z], [-x, 0, z], [-x, height, z], [-x, height, -z]]],
    [[0, 1, 0], [[-x, height, z], [x, height, z], [x, height, -z], [-x, height, -z]]],
    [[0, -1, 0], [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]]],
  ];
  const positions = new Float32Array(72);
  const normals = new Float32Array(72);
  const indices = new Uint16Array(36);
  faces.forEach(([normal, corners], face) => {
    corners.forEach((corner, i) => {
      positions.set(corner, (face * 4 + i) * 3);
      normals.set(normal, (face * 4 + i) * 3);
    });
    indices.set([0, 1, 2, 0, 2, 3].map((i) => face * 4 + i), face * 6);
  });
  const binary = new Uint8Array(72 * 4 * 2 + 72);
  binary.set(new Uint8Array(positions.buffer), 0);
  binary.set(new Uint8Array(normals.buffer), 288);
  binary.set(new Uint8Array(indices.buffer), 576);

  const json = JSON.stringify({
    asset: { version: '2.0', generator: 'spacefit-mock' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'part-0', mesh: 0 }],
    meshes: [{ name: 'Bloc', primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2 }] }],
    buffers: [{ byteLength: binary.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 288, target: 34962 },
      { buffer: 0, byteOffset: 288, byteLength: 288, target: 34962 },
      { buffer: 0, byteOffset: 576, byteLength: 72, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-x, 0, -z], max: [x, height, z] },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
  });
  // Le JSON ne contient que de l'ASCII : un octet par caractère, sans dépendre d'un encodeur.
  const jsonBytes = Uint8Array.from(json, (character) => character.charCodeAt(0));
  const jsonLength = Math.ceil(jsonBytes.byteLength / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + binary.byteLength;
  const glb = new Uint8Array(total);
  const view = new DataView(glb.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  glb.fill(0x20, 20, 20 + jsonLength);
  glb.set(jsonBytes, 20);
  view.setUint32(20 + jsonLength, binary.byteLength, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  glb.set(binary, 28 + jsonLength);
  return glb;
}
