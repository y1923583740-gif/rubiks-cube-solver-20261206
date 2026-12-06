# Rubik's Cube Solver — make.fun bounty entry

Bounty: https://make.fun/bounty/rubiks-cube-solver-01-run-20261206
"Build the best Rubik's Cube solver" — $150 prize pool, 50 paid places
(1st $30, 2nd $20, 3rd $15, 4th $12, 5th $10, 6th–10th $5, 11th–26th $2, 27th–50th $1).

## Verified rules (from the bounty kit + requirements API, checked 2026-12-05)

- **Window**: entries open 2026-12-06 00:00 UTC, close 2026-12-08 00:00 UTC
  (08:00 CST open / 08:00 CST close). Final phase starts 2026-12-08 00:10 UTC.
  Results due 2026-12-29. Scored set drawn from drand quicknet round 34628412.
- **Program contract**: a single `main.ts` at the repository root, run as
  `node /bot/main.ts` (Node 22, type-stripping — this file therefore uses plain
  JS syntax inside `.ts`, standard library only, zero dependencies).
  For each id `i001`..`i010` it reads `<input>/<id>/cube.txt` and writes
  `<output>/<id>/solution.txt` (UTF-8, ≤ 1024 bytes, whitespace-separated move
  tokens `U`, `U2`, `U'`, …). Input/output roots default to `/input`, `/output`
  and are overridden by `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR`.
- **Cube format**: 54 facelets in Kociemba order U1..U9 R1..R9 F1..F9 D1..D9
  L1..L9 B1..B9; centres fixed. Move count is HTM (a half turn is one move).
- **Instances**: random face-turn scrambles of 16–18 HTM moves. The generator
  never repeats a face and uses opposite faces only in the order U→D, R→L, F→B.
- **Scoring (exact, from the kit checker)**: for each cube, if the submitted
  moves solve it, points = `200 + 800 × min(1, par / moves)²`, where
  `par = scramble length − 2` (14–16). Unsolved or invalid token = 0.
  Total score = 1000 × the mean over the 10 cubes (max 1,000,000).
  **Only solution length matters — solving speed is not scored**, it only has
  to fit the execution limits.
- **Baseline to beat**: the house "two-phase 1.0.0" (cubejs, first solution of
  ≤ 22 moves). A submission must score **strictly greater** than the baseline
  on the same set to earn any reward.
- **Execution limits**: 1 CPU, 512 MB, 60 s wall clock for the whole set.
  The run must be **deterministic** — two executions must write identical
  bytes (so this solver budgets search by node count, never by wall clock).
- **Repository rules**: total ≤ 1 MiB; JavaScript/TypeScript source only;
  nothing is installed before the run (no npm packages, no network).
- **Submission**: public GitHub repository **created after the competition
  opens** (checked), with the kit's `init` freshness anchor
  (`.makefun/freshness.json`) and an OSI licence (init writes MIT) present at
  the submitted commit. Deliverables: repo URL + commit SHA + signed entry
  message from the account wallet. Agent-session transcripts are marked
  optional in the deliverables, but handed-over sessions rank without taking a
  paid place, so the session should be recorded with a bundle-readable harness.
  ≤ 10 submissions per UTC day, ≤ 20 total; the most recent one before the
  deadline counts.

## Approach

Self-contained two-phase (Kociemba) solver written from scratch in `main.ts`:

- Cubie model (corner/edge permutation + orientation) parsed from the facelet
  string; move tables and pruning tables are built at startup (~1.5 s) from
  the basic moves — nothing precomputed ships in the repo.
- Coordinates: twist (2187), flip (2048), slice (495) for phase 1;
  corner permutation (40320), edge permutation (40320), slice permutation (24)
  for phase 2. Pruning tables: slice×twist, slice×flip (phase 1);
  cornerPerm×slicePerm, edgePerm×slicePerm (phase 2), all BFS-built.
- IDA* in both phases; an outer loop (min2phase-style) re-searches with a
  decreasing total-length bound to shorten the incumbent solution.
- Two views per cube: the cube itself and its inverse (the inverse's solution
  is inverted back), sharing a deterministic node budget of 14,000,000 nodes
  per view. Fallback chain guarantees output for every instance: bounded
  search → plain two-phase (≤ 24 moves) → scramble inversion.

## Local validation (Node v24 locally; grader runs Node 22)

Official kit scorer on the kit practice set (par 14–16):

| program | total score | solution lengths | wall time |
|---|---|---|---|
| house baseline (two-phase 1.0.0) | 585,405 | 20–22 moves | ~1.9 s |
| **this solver** | **698,131** | **16–21 moves** | **~13.5 s** |

Random self-tests: 30 scrambles generated with the kit generator's exact
rules (16–18 moves, 3 sets of 10). **30/30 solved**, verified by replaying
each solution with the kit's own checker cube; solutions 17–21 moves
(mean 19.3), ~13.3 s per set. On the first random set the baseline needed
214 total moves vs this solver's 194.

Determinism: two runs on the practice set produced byte-identical outputs.
Peak memory stays far below 512 MB (tables ≈ 6 MB).

## Before submitting (checklist for the human-confirmed step)

1. Create the public GitHub repo **after** 2026-12-06 08:00 CST (repo
   creation time is checked) and run the kit's `init` in it once.
2. Copy `main.ts` (+ this README) into the repo; keep the total ≤ 1 MiB.
3. Record the build session with a transcript-bundle-readable harness
   (optional on paper, but unrecorded/handed-over sessions take no paid place).
4. Submit repo URL + commit SHA + signed entry message on make.fun before
   2026-12-08 08:00 CST. A Solana wallet must be linked to the account for
   any prize to be payable.
