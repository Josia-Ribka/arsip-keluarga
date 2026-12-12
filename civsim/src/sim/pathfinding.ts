import { GRID } from './data';
import { cellCenter, toCell } from './terrain';

/** A* over the walkability grid with a binary heap, octile distance and
 * line-of-sight string pulling. Returns a flat [x,z,...] array of waypoints. */
export class Pathfinder {
  private g: Float32Array;
  private f: Float32Array;
  private parent: Int32Array;
  private closed: Uint32Array;
  private openTag: Uint32Array;
  private stamp = 1;
  private heap: Int32Array;
  private heapSize = 0;

  constructor(public grid: Uint8Array) {
    const n = GRID * GRID;
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.closed = new Uint32Array(n);
    this.openTag = new Uint32Array(n);
    this.heap = new Int32Array(n);
  }

  walkable(i: number, j: number) {
    return i >= 0 && j >= 0 && i < GRID && j < GRID && this.grid[j * GRID + i] > 0;
  }

  walkableAt(x: number, z: number) {
    return this.walkable(toCell(x), toCell(z));
  }

  nearestWalkable(i: number, j: number, maxR = 12): [number, number] | null {
    if (this.walkable(i, j)) return [i, j];
    for (let r = 1; r <= maxR; r++) {
      let best: [number, number] | null = null;
      let bd = Infinity;
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          if (this.walkable(i + di, j + dj)) {
            const d = di * di + dj * dj;
            if (d < bd) { bd = d; best = [i + di, j + dj]; }
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  private push(n: number) {
    const h = this.heap;
    let i = this.heapSize++;
    h[i] = n;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[h[p]] <= this.f[h[i]]) break;
      [h[p], h[i]] = [h[i], h[p]];
      i = p;
    }
  }

  private pop(): number {
    const h = this.heap;
    const top = h[0];
    const last = h[--this.heapSize];
    if (this.heapSize > 0) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.heapSize && this.f[h[l]] < this.f[h[m]]) m = l;
        if (r < this.heapSize && this.f[h[r]] < this.f[h[m]]) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i], h[m]];
        i = m;
      }
    }
    return top;
  }

  lineOfSight(i0: number, j0: number, i1: number, j1: number): boolean {
    const dx = Math.abs(i1 - i0), dy = Math.abs(j1 - j0);
    const sx = i0 < i1 ? 1 : -1, sy = j0 < j1 ? 1 : -1;
    let err = dx - dy;
    let i = i0, j = j0;
    const base = this.grid[j0 * GRID + i0] || 1;
    for (;;) {
      const c = this.grid[j * GRID + i];
      if (c === 0 || c > base + 2) return false;
      if (i === i1 && j === j1) return true;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; i += sx; }
      if (e2 < dx) { err += dx; j += sy; }
      // Guard against cutting blocked corners.
      if (this.grid[j * GRID + i] === 0) return false;
    }
  }

  find(sx: number, sz: number, tx: number, tz: number, maxExpand = 9000): number[] | null {
    const s0 = this.nearestWalkable(toCell(sx), toCell(sz), 6);
    const t0 = this.nearestWalkable(toCell(tx), toCell(tz), 10);
    if (!s0 || !t0) return null;
    const [si, sj] = s0;
    const [ti, tj] = t0;
    const start = sj * GRID + si;
    const goal = tj * GRID + ti;
    if (start === goal) return [tx, tz];
    this.stamp++;
    const st = this.stamp;
    this.heapSize = 0;
    const hfn = (i: number, j: number) => {
      const dx = Math.abs(i - ti), dy = Math.abs(j - tj);
      return (dx + dy) + (Math.SQRT2 - 2) * Math.min(dx, dy);
    };
    this.g[start] = 0;
    this.f[start] = hfn(si, sj);
    this.parent[start] = -1;
    this.openTag[start] = st;
    this.push(start);
    let expanded = 0;
    let found = false;
    while (this.heapSize > 0) {
      const cur = this.pop();
      if (this.closed[cur] === st) continue;
      this.closed[cur] = st;
      if (cur === goal) { found = true; break; }
      if (++expanded > maxExpand) break;
      const ci = cur % GRID, cj = (cur / GRID) | 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) continue;
          const n = nj * GRID + ni;
          const cost = this.grid[n];
          if (!cost || this.closed[n] === st) continue;
          if (di && dj && (!this.grid[cj * GRID + ni] || !this.grid[nj * GRID + ci])) continue;
          const step = (di && dj ? Math.SQRT2 : 1) * cost;
          const ng = this.g[cur] + step;
          if (this.openTag[n] !== st || ng < this.g[n]) {
            this.openTag[n] = st;
            this.g[n] = ng;
            this.f[n] = ng + hfn(ni, nj);
            this.parent[n] = cur;
            this.push(n);
          }
        }
      }
    }
    if (!found) return null;
    const cells: number[] = [];
    for (let c = goal; c !== -1; c = this.parent[c]) cells.push(c);
    cells.reverse();
    // String pulling.
    const pts: number[] = [];
    let anchor = 0;
    for (let k = 1; k < cells.length; k++) {
      const a = cells[anchor];
      const b = cells[k];
      if (!this.lineOfSight(a % GRID, (a / GRID) | 0, b % GRID, (b / GRID) | 0)) {
        const p = cells[k - 1];
        pts.push(cellCenter(p % GRID), cellCenter((p / GRID) | 0));
        anchor = k - 1;
      }
    }
    pts.push(tx, tz);
    return pts;
  }
}
