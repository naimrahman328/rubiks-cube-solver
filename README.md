# Rubik's Cube solver — make.fun rubiks-cube-solver-01

A two-phase (Kociemba) solver that runs the search from **six views** of every cube and keeps
the shortest solution found:

- the cube as drawn, with the U/D axis as the phase-1 axis;
- the cube rotated about the R–L axis, so F/B play the U/D role;
- the cube rotated about the F–B axis, so R/L play the U/D role;
- the inverse of each of the three.

A phase-1/phase-2 split that is expensive in one view is often cheap in another, so the best
of six is usually one or two moves shorter than any single view. Points scale with
(par / moves)², so each move saved is worth real score.

## Layout

- `main.ts` — the driver: view transforms (rotation permutations and move maps, derived from
  the cube net's 3D geometry and verified against the kit's checker), the inverse-cube
  transform, and the deterministic budget strategy.
- `solver.mjs` — coordinates, move tables, pruning tables and the two-phase search, derived
  from the kit's house baseline (two-phase 1.0.0), itself a port of cubejs 1.3.2. See `NOTICE`.
- `cube.mjs` — the cubie model and facelet conversion, same provenance as `solver.mjs`.

## Determinism

No clock is read anywhere. Each view gets a fixed search-node budget, handed out in a fixed
order (stage 1 finds a first solution in every view; stage 2 spends the budgets on the most
promising views first and stops early once a cube is solved in 17 moves or fewer). Two
executions on the same set therefore write byte-identical answers, and the whole set's worst
case is bounded by the node budgets — about 26 seconds for the practice set on one core,
inside the 60-second wall.

## Practice result

On the kit's practice set (par 14–16): **727,974** points, all 10 cubes answered, against the
house baseline's 564,967 on the same set. Solutions run 16–20 moves.
