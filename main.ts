// Rubik's Cube solver — Kociemba two-phase, written from scratch for
// rubiks-cube-solver-01-run-20261129 (make.fun, program/v1).
//
// Approach: cubie model (cp/co/ep/eo) with coordinate move tables and
// BFS pruning tables built deterministically at startup, then a
// node-budgeted iterative-deepening search: phase 1 reaches the subgroup
// G1 (corners/edges oriented, middle-slice edges in the slice), phase 2
// finishes inside G1. Total lengths are tried ascending, so the first
// solution found at a given total length is kept and shorter lengths are
// then attempted with fresh fixed node budgets. No clock, no randomness:
// identical input always yields identical output.
//
// Run: node /bot/main.ts ; reads MAKEFUN_INPUT_DIR (default /input),
// writes MAKEFUN_OUTPUT_DIR (default /output), one solution.txt per id.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const MOVE_NAME = [];
for (let m = 0; m < 18; m++) MOVE_NAME.push(FACES[(m / 3) | 0] + ['', '2', "'"][m % 3]);
// G1 moves (phase 2): U U2 U' D D2 D' R2 F2 L2 B2
const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U R F D L B
const INV_MOVE = [2, 1, 0, 5, 4, 3, 8, 7, 6, 11, 10, 9, 14, 13, 12, 17, 16, 15];

// ---- Face-turn definitions (the kit's cube.mjs BASIC tables: U R F D L B) ----
const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Compose the 18 quarter/half/counter moves from the six face turns.
// Move m = face (m/3|0), applied (m%3)+1 quarter turns. Stored as
// newCp[i] = cp[CP_PERM[m][i]], newCo[i] = (co[CP_PERM[m][i]] + CO_ADD[m][i]) % 3,
// and the same pattern for edges.
const CP_PERM = [];
const CO_ADD = [];
const EP_PERM = [];
const EO_ADD = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    const cp = [0, 1, 2, 3, 4, 5, 6, 7];
    const co = [0, 0, 0, 0, 0, 0, 0, 0];
    const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let k = 0; k <= p; k++) {
      const ncp = new Array(8);
      const nco = new Array(8);
      const nep = new Array(12);
      const neo = new Array(12);
      for (let i = 0; i < 8; i++) {
        ncp[i] = cp[BASIC_CP[f][i]];
        nco[i] = (co[BASIC_CP[f][i]] + BASIC_CO[f][i]) % 3;
      }
      for (let i = 0; i < 12; i++) {
        nep[i] = ep[BASIC_EP[f][i]];
        neo[i] = (eo[BASIC_EP[f][i]] + BASIC_EO[f][i]) % 2;
      }
      for (let i = 0; i < 8; i++) { cp[i] = ncp[i]; co[i] = nco[i]; }
      for (let i = 0; i < 12; i++) { ep[i] = nep[i]; eo[i] = neo[i]; }
    }
    CP_PERM.push(cp);
    CO_ADD.push(co);
    EP_PERM.push(ep);
    EO_ADD.push(eo);
  }
}

// Apply move m to cubie arrays in place.
function applyMove(cp, co, ep, eo, m) {
  const cpp = CP_PERM[m];
  const coa = CO_ADD[m];
  const epp = EP_PERM[m];
  const eoa = EO_ADD[m];
  const ncp = new Array(8);
  const nco = new Array(8);
  const nep = new Array(12);
  const neo = new Array(12);
  for (let i = 0; i < 8; i++) {
    ncp[i] = cp[cpp[i]];
    nco[i] = (co[cpp[i]] + coa[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    nep[i] = ep[epp[i]];
    neo[i] = (eo[epp[i]] + eoa[i]) % 2;
  }
  for (let i = 0; i < 8; i++) { cp[i] = ncp[i]; co[i] = nco[i]; }
  for (let i = 0; i < 12; i++) { ep[i] = nep[i]; eo[i] = neo[i]; }
}

// ---- small combinatorics ----
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 12; k++) BINOM[n].push(k > n ? 0 : FACT[n] / (FACT[k] * FACT[n - k]));
}

// ---- coordinate encode / decode ----
// twist: base-3 digits of co[0..6]; flip: bits of eo[0..10];
// slice: colex rank of the 4 positions holding slice edges (ep >= 8);
// corner perm / U-D edge perm / slice perm: Lehmer (factorial) codes.
function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}
function decodeTwist(t, co) {
  let s = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    s += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (s % 3)) % 3;
}
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}
function decodeFlip(f, eo) {
  let s = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    s += eo[i];
    f = (f / 2) | 0;
  }
  eo[11] = s % 2;
}
function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  let s = 0;
  for (let j = 0; j < 4; j++) s += BINOM[pos[j]][j + 1];
  // Rank so the solved arrangement (slice edges in the slice slots) is 0.
  return 494 - s;
}
function decodeSlice(s, ep) {
  s = 494 - s;
  const pos = [0, 0, 0, 0];
  for (let j = 3; j >= 0; j--) {
    let p = j;
    while (BINOM[p + 1][j + 1] <= s) p++;
    pos[j] = p;
    s -= BINOM[p][j + 1];
  }
  let a = 0;
  let b = 8;
  let k = 0;
  for (let i = 0; i < 12; i++) {
    if (k < 4 && pos[k] === i) { ep[i] = b++; k++; }
    else ep[i] = a++;
  }
}
function permIndexOf(arr, n) {
  // Lehmer code of arr[0..n-1] (a permutation of 0..n-1).
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    idx = idx * (n - i) + c;
  }
  return idx;
}
function decodePerm(idx, n, out) {
  const pool = [];
  for (let i = 0; i < n; i++) pool.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx -= d * f;
    out[i] = pool.splice(d, 1)[0];
  }
}
function cornerPermOf(cp) {
  return permIndexOf(cp, 8);
}
function edgePermOf(ep) {
  // permutation of the 8 U/D edges over slots 0..7.
  return permIndexOf(ep.slice(0, 8), 8);
}
function slicePermOf(ep) {
  const a = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8];
  return permIndexOf(a, 4);
}

// ---- coordinate move tables (built once, deterministically) ----
const TWIST_MV = [];
const FLIP_MV = [];
const SLICE_MV = [];
const CP_MV = [];
const EP_MV = []; // phase-2 moves only (indexed by G1_MOVES position)
const SP_MV = [];
{
  const co = new Array(8);
  const eo = new Array(12);
  const ep = new Array(12);
  const cp = new Array(8);
  for (let m = 0; m < 18; m++) {
    const tw = new Int16Array(2187);
    for (let t = 0; t < 2187; t++) {
      decodeTwist(t, co);
      for (let i = 0; i < 8; i++) cp[i] = i;
      for (let i = 0; i < 12; i++) { ep[i] = i; eo[i] = 0; }
      applyMove(cp, co, ep, eo, m);
      tw[t] = twistOf(co);
    }
    TWIST_MV.push(tw);
    const fl = new Int16Array(2048);
    for (let f = 0; f < 2048; f++) {
      decodeFlip(f, eo);
      for (let i = 0; i < 12; i++) ep[i] = i;
      for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
      applyMove(cp, co, ep, eo, m);
      fl[f] = flipOf(eo);
    }
    FLIP_MV.push(fl);
    const sl = new Int16Array(495);
    for (let s = 0; s < 495; s++) {
      decodeSlice(s, ep);
      for (let i = 0; i < 8; i++) cp[i] = i;
      for (let i = 0; i < 8; i++) co[i] = 0;
      for (let i = 0; i < 12; i++) eo[i] = 0;
      applyMove(cp, co, ep, eo, m);
      sl[s] = sliceOf(ep);
    }
    SLICE_MV.push(sl);
    const cpm = new Int32Array(40320);
    const tmp = new Array(8);
    for (let c = 0; c < 40320; c++) {
      decodePerm(c, 8, tmp);
      for (let i = 0; i < 8; i++) { cp[i] = tmp[i]; co[i] = 0; }
      applyMove(cp, co, ep, eo, m);
      cpm[c] = cornerPermOf(cp);
    }
    CP_MV.push(cpm);
  }
  // Phase-2 move tables (G1 moves only): U/D edge perm and slice perm.
  for (let g = 0; g < G1_MOVES.length; g++) {
    const m = G1_MOVES[g];
    const epm = new Int32Array(40320);
    const tmp = new Array(8);
    for (let e = 0; e < 40320; e++) {
      decodePerm(e, 8, tmp);
      for (let i = 0; i < 8; i++) ep[i] = tmp[i];
      for (let i = 0; i < 4; i++) ep[8 + i] = 8 + i;
      for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
      for (let i = 0; i < 12; i++) eo[i] = 0;
      applyMove(cp, co, ep, eo, m);
      epm[e] = edgePermOf(ep);
    }
    EP_MV.push(epm);
    const spm = new Int16Array(24);
    for (let s = 0; s < 24; s++) {
      decodePerm(s, 4, tmp);
      for (let i = 0; i < 8; i++) ep[i] = i;
      for (let i = 0; i < 4; i++) ep[8 + i] = 8 + tmp[i];
      for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
      for (let i = 0; i < 12; i++) eo[i] = 0;
      applyMove(cp, co, ep, eo, m);
      spm[s] = slicePermOf(ep);
    }
    SP_MV.push(spm);
  }
}

// ---- pruning tables (BFS from solved, deterministic) ----
function bfs(size, nMoves, step) {
  const dist = new Int8Array(size);
  dist.fill(-1);
  const q = new Int32Array(size);
  dist[0] = 0;
  q[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const s = q[head++];
    const nd = dist[s] + 1;
    for (let m = 0; m < nMoves; m++) {
      const ns = step(s, m);
      if (dist[ns] < 0) {
        dist[ns] = nd;
        q[tail++] = ns;
      }
    }
  }
  return dist;
}
// (twist, slice) — index twist*495+slice
let _s = -1;
let _a = 0;
let _b = 0;
const PRUN_ST = bfs(2187 * 495, 18, (s, m) => {
  if (s !== _s) { _s = s; _a = (s / 495) | 0; _b = s % 495; }
  return TWIST_MV[m][_a] * 495 + SLICE_MV[m][_b];
});
// (flip, slice) — index flip*495+slice
_s = -1;
const PRUN_SF = bfs(2048 * 495, 18, (s, m) => {
  if (s !== _s) { _s = s; _a = (s / 495) | 0; _b = s % 495; }
  return FLIP_MV[m][_a] * 495 + SLICE_MV[m][_b];
});
// (corner perm, slice perm) in G1 — index cp*24+sp
_s = -1;
const PRUN_SC = bfs(40320 * 24, G1_MOVES.length, (s, g) => {
  if (s !== _s) { _s = s; _a = (s / 24) | 0; _b = s % 24; }
  return CP_MV[G1_MOVES[g]][_a] * 24 + SP_MV[g][_b];
});
// (U/D edge perm, slice perm) in G1 — index ep*24+sp
_s = -1;
const PRUN_SE = bfs(40320 * 24, G1_MOVES.length, (s, g) => {
  if (s !== _s) { _s = s; _a = (s / 24) | 0; _b = s % 24; }
  return EP_MV[g][_a] * 24 + SP_MV[g][_b];
});

// ---- search ----
// Node budgets are fixed counts (never the clock), so runs are deterministic.
const QUICK_BUDGET = 1500000; // nodes per total-length attempt, first pass
const IMPROVE_BUDGET = 5000000; // nodes per total-length attempt, shortening pass
let P2_ATTEMPT_BUDGET = 400000; // nodes cap for one phase-2 attempt
// Escalation (second pass, only for cubes still long): a shared deterministic
// node cap across the whole run, so total time stays bounded.
const ESC_BUDGET = 15000000; // nodes per total-length attempt while escalating
const ESC_P2_BUDGET = 1500000;
const ESC_NODE_CAP = 30000000; // nodes shared by all escalations in one run
let escNodesUsed = 0;
let lastLb = 0; // lower bound of the cube most recently solved

let nodes = 0;
let nodeLimit = 0;
let aborted = false;
let p2cut = false; // current phase-2 attempt exceeded its own node cap
let foundLen = -1;
const path = new Array(24).fill(0);

// Per-cube start state (set by solveCube before each search).
let startCp = [];
let startCo = [];
let startEp = [];
let startEo = [];
let startTw = 0;
let startFl = 0;
let startSl = 0;

const _cp = new Array(8);
const _co = new Array(8);
const _ep = new Array(12);
const _eo = new Array(12);

// Phase-2 coordinates of the cube reached by path[0..d1).
function phase2Coords(d1) {
  for (let i = 0; i < 8; i++) { _cp[i] = startCp[i]; _co[i] = startCo[i]; }
  for (let i = 0; i < 12; i++) { _ep[i] = startEp[i]; _eo[i] = startEo[i]; }
  for (let k = 0; k < d1; k++) applyMove(_cp, _co, _ep, _eo, path[k]);
  return { cp: cornerPermOf(_cp), ep: edgePermOf(_ep), sp: slicePermOf(_ep) };
}

function dfs2(cpI, epI, spI, d1, d2, limit2, prevFace, attemptNodes0) {
  if (aborted || p2cut) return false;
  nodes++;
  if (nodes - attemptNodes0 > P2_ATTEMPT_BUDGET) {
    p2cut = true;
    return false;
  }
  if (nodes > nodeLimit) {
    aborted = true;
    return false;
  }
  const h = PRUN_SC[cpI * 24 + spI] > PRUN_SE[epI * 24 + spI]
    ? PRUN_SC[cpI * 24 + spI]
    : PRUN_SE[epI * 24 + spI];
  if (d2 + h > limit2) return false;
  if (cpI === 0 && epI === 0 && spI === 0) {
    foundLen = d1 + d2;
    return true;
  }
  if (d2 === limit2) return false;
  for (let g = 0; g < G1_MOVES.length; g++) {
    const m = G1_MOVES[g];
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && OPP[f] === prevFace && f < prevFace) continue;
    path[d1 + d2] = m;
    if (
      dfs2(
        CP_MV[m][cpI],
        EP_MV[g][epI],
        SP_MV[g][spI],
        d1,
        d2 + 1,
        limit2,
        f,
        attemptNodes0,
      )
    ) {
      return true;
    }
    if (aborted) return false;
  }
  return false;
}

function dfs1(tw, fl, sl, depth, d1max, totalT, prevFace) {
  if (aborted) return false;
  nodes++;
  if (nodes > nodeLimit) {
    aborted = true;
    return false;
  }
  const h1 = PRUN_ST[tw * 495 + sl] > PRUN_SF[fl * 495 + sl]
    ? PRUN_ST[tw * 495 + sl]
    : PRUN_SF[fl * 495 + sl];
  if (depth + h1 > d1max) return false;
  // Phase-2 is attempted only at exactly depth d1max: shorter phase-1
  // solutions were already tried by the caller's smaller-d1 iterations,
  // with a larger phase-2 limit there.
  if (depth === d1max) {
    if (tw === 0 && fl === 0 && sl === 0) {
      const c = phase2Coords(depth);
      const attempt0 = nodes;
      p2cut = false;
      if (dfs2(c.cp, c.ep, c.sp, depth, 0, totalT - depth, prevFace, attempt0)) return true;
      // A phase-2 attempt that hit its own node cap must not abort the
      // whole search; only the global limit aborts.
      p2cut = false;
      if (aborted) return false;
    }
    return false;
  }
  for (let m = 0; m < 18; m++) {
    const f = (m / 3) | 0;
    if (f === prevFace) continue;
    if (prevFace >= 0 && OPP[f] === prevFace && f < prevFace) continue;
    path[depth] = m;
    if (
      dfs1(TWIST_MV[m][tw], FLIP_MV[m][fl], SLICE_MV[m][sl], depth + 1, d1max, totalT, f)
    ) {
      return true;
    }
    if (aborted) return false;
  }
  return false;
}

// Search for a solution of total length <= totalT, trying phase-1
// depths ascending so phase-2 gets the largest limit first.
// Returns the move list or null. Uses a fresh fixed node budget.
function searchTotal(totalT, budget) {
  nodes = 0;
  nodeLimit = budget;
  aborted = false;
  foundLen = -1;
  const d1lim = totalT < 12 ? totalT : 12;
  for (let d1 = 0; d1 <= d1lim; d1++) {
    if (aborted) break;
    if (dfs1(startTw, startFl, startSl, 0, d1, totalT, -1)) {
      return path.slice(0, foundLen);
    }
  }
  return null;
}

function setStartCube(cp, co, ep, eo) {
  startCp = cp.slice();
  startCo = co.slice();
  startEp = ep.slice();
  startEo = eo.slice();
  startTw = twistOf(co);
  startFl = flipOf(eo);
  startSl = sliceOf(ep);
  lastLb = Math.max(PRUN_ST[startTw * 495 + startSl], PRUN_SF[startFl * 495 + startSl]);
}

function solveCube(cp, co, ep, eo) {
  setStartCube(cp, co, ep, eo);
  if (startTw === 0 && startFl === 0 && startSl === 0 && cornerPermOf(cp) === 0 && edgePermOf(ep) === 0) {
    return [];
  }
  const lb = lastLb;
  let best = null;
  let bestLen = 99;
  for (let t = lb; t <= 22; t++) {
    const r = searchTotal(t, QUICK_BUDGET);
    if (r !== null) {
      best = r;
      bestLen = r.length;
      break;
    }
  }
  if (best === null) {
    // Fallback: one generous attempt at length 23.
    const r = searchTotal(23, IMPROVE_BUDGET * 2);
    if (r !== null) {
      best = r;
      bestLen = r.length;
    }
  }
  if (best === null) {
    // Last resort: return the empty (non-)solution rather than crash;
    // the caller still writes a file for the instance.
    return null;
  }
  let t = bestLen - 1;
  while (t >= lb) {
    const r = searchTotal(t, IMPROVE_BUDGET);
    if (r === null) break;
    best = r;
    bestLen = r.length;
    t = bestLen - 1;
  }
  return best;
}

// Second pass for a still-long cube: retry shorter totals with much larger
// node budgets, bounded by the run-wide escalation node cap. The start
// state (startCp/...) is still the cube solveCube was called with.
function escalate(best, bestLen) {
  const lb = lastLb;
  let cur = best;
  let curLen = bestLen;
  let t = curLen - 1;
  const savedP2 = P2_ATTEMPT_BUDGET;
  P2_ATTEMPT_BUDGET = ESC_P2_BUDGET;
  while (t >= lb) {
    const remaining = ESC_NODE_CAP - escNodesUsed;
    if (remaining <= 0) break;
    const b = ESC_BUDGET < remaining ? ESC_BUDGET : remaining;
    const r = searchTotal(t, b);
    escNodesUsed += nodes;
    if (r === null) break;
    cur = r;
    curLen = r.length;
    t = curLen - 1;
  }
  P2_ATTEMPT_BUDGET = savedP2;
  return cur;
}

// The inverse cube (solving it and inverting the moves solves this cube;
// its two-phase structure differs, so it often yields a shorter solution).
function invertCube(cp, co, ep, eo) {
  const icp = new Array(8);
  const ico = new Array(8);
  const iep = new Array(12);
  const ieo = new Array(12);
  for (let i = 0; i < 8; i++) {
    icp[cp[i]] = i;
    ico[cp[i]] = (3 - co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    iep[ep[i]] = i;
    ieo[ep[i]] = eo[i];
  }
  return { cp: icp, co: ico, ep: iep, eo: ieo };
}
function invertMoves(moves) {
  return moves.slice().reverse().map((m) => INV_MOVE[m]);
}

// ---- facelet parsing (Kociemba order U,R,F,D,L,B, 54 letters) ----
const CORNER_FACELET = [
  [8, 9, 20],
  [6, 18, 38],
  [0, 36, 47],
  [2, 45, 11],
  [29, 26, 15],
  [27, 44, 24],
  [33, 53, 42],
  [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10],
  [7, 19],
  [3, 37],
  [1, 46],
  [32, 16],
  [28, 25],
  [30, 43],
  [34, 52],
  [23, 12],
  [21, 41],
  [50, 39],
  [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j;
    co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j;
    eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// ---- main: one run answers every instance in the input dir ----
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(facelets);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let moves = solveCube(cube.cp, cube.co, cube.ep, cube.eo);
  let inverted = false;
  let invCube = null;
  if (moves !== null && moves.length >= 21) {
    invCube = invertCube(cube.cp, cube.co, cube.ep, cube.eo);
    const invSol = solveCube(invCube.cp, invCube.co, invCube.ep, invCube.eo);
    if (invSol !== null && invSol.length < moves.length) {
      moves = invSol;
      inverted = true;
    }
  }
  if (moves !== null && moves.length >= 21) {
    if (inverted) setStartCube(invCube.cp, invCube.co, invCube.ep, invCube.eo);
    else setStartCube(cube.cp, cube.co, cube.ep, cube.eo);
    moves = escalate(moves, moves.length);
  }
  if (inverted && moves !== null) moves = invertMoves(moves);
  const text = (moves ?? []).map((m) => MOVE_NAME[m]).join(' ') + '\n';
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), text);
}
