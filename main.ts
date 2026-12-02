// Rubik's Cube solver — entry for make.fun's rubiks-cube-solver-01.
//
// Approach: Kociemba's two-phase search (the coordinate/move/pruning tables in solver.mjs,
// derived from the kit's house baseline, itself a cubejs port — see NOTICE), but run from six
// deterministic views of every cube instead of one: the cube as drawn, the cube rotated so the
// R/L axis plays the U/D role, the cube rotated so the F/B axis plays the U/D role, and the
// inverse of each of the three. A two-phase split that is expensive in one view is often cheap
// in another, so the best of the six is usually a move or two shorter than any single view —
// and points go with the square of par / moves, so every move saved is worth real score.
//
// Budgets are search-node counts, never the clock, and the view order and budget slices are
// fixed, so two executions on the same set write byte-identical answers.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './solver.mjs';

const FACES = 'URFDLB';

// Whole-cube rotations as facelet permutations: DEST[i] is the facelet position sticker i
// moves to, derived from the net's 3D geometry. Rx turns the cube about the R–L axis (the F
// and B faces become U and D); Rz about the F–B axis (R and L become U and D). MAP[m'] is the
// move in the original frame that view-frame move m' names. Both tables were verified against
// the kit's checker on random scrambles before being frozen here.
const RX_DEST = [18, 19, 20, 21, 22, 23, 24, 25, 26, 15, 12, 9, 16, 13, 10, 17, 14, 11, 27, 28, 29, 30, 31, 32, 33, 34, 35, 53, 52, 51, 50, 49, 48, 47, 46, 45, 38, 41, 44, 37, 40, 43, 36, 39, 42, 8, 7, 6, 5, 4, 3, 2, 1, 0];
const RX_MAP = [15, 16, 17, 3, 4, 5, 0, 1, 2, 6, 7, 8, 12, 13, 14, 9, 10, 11];
const RZ_DEST = [42, 39, 36, 43, 40, 37, 44, 41, 38, 6, 3, 0, 7, 4, 1, 8, 5, 2, 24, 21, 18, 25, 22, 19, 26, 23, 20, 15, 12, 9, 16, 13, 10, 17, 14, 11, 33, 30, 27, 34, 31, 28, 35, 32, 29, 47, 50, 53, 46, 49, 52, 45, 48, 51];
const RZ_MAP = [3, 4, 5, 9, 10, 11, 6, 7, 8, 12, 13, 14, 0, 1, 2, 15, 16, 17];

/** The facelet string of the cube physically rotated by DEST, colours renamed so the centres read U R F D L B again. */
function rotateFacelets(s, dest) {
  const rot = new Array(54);
  for (let i = 0; i < 54; i++) rot[dest[i]] = s[i];
  const ren = {};
  for (let f = 0; f < 6; f++) ren[rot[9 * f + 4]] = FACES[f];
  let out = '';
  for (let i = 0; i < 54; i++) out += ren[rot[i]];
  return out;
}

/** The inverse cube (the state that undoes c), by cubie inversion. */
function inverseCube(c) {
  const inv = new Cube();
  for (let i = 0; i < 8; i++) inv.cp[c.cp[i]] = i;
  for (let i = 0; i < 8; i++) inv.co[i] = (3 - (c.co[inv.cp[i]] % 3)) % 3;
  for (let i = 0; i < 12; i++) inv.ep[c.ep[i]] = i;
  for (let i = 0; i < 12; i++) inv.eo[i] = c.eo[inv.ep[i]];
  return inv;
}

const VIEWS = [
  { dest: null, map: null, inv: false },
  { dest: null, map: null, inv: true },
  { dest: RX_DEST, map: RX_MAP, inv: false },
  { dest: RX_DEST, map: RX_MAP, inv: true },
  { dest: RZ_DEST, map: RZ_MAP, inv: false },
  { dest: RZ_DEST, map: RZ_MAP, inv: true },
];

/** A view-frame solution back in the original frame: undo the inverse first, then the rotation. */
function mapBack(moves, v) {
  let out = moves.slice();
  if (v.inv) out = out.reverse().map((m) => ((m / 3) | 0) * 3 + [2, 1, 0][m % 3]);
  if (v.map) out = out.map((m) => v.map[m]);
  return out;
}

// Stage 2 node budgets, handed to the views in stage-1 promise order (shortest first solution
// first). The whole set's worst case is bounded by these counts, not by any timer. Sized so the
// full set finishes with wide margin inside the 60-second wall on a single core.
const SLICES = [22000000, 14000000, 9000000, 5000000, 3000000, 2000000];
const TARGET = 17; // a solution this short needs no more search on this cube

function solveCube(facelets) {
  const views = VIEWS.map((v) => {
    let cube = Cube.fromFacelets(v.dest ? rotateFacelets(facelets, v.dest) : facelets);
    if (cube !== null && v.inv) cube = inverseCube(cube);
    return { v, cube, firstLen: 99 };
  });
  let best = null;
  let bestLen = 99;
  // Stage 1: a first solution (at most 26 moves) from every view — cheap, and it ranks the views.
  for (const w of views) {
    if (w.cube === null) continue;
    const r = solve(w.cube, { maxLength: 26, first: true });
    if (r.moves) {
      w.firstLen = r.moves.length;
      if (r.moves.length < bestLen) {
        bestLen = r.moves.length;
        best = mapBack(r.moves, w.v);
      }
    }
  }
  // Stage 2: spend the node budget improving, most promising view first.
  const order = views.filter((w) => w.cube !== null).sort((a, b) => a.firstLen - b.firstLen || VIEWS.indexOf(a.v) - VIEWS.indexOf(b.v));
  for (let k = 0; k < order.length && bestLen > TARGET; k++) {
    const w = order[k];
    const r = solve(w.cube, { maxLength: 26, nodes: SLICES[k], first: false });
    if (r.moves && r.moves.length < bestLen) {
      bestLen = r.moves.length;
      best = mapBack(r.moves, w.v);
    }
  }
  return best;
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const moves = solveCube(facelets);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
