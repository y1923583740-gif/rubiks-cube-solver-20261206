// Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver, 6 December 2026" bounty.
//
// A from-scratch implementation of Kociemba's two-phase algorithm, written for this entry:
//   - cubie cube model (corner/edge permutation + orientation), facelet parsing in Kociemba's
//     U,R,F,D,L,B facelet order, exactly as the kit's generator/subject/cube.mjs defines it;
//   - coordinates: twist, flip, UD-slice (phase 1) and corner permutation, edge permutation,
//     slice permutation (phase 2), with move tables and BFS pruning tables built at run time
//     (nothing precomputed ships in the repository, and no package is installed);
//   - search: IDA* in both phases. Unlike the house baseline (cubejs: first solution of at
//     most 22 moves, one view of the cube), this solver keeps searching with a decreasing
//     length bound (the min2phase idea) and tries both the cube and its inverse, keeping the
//     shortest solution found. The search budget is counted in nodes, never in wall-clock
//     time, so two executions of the program write byte-identical outputs.
//
// Run: node main.ts   (reads /input/<id>/cube.txt, writes /output/<id>/solution.txt;
// MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the roots, as in the kit's starter.)

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Moves. A move is face * 3 + power, face order U, R, F, D, L, B; power 0 is
// a clockwise quarter turn, 1 a half turn, 2 a counter-clockwise quarter turn.
// ---------------------------------------------------------------------------

const FACE_NAME = ['U', 'R', 'F', 'D', 'L', 'B'];
const POWER_NAME = ['', '2', "'"];

function moveName(m) {
  return FACE_NAME[(m / 3) | 0] + POWER_NAME[m % 3];
}

// ---------------------------------------------------------------------------
// Cubie cube. cp[i] is the corner cubie sitting at corner position i (corner
// order URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB); co[i] its twist. ep/eo the
// same for edges (UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR).
// multiply(a, b) is the cube you get by turning a first, then b.
// ---------------------------------------------------------------------------

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_COLOR = [
  ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'],
  ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B'],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_COLOR = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'], ['D', 'R'], ['D', 'F'],
  ['D', 'L'], ['D', 'B'], ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R'],
];

// The six clockwise quarter turns as cubie cubes (Kociemba's move definitions).
const BASE_MOVES = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

function solvedCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function multiply(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

function applyMoveInPlace(c, m) {
  const mc = MOVE_CUBES[m];
  const cp = c.cp.slice(), co = c.co.slice(), ep = c.ep.slice(), eo = c.eo.slice();
  for (let i = 0; i < 8; i++) {
    c.cp[i] = cp[mc.cp[i]];
    c.co[i] = (co[mc.cp[i]] + mc.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    c.ep[i] = ep[mc.ep[i]];
    c.eo[i] = (eo[mc.ep[i]] + mc.eo[i]) % 2;
  }
}

function invertCube(a) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[a.cp[i]] = i;
    co[a.cp[i]] = (3 - a.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[a.ep[i]] = i;
    eo[a.ep[i]] = a.eo[i];
  }
  return { cp, co, ep, eo };
}

// MOVE_CUBES[m] for all 18 moves, built by composing the quarter turns.
const MOVE_CUBES = [];
for (let f = 0; f < 6; f++) {
  MOVE_CUBES.push(BASE_MOVES[f]);
  MOVE_CUBES.push(multiply(BASE_MOVES[f], BASE_MOVES[f]));
  MOVE_CUBES.push(multiply(MOVE_CUBES[f * 3 + 1], BASE_MOVES[f]));
}

// Parse a 54-letter facelet string (faces U, R, F, D, L, B) into a cubie cube.
// Face letters in the string name the face the sticker belongs to on a solved
// cube, so the centre letters give each face's colour.
function fromFacelets(s) {
  if (s.length !== 54) return null;
  const faceOf = (ch) => FACE_NAME.indexOf(ch);
  const colName = new Array(54);
  const centres = [s[4], s[13], s[22], s[31], s[40], s[49]];
  for (let i = 0; i < 54; i++) {
    const f = faceOf(s[i]);
    if (f < 0) return null;
    colName[i] = FACE_NAME[f];
  }
  const upCol = centres[0], downCol = centres[3];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) {
      const c = colName[CORNER_FACELET[i][ori]];
      if (c === upCol || c === downCol) break;
    }
    if (ori === 3) return null;
    co[i] = ori;
    const c1 = colName[CORNER_FACELET[i][ori]];
    const c2 = colName[CORNER_FACELET[i][(ori + 1) % 3]];
    cp[i] = -1;
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k][0] === c1 && CORNER_COLOR[k][1] === c2) { cp[i] = k; break; }
    }
    if (cp[i] < 0) return null;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = -1;
    for (let k = 0; k < 12; k++) {
      if (EDGE_COLOR[k][0] === colName[EDGE_FACELET[i][0]] && EDGE_COLOR[k][1] === colName[EDGE_FACELET[i][1]]) {
        ep[i] = k; eo[i] = 0; break;
      }
      if (EDGE_COLOR[k][0] === colName[EDGE_FACELET[i][1]] && EDGE_COLOR[k][1] === colName[EDGE_FACELET[i][0]]) {
        ep[i] = k; eo[i] = 1; break;
      }
    }
    if (ep[i] < 0) return null;
  }
  void centres;
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------------------
// Coordinates. Any bijective numbering works: move and pruning tables are
// built from the same rank/unrank pair, so the search only needs consistency.
// ---------------------------------------------------------------------------

function permRank(p) {
  // Lehmer-code rank of the permutation p (values 0..n-1).
  const n = p.length;
  let rank = 0;
  for (let i = 0; i < n - 1; i++) {
    let s = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) s++;
    rank = rank * (n - i) + s;
  }
  return rank;
}

function permUnrank(rank, n) {
  const digits = new Array(n);
  let r = rank;
  for (let i = n - 1; i >= 0; i--) {
    digits[i] = r % (n - i);
    r = (r / (n - i)) | 0;
  }
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    p[i] = avail[digits[i]];
    avail.splice(digits[i], 1);
  }
  return p;
}

const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 12; k++) {
    BINOM[n].push(k === 0 ? 1 : n === 0 ? 0 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]);
  }
}
function binom(n, k) {
  if (k < 0 || n < k || n < 0) return 0;
  return BINOM[n][k];
}

// UD-slice coordinate: which 4 of the 12 edge positions hold the slice edges
// (edge cubies 8..11). Rank of the sorted position list q0<q1<q2<q3 is
// C(q0,1)+C(q1,2)+C(q2,3)+C(q3,4); slice edges home (positions 8..11) is 494.
const SLICE_SOLVED = 494;
function sliceCoord(ep) {
  const q = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) q.push(i);
  return binom(q[0], 1) + binom(q[1], 2) + binom(q[2], 3) + binom(q[3], 4);
}
function sliceUnrank(coord) {
  // Returns the sorted positions of the slice edges for a slice coordinate.
  const q = [0, 0, 0, 0];
  let r = coord;
  let pos = 11;
  for (let k = 4; k >= 1; k--) {
    while (binom(pos, k) > r) pos--;
    q[k - 1] = pos;
    r -= binom(pos, k);
    pos--;
  }
  return q;
}

function twistCoord(co) {
  let x = 0;
  for (let i = 0; i < 7; i++) x = x * 3 + co[i];
  return x;
}
function flipCoord(eo) {
  let x = 0;
  for (let i = 0; i < 11; i++) x = x * 2 + eo[i];
  return x;
}
function cornerPermCoord(cp) { return permRank(cp); }
function edgePermCoord(ep) { return permRank(ep.slice(0, 8)); }
function slicePermCoord(ep) {
  return permRank([ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8]);
}

// ---------------------------------------------------------------------------
// Move tables and pruning tables, built once at start-up.
// ---------------------------------------------------------------------------

const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495;
const N_CPERM = 40320, N_EPERM = 40320, N_SPERM = 24;

let twistMove, flipMove, sliceMove, cpermMove, epermMove, spermMove;
let prunSliceTwist, prunSliceFlip, prunCorn, prunEdge;

function buildMoveTables() {
  const c = solvedCube();
  twistMove = new Int16Array(N_TWIST * 18);
  for (let t = 0; t < N_TWIST; t++) {
    // representative cube with this twist
    let x = t, sum = 0;
    for (let i = 6; i >= 0; i--) { c.co[i] = x % 3; x = (x / 3) | 0; sum += c.co[i]; }
    c.co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const cc = multiply(c, MOVE_CUBES[m]);
      twistMove[t * 18 + m] = twistCoord(cc.co);
    }
  }
  flipMove = new Int16Array(N_FLIP * 18);
  for (let f = 0; f < N_FLIP; f++) {
    let x = f, sum = 0;
    for (let i = 10; i >= 0; i--) { c.eo[i] = x % 2; x = (x / 2) | 0; sum += c.eo[i]; }
    c.eo[11] = (2 - (sum % 2)) % 2;
    c.co = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let m = 0; m < 18; m++) {
      const cc = multiply(c, MOVE_CUBES[m]);
      flipMove[f * 18 + m] = flipCoord(cc.eo);
    }
  }
  c.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  sliceMove = new Int16Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    const q = sliceUnrank(s);
    const ep = new Array(12).fill(-1);
    let nextSlice = 8, nextOther = 0;
    for (let i = 0; i < 12; i++) {
      if (q.includes(i)) ep[i] = nextSlice++;
      else ep[i] = nextOther++;
    }
    c.ep = ep;
    for (let m = 0; m < 18; m++) {
      const cc = multiply(c, MOVE_CUBES[m]);
      sliceMove[s * 18 + m] = sliceCoord(cc.ep);
    }
  }
  cpermMove = new Int32Array(N_CPERM * 18);
  for (let p = 0; p < N_CPERM; p++) {
    c.cp = permUnrank(p, 8);
    c.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    for (let m = 0; m < 18; m++) {
      const cc = multiply(c, MOVE_CUBES[m]);
      cpermMove[p * 18 + m] = cornerPermCoord(cc.cp);
    }
  }
  epermMove = new Int32Array(N_EPERM * 18);
  for (let p = 0; p < N_EPERM; p++) {
    const first8 = permUnrank(p, 8);
    c.ep = first8.concat([8, 9, 10, 11]);
    c.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    for (let m = 0; m < 18; m++) {
      const cc = multiply(c, MOVE_CUBES[m]);
      epermMove[p * 18 + m] = edgePermCoord(cc.ep);
    }
  }
  spermMove = new Int16Array(N_SPERM * 18);
  for (let p = 0; p < N_SPERM; p++) {
    const perm = permUnrank(p, 4);
    c.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8 + perm[0], 8 + perm[1], 8 + perm[2], 8 + perm[3]];
    for (let m = 0; m < 18; m++) {
      const cc = multiply(c, MOVE_CUBES[m]);
      spermMove[p * 18 + m] = slicePermCoord(cc.ep);
    }
  }
}

// Breadth-first distances over a product coordinate (a, b) whose parts move
// by moveTables tableA (sizeA rows) and tableB (sizeB rows). Moves listed in
// `moves`. Start is (startA, startB). Distances fit in a byte for our tables.
function bfsPruning(sizeA, tableA, sizeB, tableB, moves, startA, startB) {
  const size = sizeA * sizeB;
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  const start = startA * sizeB + startB;
  dist[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const a = (cur / sizeB) | 0;
    const b = cur - a * sizeB;
    const d = dist[cur] + 1;
    const aRow = a * 18, bRow = b * 18;
    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      const nxt = tableA[aRow + m] * sizeB + tableB[bRow + m];
      if (dist[nxt] === 255) {
        dist[nxt] = d;
        queue[tail++] = nxt;
      }
    }
  }
  return dist;
}

const ALL_MOVES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
// Phase 2 turns: U, U2, U', D, D2, D' and the half turns R2, F2, L2, B2.
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

function buildPruningTables() {
  prunSliceTwist = bfsPruning(N_SLICE, sliceMove, N_TWIST, twistMove, ALL_MOVES, SLICE_SOLVED, 0);
  prunSliceFlip = bfsPruning(N_SLICE, sliceMove, N_FLIP, flipMove, ALL_MOVES, SLICE_SOLVED, 0);
  prunCorn = bfsPruning(N_CPERM, cpermMove, N_SPERM, spermMove, PHASE2_MOVES, 0, 0);
  prunEdge = bfsPruning(N_EPERM, epermMove, N_SPERM, spermMove, PHASE2_MOVES, 0, 0);
}

// ---------------------------------------------------------------------------
// Search. IDA* over coordinates; a single node counter budgets everything, so
// the result never depends on the clock.
// ---------------------------------------------------------------------------

let nodeBudget = 0;
let nodesUsed = 0;
let aborted = false;

const phase1Path = new Int32Array(32);
const phase2Path = new Int32Array(32);
let bestMoves = null;

function phase2Search(cperm, eperm, sperm, depth, lastFace, len) {
  if (aborted) return false;
  if (depth === 0) {
    if (cperm === 0 && eperm === 0 && sperm === 0) {
      bestMoves = Array.from(phase1Path.slice(0, len - 0)).concat(
        Array.from(phase2Path.slice(0, phase2Len)));
      return true;
    }
    return false;
  }
  if (++nodesUsed > nodeBudget) { aborted = true; return false; }
  const h = Math.max(prunCorn[cperm * 24 + sperm], prunEdge[eperm * 24 + sperm]);
  if (h > depth) return false;
  for (let i = 0; i < PHASE2_MOVES.length; i++) {
    const m = PHASE2_MOVES[i];
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    // In phase 2, U and D turns on the same axis must not follow each other
    // in the "wrong" order, or the same state is reached twice.
    if (lastFace >= 0 && (face === 0 && lastFace === 3)) continue;
    phase2Path[phase2Len++] = m;
    if (phase2Search(
      cpermMove[cperm * 18 + m], epermMove[eperm * 18 + m], spermMove[sperm * 18 + m],
      depth - 1, face, len)) return true;
    phase2Len--;
    if (aborted) return false;
  }
  return false;
}

let phase2Len = 0;

// Try to finish the cube (whose cubie state is `cubeAfter`) within `depth`
// phase-2 moves, where `len` phase-1 moves are already on phase1Path.
function tryPhase2(cubeAfter, depth, len) {
  const cperm = cornerPermCoord(cubeAfter.cp);
  const eperm = edgePermCoord(cubeAfter.ep);
  const sperm = slicePermCoord(cubeAfter.ep);
  const h = Math.max(prunCorn[cperm * 24 + sperm], prunEdge[eperm * 24 + sperm]);
  if (h > depth) return false;
  phase2Len = 0;
  return phase2Search(cperm, eperm, sperm, depth, -1, len);
}

function phase1Search(cube, twist, flip, slice, depth, lastFace, len, maxLen) {
  if (aborted) return false;
  if (depth === 0) {
    if (twist === 0 && flip === 0 && slice === SLICE_SOLVED) {
      const after = {
        cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice(),
      };
      for (let i = 0; i < len; i++) applyMoveInPlace(after, phase1Path[i]);
      return tryPhase2(after, maxLen - len, len);
    }
    return false;
  }
  if (++nodesUsed > nodeBudget) { aborted = true; return false; }
  const h = Math.max(
    prunSliceTwist[slice * N_TWIST + twist],
    prunSliceFlip[slice * N_FLIP + flip]);
  if (h > depth) return false;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    // Same axis as the previous move: only one order is ever useful
    // (U before D, R before L, F before B in face order 0<3, 1<4, 2<5).
    if (lastFace >= 0 && face % 3 === lastFace % 3 && face < lastFace) continue;
    phase1Path[len] = m;
    if (phase1Search(
      cube,
      twistMove[twist * 18 + m], flipMove[flip * 18 + m], sliceMove[slice * 18 + m],
      depth - 1, face, len + 1, maxLen)) return true;
    if (aborted) return false;
  }
  return false;
}

// One bounded run: look for a solution of at most maxLen moves.
function searchBounded(cube, maxLen) {
  const twist = twistCoord(cube.co);
  const flip = flipCoord(cube.eo);
  const slice = sliceCoord(cube.ep);
  const lb = Math.max(
    prunSliceTwist[slice * N_TWIST + twist],
    prunSliceFlip[slice * N_FLIP + flip]);
  bestMoves = null;
  for (let d1 = lb; d1 <= maxLen; d1++) {
    if (phase1Search(cube, twist, flip, slice, d1, -1, 0, maxLen)) {
      return bestMoves;
    }
    if (aborted) return bestMoves;
  }
  return bestMoves;
}

function invertSolution(moves) {
  const out = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    const face = (m / 3) | 0, power = m % 3;
    out.push(face * 3 + (power === 1 ? 1 : 2 - power));
  }
  return out;
}

// Solve one cube: try the cube, then its inverse, each with a node budget,
// shortening the length bound after every success.
function solveCube(cube, budgetPerView) {
  let best = null;
  const views = [cube, invertCube(cube)];
  for (let v = 0; v < views.length; v++) {
    nodeBudget = budgetPerView;
    nodesUsed = 0;
    aborted = false;
    let maxLen = best === null ? 24 : best.length - 1;
    while (maxLen >= 0) {
      const found = searchBounded(views[v], maxLen);
      if (found !== null && found.length > 0) {
        const sol = v === 0 ? found : invertSolution(found);
        if (best === null || sol.length < best.length) best = sol;
        maxLen = sol.length - 1;
        if (aborted) break;
      } else {
        break;
      }
      // A fresh bounded search re-counts nodes; keep the view's budget global.
      nodeBudget = budgetPerView;
      const usedBefore = nodesUsed;
      void usedBefore;
      if (nodesUsed >= budgetPerView) break;
    }
    if (best !== null && best.length <= 14) break; // cannot do better than par floor territory
  }
  return best;
}

// ---------------------------------------------------------------------------
// Driver.
// ---------------------------------------------------------------------------

const NODE_BUDGET_PER_CUBE = 14000000;

function main() {
  buildMoveTables();
  buildPruningTables();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const cube = fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    // Split the per-cube budget across the two views; nodes the first view
    // does not use roll over to the second (both counters are node counts,
    // so the outcome is identical on any machine).
    const sol = solveCube(cube, NODE_BUDGET_PER_CUBE);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), (sol ?? []).map(moveName).join(' ') + '\n');
  }
}

main();
