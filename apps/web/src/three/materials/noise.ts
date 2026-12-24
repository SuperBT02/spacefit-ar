/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (t: number): number => t * t * (3 - 2 * t);
const mod = (n: number, m: number): number => ((n % m) + m) % m;

/**
 * Bruit de valeur 2D PÉRIODIQUE : `sample(x, y, px, py)` se répète tous les `px` / `py`,
 * ce qui garantit des textures raccordables bord à bord (indispensable en `RepeatWrapping`).
 */
export function createTileableNoise(seed: number) {
  const SIZE = 256;
  const random = createRandom(seed);
  const table = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < table.length; i += 1) table[i] = random();

  const lattice = (ix: number, iy: number, px: number, py: number): number =>
    table[(mod(iy, py) % SIZE) * SIZE + (mod(ix, px) % SIZE)] ?? 0;

  /** Valeur dans [0, 1]. `px`/`py` : périodes entières, dans l'unité de `x`/`y`. */
  function sample(x: number, y: number, px: number, py: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = smooth(x - ix);
    const fy = smooth(y - iy);
    const top = lattice(ix, iy, px, py) * (1 - fx) + lattice(ix + 1, iy, px, py) * fx;
    const bottom = lattice(ix, iy + 1, px, py) * (1 - fx) + lattice(ix + 1, iy + 1, px, py) * fx;
    return top * (1 - fy) + bottom * fy;
  }

  /** Bruit fractal : `u`, `v` dans [0, 1], `fx`/`fy` = nombre de cellules sur la tuile. */
  function fbm(u: number, v: number, fx: number, fy: number, octaves = 4): number {
    let sum = 0;
    let amplitude = 0.5;
    let total = 0;
    let cx = fx;
    let cy = fy;
    for (let i = 0; i < octaves; i += 1) {
      sum += amplitude * sample(u * cx, v * cy, cx, cy);
      total += amplitude;
      amplitude *= 0.5;
      cx *= 2;
      cy *= 2;
    }
    return sum / total;
  }

  return { sample, fbm };
}
