/**
 * Bruits périodiques des matières de la bibliothèque. Tout est raccordable bord à bord :
 * les périodes passées aux fonctions sont des entiers.
 */
export const TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const sm = (t: number) => t * t * (3 - 2 * t);
const md = (n: number, m: number) => ((n % m) + m) % m;

export function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Bruit de valeur périodique (périodes entières px, py). */
export function vn(x: number, y: number, px: number, py: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = sm(x - ix);
  const fy = sm(y - iy);
  const x0 = md(ix, px);
  const x1 = md(ix + 1, px);
  const y0 = md(iy, py);
  const y1 = md(iy + 1, py);
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  const top = a + (b - a) * fx;
  return top + (c + (d - c) * fx - top) * fy;
}

export function fbm(u: number, v: number, fx: number, fy: number, oct: number, seed: number): number {
  let s = 0;
  let a = 0.5;
  let t = 0;
  for (let i = 0; i < oct; i += 1) {
    s += a * vn(u * fx, v * fy, fx, fy, seed + i * 17);
    t += a;
    a *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return s / t;
}

export const W = { f1: 0, f2: 0, id: 0, dx: 0, dy: 0 };
/** Cellules de Worley périodiques : nx × ny cellules sur la tuile. Résultat dans W. */
export function worley(u: number, v: number, nx: number, ny: number, seed: number, jitter = 1): void {
  const x = u * nx;
  const y = v * ny;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  let id = 0;
  let bx = 0;
  let by = 0;
  for (let dj = -1; dj <= 1; dj += 1) {
    for (let di = -1; di <= 1; di += 1) {
      const cx = ix + di;
      const cy = iy + dj;
      const mx = md(cx, nx);
      const my = md(cy, ny);
      const px = cx + 0.5 + (hash2(mx, my, seed) - 0.5) * jitter;
      const py = cy + 0.5 + (hash2(mx, my, seed + 101) - 0.5) * jitter;
      const dx = px - x;
      const dy = py - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = hash2(mx, my, seed + 53);
        bx = dx;
        by = dy;
      } else if (d < f2) f2 = d;
    }
  }
  W.f1 = f1;
  W.f2 = f2;
  W.id = id;
  W.dx = bx;
  W.dy = by;
}

export type RGB = [number, number, number];
export function hex(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
