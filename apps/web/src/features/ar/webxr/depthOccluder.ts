import {
  AlwaysDepth,
  DataTexture,
  FloatType,
  Matrix4,
  Mesh,
  NearestFilter,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  Vector2,
  Vector4,
} from 'three';

/**
 * Occlusion par la profondeur (expérimental, Chrome Android + ARCore Depth).
 *
 * Le navigateur fournit à chaque image une carte de profondeur de la pièce réelle. On la
 * dessine dans le tampon de profondeur AVANT la scène, sans rien écrire en couleur : le
 * test de profondeur ordinaire masque ensuite, tout seul, les parties du meuble virtuel
 * situées derrière un objet réel (une chaise, une personne). Aucune matière n'est modifiée.
 *
 * Non vérifiable sur ordinateur : à tester sur un téléphone compatible.
 */
export interface DepthOccluder {
  mesh: Mesh;
  /** Met à jour la carte avec les données de l'image en cours. */
  update: (info: XRCPUDepthInformation, viewport: Vector4, near: number, far: number, format: XRDepthDataFormat | undefined) => void;
  dispose: () => void;
}

const VERTEX_SHADER = /* glsl */ `
  void main() {
    // Plein écran, quelle que soit la caméra.
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D depthMap;
  uniform vec2 depthSize;
  uniform mat4 uvTransform;
  uniform vec4 viewportRect;
  uniform float cameraNear;
  uniform float cameraFar;
  uniform float bias;

  // Interpolation bilinéaire manuelle : les textures flottantes ne sont pas toujours filtrables.
  float sampleDepth(vec2 uv) {
    vec2 texel = 1.0 / depthSize;
    vec2 p = uv * depthSize - 0.5;
    vec2 f = fract(p);
    vec2 base = (floor(p) + 0.5) * texel;
    float a = texture2D(depthMap, base).r;
    float b = texture2D(depthMap, base + vec2(texel.x, 0.0)).r;
    float c = texture2D(depthMap, base + vec2(0.0, texel.y)).r;
    float d = texture2D(depthMap, base + texel).r;
    // Un voisin sans mesure (0) fausserait la moyenne : on garde la mesure la plus lointaine.
    if (min(min(a, b), min(c, d)) <= 0.0) return max(max(a, b), max(c, d));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    // Coordonnées de vue normalisées, origine en haut à gauche (convention WebXR).
    vec2 view = vec2((gl_FragCoord.x - viewportRect.x) / viewportRect.z, 1.0 - (gl_FragCoord.y - viewportRect.y) / viewportRect.w);
    vec2 uv = (uvTransform * vec4(view, 0.0, 1.0)).xy;
    float meters = sampleDepth(uv);
    // Pas de mesure : on ne masque rien.
    if (meters <= 0.0) discard;
    // Marge croissante avec la distance : le sol réel ne doit pas « manger » la base du meuble.
    meters += bias + 0.03 * meters;
    float ndc = (cameraFar + cameraNear - 2.0 * cameraNear * cameraFar / meters) / (cameraFar - cameraNear);
    gl_FragDepth = clamp(ndc * 0.5 + 0.5, 0.0, 1.0);
    gl_FragColor = vec4(0.0);
  }
`;

export function createDepthOccluder(): DepthOccluder {
  const uniforms = {
    depthMap: { value: null as DataTexture | null },
    depthSize: { value: new Vector2(1, 1) },
    uvTransform: { value: new Matrix4() },
    viewportRect: { value: new Vector4(0, 0, 1, 1) },
    cameraNear: { value: 0.05 },
    cameraFar: { value: 60 },
    bias: { value: 0.06 },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    colorWrite: false,
    depthTest: true,
    depthFunc: AlwaysDepth,
    depthWrite: true,
  });
  const geometry = new PlaneGeometry(2, 2);
  const mesh = new Mesh(geometry, material);
  mesh.name = 'Occlusion (profondeur réelle)';
  mesh.frustumCulled = false;
  // Dessiné avant tous les objets opaques.
  mesh.renderOrder = -1000;
  mesh.visible = false;
  mesh.raycast = () => {};

  let texture: DataTexture | null = null;
  let buffer = new Float32Array(0);

  return {
    mesh,
    update: (info, viewport, near, far, format) => {
      const { width, height, rawValueToMeters } = info;
      if (!texture || buffer.length !== width * height) {
        texture?.dispose();
        buffer = new Float32Array(width * height);
        texture = new DataTexture(buffer, width, height, RedFormat, FloatType);
        texture.minFilter = NearestFilter;
        texture.magFilter = NearestFilter;
        uniforms.depthMap.value = texture;
        uniforms.depthSize.value.set(width, height);
      }
      // « luminance-alpha » et « unsigned-short » : entiers 16 bits ; « float32 » : flottants.
      const source = format === 'float32' ? new Float32Array(info.data) : new Uint16Array(info.data);
      const count = Math.min(buffer.length, source.length);
      for (let i = 0; i < count; i += 1) buffer[i] = (source[i] ?? 0) * rawValueToMeters;
      texture.needsUpdate = true;
      uniforms.uvTransform.value.fromArray(info.normDepthBufferFromNormView.matrix);
      uniforms.viewportRect.value.copy(viewport);
      uniforms.cameraNear.value = near;
      uniforms.cameraFar.value = far;
    },
    dispose: () => {
      texture?.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
