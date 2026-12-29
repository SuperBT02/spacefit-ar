import type { LibraryMaterialPresetId, MaterialPreset } from '@spacefit/core/scene';
import { TAU, W, clamp, fbm, hash2, hex, sstep, vn, worley, type RGB } from './patternNoise';

/**
 * Motifs des matières générées de la bibliothèque. Un générateur décrit un texel : couleur
 * sRGB, hauteur et rugosité, pour `u`, `v` dans [0, 1]. `u` court le long du fil. Tous sont
 * périodiques : la texture se répète sans raccord visible.
 *
 * Une matière teintable (tissu, laque) est décrite en nuances autour du blanc : sa teinte
 * est portée par `material.color`, ce qui évite une texture par couleur.
 */
export interface Px {
  r: number;
  g: number;
  b: number;
  /** Hauteur relative, 0 à 1. */
  h: number;
  /** Rugosité, 0 à 1. */
  ro: number;
}
export type Gen = (u: number, v: number, o: Px) => void;

function mix(o: Px, a: RGB, b: RGB, t: number): void {
  o.r = a[0] + (b[0] - a[0]) * t;
  o.g = a[1] + (b[1] - a[1]) * t;
  o.b = a[2] + (b[2] - a[2]) * t;
}
function toward(o: Px, c: RGB, t: number): void {
  o.r += (c[0] - o.r) * t;
  o.g += (c[1] - o.g) * t;
  o.b += (c[2] - o.b) * t;
}
function gain(o: Px, k: number): void {
  o.r *= k;
  o.g *= k;
  o.b *= k;
}

/* ── Bois ─────────────────────────────────────────────────────────────────────────────── */

interface WoodP {
  light: string;
  dark: string;
  seed: number;
  staves?: number;
  rings?: number;
  contrast?: number;
  cath?: number;
  pores?: 'ring' | 'diffuse' | 'none';
  poreAmt?: number;
  fleck?: number;
  ribbon?: number;
  streak?: number;
  streakColor?: string;
  streakFreq?: number;
  fibre?: number;
  warp?: number;
  rough?: number;
  cerused?: boolean;
  tile?: number;
  late?: [number, number];
}

function wood(p: WoodP): Gen {
  const L = hex(p.light);
  const D = hex(p.dark);
  const S = p.streakColor ? hex(p.streakColor) : ([D[0] * 0.55, D[1] * 0.5, D[2] * 0.48] as RGB);
  const WHITE: RGB = [0.93, 0.92, 0.88];
  const seed = p.seed;
  const staves = p.staves ?? 8;
  const tile = p.tile ?? 0.9;
  const rings = p.rings ?? 230;
  const contrast = p.contrast ?? 0.6;
  const cath = p.cath ?? 1;
  const pores = p.pores ?? 'diffuse';
  const poreAmt = p.poreAmt ?? 0.5;
  const fibre = p.fibre ?? 0.25;
  const warp = p.warp ?? 0.012;
  const rough = p.rough ?? 0.58;
  // Nombre pair : la modulation des rubans a une période de `ribbons / 2`.
  const ribbons = 2 * Math.round(tile / 0.048);
  const [l0, l1] = p.late ?? [0.5, 0.9];
  const staveW = tile / staves;
  return (u, v, o) => {
    const sv = v * staves;
    const row = Math.floor(sv);
    const vl = sv - row;
    // Lame n° `staves` = lame n° 0 : la tuile se referme sur elle-même.
    const s = row % staves;
    const r1 = hash2(s, 1, seed);
    const r2 = hash2(s, 2, seed);
    const r3 = hash2(s, 3, seed);
    const r4 = hash2(s, 4, seed);
    const uu = u + r1;
    const x = (vl - (-0.5 + 2 * r2)) * staveW;
    const hh = 0.018 + 0.05 * r3 + cath * (0.024 * Math.sin(TAU * uu + r4 * 6) + 0.04 * (fbm(uu, r4 * 9, 2, 1, 3, seed + 7) - 0.5));
    const w = (fbm(uu, v, 2, 8, 3, seed + 11) - 0.5) * warp;
    const d = Math.sqrt(x * x + hh * hh) + w;
    let ph = d * rings;
    ph *= 0.8 + 0.4 * vn(d * 14, s * 5.1, 8192, 8192, seed + 6);
    ph += 1.3 * (vn(ph * 0.45, s * 7.3, 8192, 8192, seed + 5) - 0.5);
    const t = ph - Math.floor(ph);
    const late = sstep(l0, l1, t) * (1 - sstep(0.95, 1, t));
    const fib = vn(uu * 24, v * 640, 24, 640, seed + 3) - 0.5;
    const fib2 = vn(uu * 6, v * 200, 6, 200, seed + 4) - 0.5;
    const tone = fbm(uu, v, 1, 3, 3, seed + 9) - 0.5;
    let m = contrast * late + fibre * (0.7 * fib + 0.7 * fib2) + 0.3 * tone + (r4 - 0.5) * 0.1 + 0.12;
    m = clamp(m, -0.15, 1.1);
    mix(o, L, D, m);
    let ro = rough + 0.05 * (0.5 - late);
    if (p.streak) {
      const st = sstep(0.52, 0.8, vn(ph * (p.streakFreq ?? 0.09) + 2.5 * tone, s * 3.1, 8192, 8192, seed + 21));
      toward(o, S, p.streak * st * (0.75 + 0.5 * fib2));
    }
    if (p.ribbon) {
      const rb = Math.sin(TAU * v * ribbons + 9 * fbm(uu, v, 2, 5, 3, seed + 31)) * (0.4 + 0.6 * vn(v * ribbons * 0.5, 0, ribbons / 2, 1, seed + 32));
      gain(o, 1 + p.ribbon * 0.07 * rb);
      ro -= 0.03 * p.ribbon * rb;
    }
    let pore = 0;
    if (pores !== 'none') {
      const pn = vn(uu * 110, v * 560, 110, 560, seed + 41);
      pore = pores === 'ring' ? (1 - sstep(0.05, 0.4, t)) * sstep(0.5, 0.72, pn) : sstep(0.78, 0.9, pn) * 0.7;
      pore *= poreAmt;
      if (p.cerused) toward(o, WHITE, pore * 0.95);
      else gain(o, 1 - 0.3 * pore);
    }
    if (p.fleck) {
      const fl = sstep(0.8, 0.9, vn(uu * 190, v * 880, 190, 880, seed + 51));
      gain(o, 1 - 0.2 * p.fleck * fl);
      o.b *= 1 - 0.06 * p.fleck * fl;
    }
    if (vl < 0.006 || vl > 0.994) gain(o, 0.93);
    o.h = 0.55 + 0.18 * late - 0.5 * pore + 0.12 * fib;
    o.ro = clamp(ro + 0.14 * pore, 0.05, 1);
  };
}

/* ── Pierres ──────────────────────────────────────────────────────────────────────────── */

interface Vein {
  color: string;
  fx: number;
  fy: number;
  sharp: number;
  amt: number;
  warp?: number;
  mask?: [number, number];
}
interface StoneP {
  base: string;
  cloud: string;
  cloudAmt?: number;
  veins?: Vein[];
  speck?: { color: string; amt: number; freq: number };
  seed: number;
  rough?: number;
}

function marble(p: StoneP): Gen {
  const B = hex(p.base);
  const C = hex(p.cloud);
  const veins = (p.veins ?? []).map((k) => ({ ...k, c: hex(k.color) }));
  const SP = p.speck ? hex(p.speck.color) : B;
  const seed = p.seed;
  const rough = p.rough ?? 0.16;
  return (u, v, o) => {
    const wu = fbm(u, v, 2, 2, 4, seed) - 0.5;
    const wv = fbm(u, v, 2, 2, 4, seed + 1) - 0.5;
    const cl = fbm(u + 0.2 * wu, v + 0.2 * wv, 3, 3, 5, seed + 2);
    mix(o, B, C, sstep(0.25, 0.75, cl) * (p.cloudAmt ?? 1));
    let va = 0;
    veins.forEach((k, i) => {
      const wp = k.warp ?? 0.6;
      const n = fbm(u + wp * wu, v + wp * wv, k.fx, k.fy, 5, seed + 10 + i * 7);
      const dist = Math.abs(2 * n - 1);
      const wdt = 1.6 / k.sharp;
      const ridge = 0.8 * sstep(wdt, wdt * 0.25, dist) + 0.2 * sstep(wdt * 4, 0, dist);
      const [g, b] = k.mask ?? [2.2, 0.55];
      const mask = clamp(fbm(u, v, 2, 2, 2, seed + 30 + i) * g - b);
      const a = clamp(k.amt * ridge * mask);
      toward(o, k.c, a);
      va = Math.max(va, a);
    });
    if (p.speck) {
      const sp = sstep(0.8, 0.95, vn(u * p.speck.freq, v * p.speck.freq, p.speck.freq, p.speck.freq, seed + 40));
      toward(o, SP, sp * p.speck.amt);
    }
    o.h = 0.5 - 0.1 * va;
    o.ro = rough + 0.05 * (cl - 0.5) + 0.04 * va;
  };
}

function travertine(seed: number): Gen {
  const A = hex('#dfcdae');
  const B = hex('#c2a67c');
  const P = hex('#8d7350');
  return (u, v, o) => {
    const w = fbm(u, v, 2, 3, 3, seed) - 0.5;
    const band = fbm(u, v + 0.06 * w, 1, 18, 4, seed + 1);
    const band2 = vn(u * 2, (v + 0.05 * w) * 70, 2, 70, seed + 2);
    mix(o, A, B, clamp(0.9 * band + 0.3 * band2 - 0.1));
    const pit = sstep(0.74, 0.82, vn(u * 60, v * 190, 60, 190, seed + 3)) * sstep(0.35, 0.6, fbm(u, v, 2, 12, 2, seed + 4));
    toward(o, P, pit * 0.8);
    o.h = 0.7 - 0.7 * pit;
    o.ro = 0.42 + 0.3 * pit;
  };
}

const BLACK: RGB = [0, 0, 0];

function granite(seed: number, palette: string[], weights: number[], n = 150): Gen {
  const cols = palette.map(hex);
  return (u, v, o) => {
    worley(u, v, n, n, seed, 1);
    let id = W.id;
    let k = 0;
    for (; k < weights.length - 1; k += 1) {
      if (id < (weights[k] ?? 0)) break;
      id -= weights[k] ?? 0;
    }
    const c = cols[k] ?? cols[0] ?? BLACK;
    worley(u, v, 46, 46, seed + 9, 1);
    const big = W.id > 0.8 ? (cols[cols.length - 1] ?? c) : c;
    mix(o, c, big, 0.12);
    gain(o, 0.9 + 0.2 * fbm(u, v, 6, 6, 3, seed + 2));
    o.h = 0.5;
    o.ro = 0.14 + 0.06 * W.id;
  };
}

function terrazzo(seed: number): Gen {
  const base = hex('#e7e2d9');
  const chips = ['#b9a58a', '#8f8a84', '#c98f6f', '#3d3c3b', '#d9cdb7', '#a6713f', '#f4f1ea'].map(hex);
  return (u, v, o) => {
    mix(o, base, base, 0);
    gain(o, 0.96 + 0.08 * fbm(u, v, 5, 5, 3, seed));
    for (const [n, s] of [[13, 1], [29, 2]] as const) {
      const wu = vn(u * 40, v * 40, 40, 40, seed + 7 * s) - 0.5;
      worley(u + 0.006 * wu, v, n, n, seed + s, 0.9);
      const size = 0.16 + 0.3 * W.id;
      if (W.id > 0.25 && W.f1 < size && W.f2 - W.f1 > 0.06) {
        const c = chips[Math.floor(hash2(Math.floor(W.id * 9973), s, seed) * chips.length)] ?? base;
        toward(o, c, sstep(size, size - 0.03, W.f1));
      }
    }
    o.h = 0.5;
    o.ro = 0.22;
  };
}

function concrete(seed: number): Gen {
  const A = hex('#b9b7b1');
  const B = hex('#96948e');
  return (u, v, o) => {
    const clouds = fbm(u, v, 3, 3, 5, seed);
    const trowel = fbm(u + 0.1 * clouds, v, 2, 9, 4, seed + 1);
    mix(o, A, B, clamp(1.3 * clouds - 0.2 + 0.4 * (trowel - 0.5)));
    const grit = sstep(0.9, 0.96, vn(u * 260, v * 260, 260, 260, seed + 2));
    gain(o, 1 - 0.12 * grit);
    o.h = 0.5 + 0.3 * (trowel - 0.5) - 0.4 * grit;
    o.ro = 0.5 + 0.25 * (clouds - 0.5);
  };
}

/* ── Métaux et surfaces unies ─────────────────────────────────────────────────────────── */

function brushed(color: string, seed: number, rough = 0.3): Gen {
  const C = hex(color);
  return (u, v, o) => {
    const s1 = vn(u * 3, v * 420, 3, 420, seed) - 0.5;
    const s2 = vn(u * 14, v * 900, 14, 900, seed + 1) - 0.5;
    mix(o, C, C, 0);
    gain(o, 1 + 0.14 * s1 + 0.1 * s2);
    o.h = 0.5 + 0.3 * s1 + 0.3 * s2;
    o.ro = rough + 0.12 * s1 + 0.08 * s2;
  };
}

function coated(color: string, seed: number, rough: number, peel = 96): Gen {
  const C = hex(color);
  return (u, v, o) => {
    const n = fbm(u, v, peel, peel, 2, seed);
    mix(o, C, C, 0);
    o.h = n;
    o.ro = rough + 0.06 * (n - 0.5);
  };
}

function hammered(color: string, seed: number): Gen {
  const C = hex(color);
  return (u, v, o) => {
    worley(u, v, 9, 9, seed, 1);
    const d1 = sstep(0.0, 0.75, W.f1);
    worley(u, v, 17, 17, seed + 3, 1);
    const d2 = sstep(0.0, 0.7, W.f1);
    const grain = fbm(u, v, 80, 80, 2, seed + 5);
    mix(o, C, C, 0);
    gain(o, 0.9 + 0.2 * grain);
    o.h = 0.6 * d1 + 0.3 * d2 + 0.1 * grain;
    o.ro = 0.42 + 0.2 * (grain - 0.5) + 0.1 * d1;
  };
}

function patina(seed: number): Gen {
  const A = hex('#8a6a45');
  const B = hex('#4a3826');
  return (u, v, o) => {
    const n = fbm(u, v, 4, 4, 5, seed);
    const s = vn(u * 4, v * 300, 4, 300, seed + 1) - 0.5;
    mix(o, A, B, sstep(0.3, 0.75, n));
    o.h = 0.5 + 0.3 * s;
    o.ro = 0.34 + 0.25 * (n - 0.5) + 0.08 * s;
  };
}

/* ── Textiles et cuirs ────────────────────────────────────────────────────────────────── */

interface WeaveP {
  warp: string;
  weft: string;
  seed: number;
  n?: number;
  kind?: 'plain' | 'panama' | 'twill' | 'chevron';
  slub?: number;
  fleck?: number;
}

function weave(p: WeaveP): Gen {
  const A = hex(p.warp);
  const B = hex(p.weft);
  const n = p.n ?? 128;
  const kind = p.kind ?? 'plain';
  const slub = p.slub ?? 0.5;
  // Longueur d'une irrégularité de fil : environ sept fils, en nombre entier sur la tuile.
  const long = Math.max(1, Math.round(n * 0.15));
  const seed = p.seed;
  return (u, v, o) => {
    const x = u * n;
    const y = v * n;
    const fx = x - Math.floor(x) - 0.5;
    const fy = y - Math.floor(y) - 0.5;
    // Fil n° `n` = fil n° 0 : la tuile se referme sur elle-même.
    const i = Math.floor(x) % n;
    const j = Math.floor(y) % n;
    let over: boolean;
    if (kind === 'plain') over = ((i + j) & 1) === 0;
    else if (kind === 'panama') over = (((i >> 1) + (j >> 1)) & 1) === 0;
    else if (kind === 'twill') over = (((i + j) % 4) + 4) % 4 < 2;
    else {
      const blk = Math.floor(i / 16) & 1;
      over = ((((blk ? i + j : i - j) % 4) + 4) % 4) < 2;
    }
    // Irrégularité du fil : épaisseur et teinte varient le long de chaque fil.
    const tw = vn(i, v * long, n, long, seed + 1);
    const tf = vn(u * long, j, long, n, seed + 2);
    let h: number;
    if (over) {
      h = Math.cos(Math.PI * fx) * (0.55 + 0.45 * Math.cos(Math.PI * fy)) * (0.8 + slub * 0.5 * (tw - 0.5));
      mix(o, A, A, 0);
      gain(o, 0.95 + 0.1 * slub * (tw - 0.5) + 0.07 * (hash2(i, 0, seed) - 0.5));
    } else {
      h = Math.cos(Math.PI * fy) * (0.55 + 0.45 * Math.cos(Math.PI * fx)) * (0.8 + slub * 0.5 * (tf - 0.5));
      mix(o, B, B, 0);
      gain(o, 0.95 + 0.1 * slub * (tf - 0.5) + 0.07 * (hash2(0, j, seed) - 0.5));
    }
    if (p.fleck) {
      const f = hash2(i, j, seed + 9);
      if (f > 1 - p.fleck) gain(o, 1.35);
      else if (f < p.fleck) gain(o, 0.7);
    }
    const fuzz = vn(u * 700, v * 700, 700, 700, seed + 4);
    gain(o, (0.72 + 0.28 * h) * (0.95 + 0.1 * fuzz));
    o.h = 0.85 * h + 0.15 * fuzz;
    o.ro = 0.9;
  };
}

function velvet(color: string, seed: number, ribs = 0): Gen {
  const C = hex(color);
  return (u, v, o) => {
    const nap = fbm(u, v, 2, 2, 3, seed) - 0.5;
    const nap2 = fbm(u, v, 7, 5, 2, seed + 1) - 0.5;
    const pile = vn(u * 600, v * 600, 600, 600, seed + 2);
    const pile2 = vn(u * 220, v * 220, 220, 220, seed + 3);
    mix(o, C, C, 0);
    let h = 0.5 * pile + 0.5 * pile2;
    let shade = 1 + 0.16 * nap + 0.08 * nap2 + 0.07 * (pile - 0.5);
    if (ribs) {
      const r = Math.abs(Math.cos(Math.PI * v * ribs));
      const rib = 1 - r ** 3;
      h = 0.8 * rib + 0.2 * pile;
      shade *= 0.8 + 0.2 * rib;
    }
    gain(o, shade);
    o.h = h;
    o.ro = 0.92;
  };
}

function chenille(color: string, seed: number): Gen {
  const C = hex(color);
  const n = 72;
  return (u, v, o) => {
    const wob = (vn(u * 30, v * n, 30, n, seed) - 0.5) * 0.35;
    const y = v * n + wob;
    const row = Math.floor(y);
    const fy = y - row - 0.5;
    const j = ((row % n) + n) % n;
    const tuft = vn(u * 240 + j * 13.7, j, 240, n, seed + 1);
    const fuzz = vn(u * 800, v * 800, 800, 800, seed + 2);
    const prof = Math.cos(Math.PI * fy) ** 0.7;
    const h = prof * (0.55 + 0.45 * tuft) * (0.85 + 0.3 * (fuzz - 0.5));
    mix(o, C, C, 0);
    gain(o, (0.6 + 0.4 * h) * (0.92 + 0.16 * (hash2(j, 0, seed + 3) - 0.5)) * (0.93 + 0.14 * tuft));
    o.h = h;
    o.ro = 0.95;
  };
}

function boucle(color: string, seed: number): Gen {
  const C = hex(color);
  return (u, v, o) => {
    const wu = fbm(u, v, 12, 12, 2, seed) - 0.5;
    const wv = fbm(u, v, 12, 12, 2, seed + 1) - 0.5;
    worley(u + 0.012 * wu, v + 0.012 * wv, 40, 40, seed + 2, 1);
    // Bouclette : un anneau de fil (crête à mi-rayon), creux au centre.
    const ring = 1 - Math.abs(W.f1 - 0.33) / 0.33;
    const a = clamp(ring) ** 0.8;
    worley(u - 0.01 * wv, v + 0.01 * wu, 64, 64, seed + 5, 1);
    const ring2 = clamp(1 - Math.abs(W.f1 - 0.3) / 0.3);
    const fuzz = vn(u * 520, v * 520, 520, 520, seed + 7);
    const h = clamp(0.62 * a + 0.3 * ring2 + 0.14 * (fuzz - 0.5));
    mix(o, C, C, 0);
    gain(o, (0.62 + 0.42 * h) * (0.96 + 0.08 * W.id));
    o.h = h;
    o.ro = 0.96;
  };
}

function leather(color: string, seed: number, opts: { cells?: number; patina?: number; rough?: number } = {}): Gen {
  const C = hex(color);
  const cells = opts.cells ?? 80;
  const pat = opts.patina ?? 0.5;
  const rough = opts.rough ?? 0.48;
  return (u, v, o) => {
    const wu = fbm(u, v, 6, 6, 3, seed) - 0.5;
    const wv = fbm(u, v, 6, 6, 3, seed + 1) - 0.5;
    worley(u + 0.02 * wu, v + 0.02 * wv, cells, cells, seed + 2, 1);
    const crease = sstep(0.0, 0.22, W.f2 - W.f1);
    const dome = 1 - 0.5 * W.f1;
    worley(u + 0.05 * wu, v + 0.05 * wv, 14, 14, seed + 4, 1);
    const wrinkle = sstep(0.0, 0.05, W.f2 - W.f1);
    const tone = fbm(u, v, 2, 2, 4, seed + 6) - 0.5;
    const h = crease * dome * (0.85 + 0.15 * wrinkle);
    mix(o, C, C, 0);
    gain(o, (0.8 + 0.2 * crease) * (1 + pat * 0.35 * tone));
    o.h = h;
    o.ro = rough + 0.18 * (1 - crease) + pat * 0.15 * tone;
  };
}

function suede(color: string, seed: number): Gen {
  const C = hex(color);
  return (u, v, o) => {
    const nap = fbm(u, v, 3, 3, 4, seed) - 0.5;
    const streak = fbm(u, v, 9, 2, 2, seed + 1) - 0.5;
    const fine = vn(u * 500, v * 500, 500, 500, seed + 2);
    mix(o, C, C, 0);
    gain(o, 1 + 0.2 * nap + 0.1 * streak + 0.08 * (fine - 0.5));
    o.h = fine;
    o.ro = 0.97;
  };
}


/* ── Table des matières générées ──────────────────────────────────────────────────────── */

const OAK: WoodP = { light: '#d9bd92', dark: '#ad8756', seed: 11, pores: 'ring', poreAmt: 0.8, contrast: 0.42, rings: 330, rough: 0.6, fibre: 0.32 };
const WHITE = '#ffffff';

type Factory = (preset: MaterialPreset) => Gen;

export const LIBRARY_PATTERNS: Partial<Record<LibraryMaterialPresetId, Factory>> = {
  hetre: () => wood({ light: '#e6c9a6', dark: '#d2a67e', seed: 3, pores: 'none', fleck: 1, contrast: 0.32, rings: 260, fibre: 0.16, cath: 0.8 }),
  chene: () => wood(OAK),
  frene: () => wood({ light: '#ecdcc0', dark: '#bf9f72', seed: 17, pores: 'ring', poreAmt: 0.6, contrast: 0.55, rings: 240, cath: 1.3 }),
  noyer: () => wood({ light: '#93694a', dark: '#5a3c2a', seed: 29, pores: 'diffuse', poreAmt: 0.45, contrast: 0.3, streak: 0.35, streakFreq: 0.16, rings: 300, rough: 0.52, fibre: 0.34 }),
  sapelli: () => wood({ light: '#93654e', dark: '#74483a', seed: 37, pores: 'diffuse', poreAmt: 0.4, contrast: 0.2, ribbon: 0.5, cath: 0.15, rings: 300, fibre: 0.2, rough: 0.5 }),
  iroko: () => wood({ light: '#c69c56', dark: '#946a31', seed: 41, pores: 'diffuse', poreAmt: 0.7, contrast: 0.25, ribbon: 0.5, cath: 0.4, rings: 300, fibre: 0.3 }),
  pin: () => wood({ light: '#efd6a2', dark: '#c98a4a', seed: 43, pores: 'none', contrast: 0.7, rings: 190, cath: 1.3, fibre: 0.14, late: [0.62, 0.93] }),
  sapin: () => wood({ light: '#f1e4c6', dark: '#d9b986', seed: 47, pores: 'none', contrast: 0.5, rings: 230, cath: 1.1, fibre: 0.14, late: [0.7, 0.95] }),
  teck: () => wood({ light: '#bd8f54', dark: '#8a5f30', seed: 59, pores: 'diffuse', poreAmt: 0.5, contrast: 0.32, streak: 0.45, streakFreq: 0.2, rings: 300, cath: 0.6 }),
  wenge: () => wood({ light: '#5f4735', dark: '#2b1e17', seed: 61, pores: 'diffuse', poreAmt: 0.5, contrast: 0.75, rings: 620, cath: 0.1, fibre: 0.4, late: [0.3, 0.7] }),
  'chene-fume': () => wood({ ...OAK, light: '#8b6c4d', dark: '#5a432f', seed: 12 }),
  'chene-ceruse': () => wood({ ...OAK, cerused: true, light: '#cdb99a', dark: '#a98f6c', poreAmt: 1 }),

  'laque-mate': (p) => coated(WHITE, 71, p.roughness),
  'laque-satinee': (p) => coated(WHITE, 72, p.roughness),
  'laque-brillante': (p) => coated(WHITE, 73, p.roughness),
  melamine: (p) => coated(WHITE, 74, p.roughness),
  'stratifie-mat': (p) => coated(WHITE, 75, p.roughness),

  travertin: () => travertine(27),
  'granit-noir': () => granite(31, ['#101113', '#1e2023', '#3a3d41', '#7f858c'], [0.55, 0.3, 0.12, 0.03], 210),
  'granit-gris': () => granite(33, ['#8d8f92', '#55585c', '#cfd0cf', '#232527'], [0.4, 0.22, 0.26, 0.12], 120),
  terrazzo: () => terrazzo(35),
  'beton-cire': () => concrete(3),
  'quartz-blanc': () => marble({ base: '#e2e1dd', cloud: '#dcdbd7', seed: 39, speck: { color: '#d7d6d2', amt: 0.5, freq: 250 } }),

  'acier-brosse': (p) => brushed('#b9bcc0', 5, p.roughness),
  'inox-poli': (p) => coated('#dfe2e4', 7, p.roughness),
  'laiton-brosse': (p) => brushed('#d8b46a', 9, p.roughness),
  'laiton-poli': (p) => coated('#e3c078', 11, p.roughness),
  'cuivre-brosse': (p) => brushed('#cf8f6c', 13, p.roughness),
  'bronze-vieilli': () => patina(15),
  'aluminium-anodise': (p) => coated('#c5c8cc', 17, p.roughness, 200),
  'acier-thermolaque': (p) => coated(WHITE, 19, p.roughness),
  'fer-forge': () => hammered('#343436', 23),
  'dore-champagne': (p) => brushed('#d9bfa0', 25, p.roughness),

  lin: () => weave({ warp: WHITE, weft: '#efefef', seed: 3, n: 160, slub: 1 }),
  'coton-panama': () => weave({ warp: WHITE, weft: '#f5f5f5', seed: 5, n: 112, kind: 'panama', slub: 0.4 }),
  'tissu-chine': () => weave({ warp: WHITE, weft: '#939393', seed: 7, n: 128, kind: 'twill', slub: 0.6, fleck: 0.06 }),
  chevron: () => weave({ warp: WHITE, weft: '#9b9b9b', seed: 9, n: 128, kind: 'chevron', slub: 0.4 }),
  velours: () => velvet(WHITE, 11),
  'velours-cotele': () => velvet(WHITE, 13, 40),
  chenille: () => chenille(WHITE, 15),
  bouclette: () => boucle(WHITE, 23),
  suedine: () => suede(WHITE, 17),
  cuir: (p) => leather(WHITE, 19, { cells: 70, patina: 0.8, rough: p.roughness }),
  'simili-cuir': (p) => leather(WHITE, 21, { cells: 90, patina: 0.1, rough: p.roughness }),
};

/**
 * Calage des teintes « cuites » dans la texture : l'éclairage studio éclaircit beaucoup les
 * surfaces claires, on fonce donc bois et pierres (exposant appliqué à la couleur sRGB).
 */
export function albedoGamma(preset: MaterialPreset): number {
  if (preset.tintable || preset.family === 'Métal') return 1;
  return preset.family === 'Bois' ? 1.4 : 1.15;
}
