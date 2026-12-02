// Nonogram solver for make.fun — nonogram-solver-01-run-20261202.
//
// "Build the best nonogram solver, 2 December 2026" ($150, 50 winners).
// One program, main.ts at the repository root, Node 22: it reads every
// instance of a set from /input/<id>/puzzle.txt and writes its answer as
// /output/<id>/solution.txt ('#' filled, '.' empty, one line a row).
// A set holds 10 puzzles of mixed sizes (15-25, 20-30, 40-50, 60-70 a
// side); the whole set must answer inside a 60 s wall budget on 1 CPU,
// so all work is budgeted by counted work units, never by the clock,
// and every run is deterministic: same input, same output.
//
// Method: exact line solving by forward/backward feasibility DP, run to a
// fixed point over rows and columns; then probing (every unknown cell
// tried both ways, contradictions ruled out); then depth-first search
// that settles each node by probing and branches on the first unknown
// cell of the most constrained line — or over every placement of a line
// with only a handful of placements, most likely first. Any grid that
// satisfies every clue earns its points, so the search stops at the first
// fully consistent grid it finds.
//
// Written from scratch for this bounty. The line-solving DP is the
// standard forward/backward feasibility construction; the probing and the
// placement-branching search on top of it are this entry's own design.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const UNKNOWN = 0;
export const FILLED = 1;
export const EMPTY = 2;

export interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

/** Parse puzzle.txt: "W H", then one clue line per row, then per column. "0" means no blocks. */
export function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const parts = lines[0]!.trim().split(/\s+/);
  const width = Number(parts[0]);
  const height = Number(parts[1]);
  const clue = (l: string): number[] => {
    const t = l.trim();
    return t === '0' || t === '' ? [] : t.split(/\s+/).map(Number);
  };
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

/** solution.txt for a grid: '#' filled, '.' anything else, newline after each row. */
export function gridText(puzzle: Puzzle, grid: Int8Array): string {
  const out: string[] = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

/** The block lengths of one line of cells. */
export function lineClue(cells: ArrayLike<number>): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

/** Whether a fully decided grid satisfies every row and column clue. */
export function verify(puzzle: Puzzle, grid: Int8Array): boolean {
  const { width: W, height: H } = puzzle;
  const same = (a: number[], b: number[]): boolean =>
    a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), puzzle.rows[y]!)) return false;
  }
  for (let x = 0; x < W; x++) {
    const col: number[] = [];
    for (let y = 0; y < H; y++) col.push(grid[y * W + x]!);
    if (!same(lineClue(col), puzzle.cols[x]!)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Exact line solving
// ---------------------------------------------------------------------------

/**
 * Solve one line exactly: `line` (UNKNOWN/FILLED/EMPTY) against `clue`.
 * Writes every cell all consistent placements agree on into `out` and
 * returns true; returns false when no placement fits (contradiction).
 *
 * Forward table fwd[j][i]: the first j blocks fit in the first i cells.
 * Backward table bwd[j][i]: blocks j..k-1 fit in cells i..L-1. A cell can
 * be empty when some split of the blocks leaves it out, and filled when
 * some block covers it with both sides feasible. Both tables are O(k*L).
 */
export function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  // Prefix counts so "no filled / no empty in [a, b)" is O(1).
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b]! - emptyBefore[a]! === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b]! - filledBefore[a]! === 0;

  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }

  // A cell can be empty when the blocks split around it; filled when a
  // block covers it with both sides feasible. A known cell keeps its value.
  const canEmpty = new Uint8Array(L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  const fillMark = new Int32Array(L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left =
        j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right =
        j === k - 1
          ? bwd[k * W2 + e] === 1
          : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]!++;
      fillMark[e]!--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c]!;
    const canFill = run > 0 && line[c] !== EMPTY;
    const empty = canEmpty[c] === 1;
    if (!canFill && !empty) return false;
    out[c] = canFill && empty ? UNKNOWN : canFill ? FILLED : EMPTY;
  }
  return true;
}

/**
 * Count the placements of `line` against `clue`, capped at `cap + 1`
 * (a count above cap is reported as cap + 1, so callers can tell "many"
 * from "few" without enumerating). Same recurrence as solveLine's
 * forward table, but counting: cell i-1 empty, or block j-1 ends at i-1.
 */
export function countPlacements(line: Int8Array, clue: number[], cap: number): number {
  const L = line.length;
  const k = clue.length;
  const filledBefore = new Int32Array(L + 1);
  const emptyBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b]! - emptyBefore[a]! === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b]! - filledBefore[a]! === 0;
  const W = L + 1;
  const cnt = new Float64Array((k + 1) * W);
  for (let i = 0; i <= L; i++) cnt[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let n = 0;
      if (cnt[j * W + i - 1]! > 0 && line[i - 1] !== FILLED) n += cnt[j * W + i - 1]!;
      const s = i - len;
      if (s >= 0 && noEmpty(s, i)) {
        if (j === 1) n += cnt[s]!;
        else if (s >= 1 && line[s - 1] !== FILLED) n += cnt[(j - 1) * W + s - 1]!;
      }
      cnt[j * W + i] = Math.min(n, cap + 1);
    }
  }
  return Math.min(cnt[k * W + L]!, cap + 1);
}

/**
 * Enumerate the placements of `line` against `clue` (at most `cap` of
 * them) as arrays of cell values. A placement is built block by block
 * from the left, each block's start restricted to starts the feasibility
 * tables allow, so enumeration never wanders into dead ends.
 */
export function enumeratePlacements(
  line: Int8Array,
  clue: number[],
  cap: number,
): Int8Array[] {
  const L = line.length;
  const k = clue.length;
  const out: Int8Array[] = [];
  const cur = new Int8Array(L).fill(EMPTY);
  // Copy known filled cells in; the recursion only chooses block starts.
  const place = (j: number, from: number): void => {
    if (out.length >= cap) return;
    // The cell just before `from` is the previous block's separator: a
    // filled cell there can never be covered, so this branch is dead.
    if (j > 0 && line[from - 1] === FILLED) return;
    if (j === k) {
      // No blocks left: the rest must hold no filled cell.
      for (let i = from; i < L; i++) if (line[i] === FILLED) return;
      out.push(cur.slice());
      return;
    }
    const len = clue[j]!;
    // Minimum room the remaining blocks need after this one.
    let rest = 0;
    for (let t = j + 1; t < k; t++) rest += clue[t]! + 1;
    for (let s = from; s + len + rest <= L; s++) {
      // Cells between `from` and the block start stay empty, so a filled
      // cell there kills this start — and every later start too, since
      // the cell would stay uncovered.
      let gapFilled = false;
      for (let i = from; i < s; i++) if (line[i] === FILLED) gapFilled = true;
      if (gapFilled) return;
      // The block itself may not cover a known-empty cell.
      let ok = true;
      for (let i = s; i < s + len; i++) if (line[i] === EMPTY) ok = false;
      if (!ok) {
        // A filled cell at s would be left uncovered by every later
        // start, so there is nothing more to try from here.
        if (line[s] === FILLED) return;
        continue;
      }
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      place(j + 1, s + len + 1);
      for (let i = s; i < s + len; i++) cur[i] = EMPTY;
      if (out.length >= cap) return;
      // A filled cell at the start is covered by this block; any later
      // start would leave it uncovered.
      if (line[s] === FILLED) return;
    }
  };
  place(0, 0);
  return out;
}

// ---------------------------------------------------------------------------
// Propagation to a fixed point
// ---------------------------------------------------------------------------

export type PropStatus = 'solved' | 'stuck' | 'contradiction';

export interface PropResult {
  status: PropStatus;
  work: number;
}

/**
 * Line-solve every dirty row and column until nothing changes. `work`
 * counts the line solves spent, so callers can budget by work, not time.
 * Dirty sets are optional: pass them to re-propagate only the lines a
 * trial touched. A grid with no unknown cell left is solved only when
 * every clue still holds.
 */
export function propagate(
  puzzle: Puzzle,
  grid: Int8Array,
  budget: number,
  dirtyRows?: Uint8Array,
  dirtyCols?: Uint8Array,
): PropResult {
  const { width: W, height: H } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x]!;
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf, puzzle.rows[y]!, rowOut)) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x]!;
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x]!;
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf, puzzle.cols[x]!, colOut)) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y]!;
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction', work };
}

// ---------------------------------------------------------------------------
// Probing
// ---------------------------------------------------------------------------

/** Line-solve a copy of `grid` with one cell set, touching only that cell's row and column first. */
function trial(
  puzzle: Puzzle,
  grid: Int8Array,
  cell: number,
  value: number,
  budget: number,
): { grid: Int8Array; status: PropStatus; work: number } {
  const { width: W, height: H } = puzzle;
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[Math.floor(cell / W)] = 1;
  dc[cell % W] = 1;
  const r = propagate(puzzle, g, budget, dr, dc);
  return { grid: g, status: r.status, work: r.work };
}

export interface ProbeResult {
  status: PropStatus;
  work: number;
}

/**
 * Probing on `grid` (changed in place): after propagation stalls, try
 * every unknown cell both ways, most constrained lines first. A value
 * that contradicts is ruled out and the other value is set (taking the
 * whole trial grid with it, since every cell the trial settled follows
 * from the value); cells both trials agree on are set too. Passes repeat
 * until a full pass moves nothing. Trials are cheap when they change
 * little (propagation only re-solves the lines they touch) and dear
 * exactly when they deduce a lot, so the whole probe stops at `budget`
 * work and the search below takes over past it. `dirtyRows` / `dirtyCols`
 * seed the first propagation (a child node only re-solves the lines its
 * branch touched).
 */
export function probe(
  puzzle: Puzzle,
  grid: Int8Array,
  budget: number,
  dirtyRows?: Uint8Array,
  dirtyCols?: Uint8Array,
): ProbeResult {
  const { width: W, height: H } = puzzle;
  let work = 0;
  const first = propagate(puzzle, grid, budget, dirtyRows, dirtyCols);
  work += first.work;
  if (first.status !== 'stuck') return { status: first.status, work };
  // Most constrained lines first: fewest unknown cells.
  const lineUnknown = (isRow: boolean, i: number): number => {
    let n = 0;
    if (isRow) {
      for (let x = 0; x < W; x++) if (grid[i * W + x] === UNKNOWN) n++;
    } else {
      for (let y = 0; y < H; y++) if (grid[y * W + i] === UNKNOWN) n++;
    }
    return n;
  };
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    // Candidate cells: unknowns of every line, most constrained first.
    const scored: { n: number; isRow: boolean; i: number }[] = [];
    for (let y = 0; y < H; y++) {
      const n = lineUnknown(true, y);
      if (n > 0) scored.push({ n, isRow: true, i: y });
    }
    for (let x = 0; x < W; x++) {
      const n = lineUnknown(false, x);
      if (n > 0) scored.push({ n, isRow: false, i: x });
    }
    scored.sort((a, b) => a.n - b.n);
    const cells: number[] = [];
    const seen = new Uint8Array(grid.length);
    for (const s of scored) {
      if (s.isRow) {
        for (let x = 0; x < W; x++) {
          const c = s.i * W + x;
          if (grid[c] === UNKNOWN && !seen[c]) {
            seen[c] = 1;
            cells.push(c);
          }
        }
      } else {
        for (let y = 0; y < H; y++) {
          const c = y * W + s.i;
          if (grid[c] === UNKNOWN && !seen[c]) {
            seen[c] = 1;
            cells.push(c);
          }
        }
      }
    }
    for (const cell of cells) {
      if (grid[cell] !== UNKNOWN) continue;
      if (work > budget) return { status: 'stuck', work };
      const a = trial(puzzle, grid, cell, FILLED, budget - work);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(a.grid);
        return { status: 'solved', work };
      }
      const b = trial(puzzle, grid, cell, EMPTY, budget - work);
      work += b.work;
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return { status: 'solved', work };
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') {
        return { status: 'contradiction', work };
      }
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else if (a.status === 'stuck' && b.status === 'stuck') {
        // Cells both trials agree on follow from the cell either way.
        let any = false;
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            any = true;
          }
        }
        if (any) {
          changed = true;
          const r = propagate(puzzle, grid, budget - work);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work };
        }
      }
      if (work > budget) return { status: 'stuck', work };
    }
    if (!changed) break;
  }
  return { status: 'stuck', work };
}

// ---------------------------------------------------------------------------
// Depth-first search over line placements
// ---------------------------------------------------------------------------

export interface SearchState {
  nodes: number;
  work: number;
  budget: number;
}

/**
 * Pick the branching line: among rows and columns with at most
 * `maxUnknowns` unknown cells, the one with the fewest placements
 * (counted exactly, capped). Lines with more unknowns are skipped: their
 * placement counts are astronomic and counting them wastes the budget.
 */
function pickBranchLine(
  puzzle: Puzzle,
  grid: Int8Array,
  cap: number,
  maxUnknowns: number,
): { isRow: boolean; index: number; count: number; line: Int8Array } | null {
  const { width: W, height: H } = puzzle;
  let best: { isRow: boolean; index: number; count: number; line: Int8Array } | null = null;
  const rowBuf = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const consider = (
    isRow: boolean,
    index: number,
    buf: Int8Array,
    unknown: number,
    clue: number[],
  ): { isRow: boolean; index: number; count: number; line: Int8Array } | null => {
    if (unknown === 0 || unknown > maxUnknowns) return null;
    const count = countPlacements(buf, clue, cap);
    if (count === 0) return { isRow, index, count: 0, line: buf.slice() };
    if (best === null || count < best.count) return { isRow, index, count, line: buf.slice() };
    return null;
  };
  for (let y = 0; y < H; y++) {
    let unknown = 0;
    for (let x = 0; x < W; x++) {
      rowBuf[x] = grid[y * W + x]!;
      if (rowBuf[x] === UNKNOWN) unknown++;
    }
    const hit = consider(true, y, rowBuf, unknown, puzzle.rows[y]!);
    if (hit !== null) {
      if (hit.count === 0) return hit;
      best = hit;
      if (best.count <= 1) return best;
    }
  }
  for (let x = 0; x < W; x++) {
    let unknown = 0;
    for (let y = 0; y < H; y++) {
      colBuf[y] = grid[y * W + x]!;
      if (colBuf[y] === UNKNOWN) unknown++;
    }
    const hit = consider(false, x, colBuf, unknown, puzzle.cols[x]!);
    if (hit !== null) {
      if (hit.count === 0) return hit;
      best = hit;
      if (best.count <= 1) return best;
    }
  }
  return best;
}

/** The first unknown cell of the line with the fewest unknown cells. */
function fallbackCell(puzzle: Puzzle, grid: Int8Array): number {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

/** Order placements by majority agreement: placements closest to the
 * per-cell majority first, so the search tries the most likely line first. */
function orderPlacements(placements: Int8Array[]): Int8Array[] {
  if (placements.length <= 1) return placements;
  const L = placements[0]!.length;
  const fillCount = new Int32Array(L);
  for (const p of placements) {
    for (let i = 0; i < L; i++) if (p[i] === FILLED) fillCount[i]!++;
  }
  const n = placements.length;
  const scored = placements.map((p) => {
    let s = 0;
    for (let i = 0; i < L; i++) s += p[i] === FILLED ? fillCount[i]! : n - fillCount[i]!;
    return { p, s };
  });
  scored.sort((a, b) => b.s - a.s);
  return scored.map((x) => x.p);
}

/**
 * Depth-first search for one solution. Each node settles by probing
 * (propagation, then trying every unknown cell both ways), then branches
 * on the first unknown cell of the most constrained line, filled first.
 * Stops at the first fully consistent grid. `state.budget` caps the
 * counted work — each node's probe gets at most a share of what is left,
 * so one probe can never eat the whole budget — and when it runs out the
 * search gives up and the caller falls back to the partial grid.
 * Deterministic: fixed branch order, no randomness, no clock.
 * `dirtyRows` / `dirtyCols` seed the node's first propagation with the
 * lines its parent's branch touched.
 */
export function search(
  puzzle: Puzzle,
  grid: Int8Array,
  state: SearchState,
  nodeBudget: number,
  dirtyRows?: Uint8Array,
  dirtyCols?: Uint8Array,
): Int8Array | null {
  if (state.nodes >= nodeBudget || state.work >= state.budget) return null;
  state.nodes++;
  // One probe never takes more than a tenth of the remaining budget (and
  // at least 2,000 work, so a small puzzle's probe is never starved).
  const probeCap = Math.max(2000, Math.floor((state.budget - state.work) / 10));
  const pr = probe(puzzle, grid, Math.min(probeCap, state.budget - state.work), dirtyRows, dirtyCols);
  state.work += pr.work;
  if (pr.status === 'solved') return grid;
  if (pr.status === 'contradiction' || state.work >= state.budget) return null;
  const { width: W, height: H } = puzzle;
  // A line with only a handful of placements is a far stronger branch
  // than one cell: try every placement, most likely first.
  const branchLine = pickBranchLine(puzzle, grid, 4, 12);
  if (branchLine !== null && branchLine.count > 0 && branchLine.count <= 4) {
    const clue = branchLine.isRow ? puzzle.rows[branchLine.index]! : puzzle.cols[branchLine.index]!;
    const placements = orderPlacements(enumeratePlacements(branchLine.line, clue, 4));
    for (const p of placements) {
      const g = grid.slice();
      const dr = new Uint8Array(H);
      const dc = new Uint8Array(W);
      if (branchLine.isRow) {
        for (let x = 0; x < W; x++) g[branchLine.index * W + x] = p[x]!;
        dc.fill(1);
      } else {
        for (let y = 0; y < H; y++) g[y * W + branchLine.index] = p[y]!;
        dr.fill(1);
      }
      const found = search(puzzle, g, state, nodeBudget, dr, dc);
      if (found !== null) return found;
      if (state.nodes >= nodeBudget || state.work >= state.budget) return null;
    }
    return null;
  }
  if (branchLine !== null && branchLine.count === 0) return null;
  const cell = fallbackCell(puzzle, grid);
  if (cell < 0) return null;
  for (const value of [FILLED, EMPTY]) {
    const g = grid.slice();
    g[cell] = value;
    const dr = new Uint8Array(H);
    const dc = new Uint8Array(W);
    dr[Math.floor(cell / W)] = 1;
    dc[cell % W] = 1;
    const found = search(puzzle, g, state, nodeBudget, dr, dc);
    if (found !== null) return found;
    if (state.nodes >= nodeBudget || state.work >= state.budget) return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Per-puzzle driver and the set runner
// ---------------------------------------------------------------------------

export interface PuzzleResult {
  solved: boolean;
  work: number;
  nodes: number;
  probed: boolean;
  searched: boolean;
}

/**
 * Solve one puzzle: propagate, then search — the search settles each node
 * by probing, so no separate probe pass is needed. The work budget scales
 * with the puzzle's size so a big puzzle gets more room than a small one,
 * and the node budget caps the search tree. Returns the best grid found
 * (a solved one when one was found) and what it cost.
 */
export function solvePuzzle(puzzle: Puzzle, workBudget: number, nodeBudget: number): {
  grid: Int8Array;
  result: PuzzleResult;
} {
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const result: PuzzleResult = { solved: false, work: 0, nodes: 0, probed: false, searched: false };
  const first = propagate(puzzle, grid, workBudget);
  result.work += first.work;
  if (first.status === 'solved') {
    result.solved = true;
    return { grid, result };
  }
  if (first.status === 'contradiction') return { grid, result };
  result.searched = true;
  result.probed = true;
  const state: SearchState = { nodes: 0, work: result.work, budget: workBudget };
  const found = search(puzzle, grid, state, nodeBudget);
  result.nodes = state.nodes;
  result.work = state.work;
  if (found !== null) {
    result.solved = true;
    return { grid: found, result };
  }
  return { grid, result };
}

/** Run the whole set: read every instance, solve it, write its answer. */
function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(inputDir).sort();
  // Work budgets by puzzle size (counted line solves, never the clock).
  // Small puzzles need almost nothing; mid-size ones need room for a
  // probing search (the practice set's hardest mid-size puzzle takes
  // ~70k work); the 60-70 puzzles resist every method tried, so theirs
  // is capped hard — a runaway there must never eat the set's 60 s wall.
  // Worst case whole-set work is ~580k, about 15 s on this machine.
  const budgetFor = (cells: number): { work: number; nodes: number } => {
    if (cells < 1000) return { work: 30_000, nodes: 2000 };
    if (cells < 2500) return { work: 150_000, nodes: 5000 };
    return { work: 40_000, nodes: 1000 };
  };
  for (const id of ids) {
    const text = readFileSync(join(inputDir, id, 'puzzle.txt'), 'utf8');
    const puzzle = readPuzzle(text);
    const { work, nodes } = budgetFor(puzzle.width * puzzle.height);
    const { grid, result } = solvePuzzle(puzzle, work, nodes);
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), gridText(puzzle, grid));
    // A line a puzzle on stderr: progress the grader can see, nothing
    // that changes the answer.
    console.error(
      `${id} ${puzzle.width}x${puzzle.height} solved=${result.solved} ` +
        `work=${result.work} nodes=${result.nodes} probed=${result.probed} searched=${result.searched}`,
    );
  }
}

// Run only when this file is the entry point (not when imported by a test).
if (process.argv[1]?.endsWith('main.ts')) main();

