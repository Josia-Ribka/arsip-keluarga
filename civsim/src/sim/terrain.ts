import { createNoise2D } from 'simplex-noise';
import { CELL, GRID, HALF, WATER_LEVEL, WORLD_SIZE } from './data';
import { RNG, lerp, smoothstep } from './rng';

/** Procedural island heightmap, sampled on a 1-unit vertex grid. Deterministic per seed,
 * so it is regenerated on load rather than stored in the save. */
export class Terrain {
  readonly res = WORLD_SIZE + 1;
  readonly heights: Float32Array;
  readonly forest: Float32Array; // tree density 0..1 per vertex
  readonly mountain: Float32Array;

  constructor(readonly seed: number) {
    const rng = new RNG(seed ^ 0x51ed27);
    const n1 = createNoise2D(() => rng.next());
    const n2 = createNoise2D(() => rng.next());
    const n3 = createNoise2D(() => rng.next());
    const n4 = createNoise2D(() => rng.next());
    const fbm = (x: number, z: number, oct: number) => {
      let a = 1, f = 1, s = 0, t = 0;
      for (let i = 0; i < oct; i++) {
        s += a * n1(x * f, z * f);
        t += a;
        a *= 0.5;
        f *= 2.03;
      }
      return s / t;
    };
    // Pick a mountain direction per seed so islands differ.
    const mAng = rng.next() * Math.PI * 2;
    const mx = Math.cos(mAng), mz = Math.sin(mAng);

    const res = this.res;
    this.heights = new Float32Array(res * res);
    this.forest = new Float32Array(res * res);
    this.mountain = new Float32Array(res * res);
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const x = i - HALF;
        const z = j - HALF;
        const warp = n2(x * 0.007, z * 0.007) * 0.24 + n3(x * 0.028, z * 0.028) * 0.06;
        const d = Math.hypot(x, z) / (HALF * 0.86) + warp;
        const island = 1 - smoothstep(0.58, 1.0, d);
        const hills = fbm(x * 0.014, z * 0.014, 5) * 0.5 + 0.5;
        const dir = (x * mx + z * mz) / HALF;
        const mMask = smoothstep(0.18, 0.62, dir + n2(x * 0.012 + 40, z * 0.012) * 0.22) * island;
        const ridge = 1 - Math.abs(n4(x * 0.022, z * 0.022));
        const ridged = ridge * ridge * (0.7 + 0.3 * fbm(x * 0.05, z * 0.05, 2));
        let h = island * (1.6 + hills * 7.5) + mMask * ridged * 30 - (1 - island) * 11;
        // Town plateau around the origin.
        const td = Math.hypot(x, z);
        const t = smoothstep(18, 46, td);
        h = lerp(2.6 + hills * 1.2, h, t);
        const idx = j * res + i;
        this.heights[idx] = h;
        this.mountain[idx] = mMask;
        this.forest[idx] = smoothstep(-0.15, 0.45, n3(x * 0.018 + 100, z * 0.018 - 50)) * (1 - mMask * 0.7);
      }
    }
  }

  private idx(i: number, j: number) {
    return Math.min(this.res - 1, Math.max(0, j)) * this.res + Math.min(this.res - 1, Math.max(0, i));
  }

  heightAt(x: number, z: number): number {
    const fx = x + HALF;
    const fz = z + HALF;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const h00 = this.heights[this.idx(i, j)];
    const h10 = this.heights[this.idx(i + 1, j)];
    const h01 = this.heights[this.idx(i, j + 1)];
    const h11 = this.heights[this.idx(i + 1, j + 1)];
    return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
  }

  sample(arr: Float32Array, x: number, z: number): number {
    return arr[this.idx(Math.round(x + HALF), Math.round(z + HALF))];
  }

  slopeAt(x: number, z: number): number {
    const e = 1;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  }

  /** Walkability/cost grid used by the pathfinder. 0 = blocked. */
  buildGrid(): Uint8Array {
    const g = new Uint8Array(GRID * GRID);
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const x = -HALF + (i + 0.5) * CELL;
        const z = -HALF + (j + 0.5) * CELL;
        const h = this.heightAt(x, z);
        const s = this.slopeAt(x, z);
        let c = 0;
        if (h > WATER_LEVEL + 0.35 && s < 1.15 && h < 26) {
          c = 1 + Math.min(4, Math.floor(s * 3)) + (h < 1 ? 1 : 0);
        }
        g[j * GRID + i] = c;
      }
    }
    return g;
  }
}

export const toCell = (v: number) => Math.max(0, Math.min(GRID - 1, Math.floor((v + HALF) / CELL)));
export const cellCenter = (c: number) => -HALF + (c + 0.5) * CELL;
