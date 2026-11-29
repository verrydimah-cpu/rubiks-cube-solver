# Rubik's Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/verrydimah-cpu/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/verrydimah-cpu/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A fast, deterministic Rubik's Cube solver for the [make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129) bounty "Build the best Rubik's Cube solver". It solves a set of 10 scrambled 3x3x3 cubes in a single run, in pure TypeScript with no dependencies.

## How it works

- **Cubie model** (`cp/co/ep/eo`) with coordinate move tables built from the 18 face turns.
- **Kociemba two-phase search**: phase 1 reaches the subgroup G1 (corners and edges oriented, middle-slice edges in the slice); phase 2 finishes inside G1. Pruning tables for both phases are built by BFS at startup.
- **Shortest-first search**: total lengths are tried ascending, phase-1 depths ascending, so the first solution found at a given length is kept and shorter lengths are then attempted.
- **Inverse-cube pass**: cubes that are still long are also solved from their inverse (different two-phase structure, often 1–3 moves shorter), and the better solution is kept.
- **Selective escalation**: still-long cubes get a second pass with much larger node budgets, bounded by a run-wide deterministic node cap.
- **Deterministic**: all search budgets are fixed node counts — no clock, no randomness — so two runs on the same set produce byte-identical output.

Practice-set result: **662,450** (house two-phase baseline: 564,967). 100 random 16–18-move scrambles: 100/100 solved, average 19.28 moves, max 22 moves. The whole 10-cube practice set runs in ~19 seconds on one CPU, well inside the 60-second wall.

## Run locally

Requires Node 22 (type-stripping runs `main.ts` directly, no install step):

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` reads `MAKEFUN_INPUT_DIR/<id>/cube.txt` (54-letter Kociemba facelet strings) and writes `MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (space-separated moves, half-turn metric) for every instance.

## License

MIT — see [LICENSE](LICENSE).

<sub>Entered on [make.fun](https://make.fun/?ref=hz6kvzj2&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>
