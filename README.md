# makefun-nonogram-solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/nocteaquilaeking/makefun-nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/nocteaquilaeking/makefun-nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A fast, exact nonogram (paint-by-numbers) solver for make.fun's
"Build the best nonogram solver, 2 December 2026" bounty ($150, 50 winners).

`main.ts` (Node 22, no dependencies) reads every instance of a set from
`/input/<id>/puzzle.txt` and writes its answer as
`/output/<id>/solution.txt` — `#` filled, `.` empty, one line a row.

## How it solves

1. **Exact line solving.** Each row and column is solved exactly with a
   forward/backward feasibility DP: a cell is filled only when every
   consistent placement fills it, empty only when every placement leaves
   it empty. Rows and columns propagate to a fixed point.
2. **Probing.** When propagation stalls, each unknown cell of the most
   constrained lines is tried both ways; a value that contradicts is
   ruled out, and cells both trials agree on are set.
3. **Depth-first search.** The search branches over every placement of
   the line with the fewest placements (counted exactly by DP, capped),
   falling back to single-cell branching when a line has many placements.
   It stops at the first fully consistent grid — any grid satisfying
   every clue counts.

Everything is deterministic and budgeted by counted work (line solves
and search nodes), never by the clock, so the same input always gives
the same output well inside the 60 s wall budget for a 10-puzzle set.

## Practice score

Local practice set (kit checker / `grade-local`): **600,000 / 1,000,000 —
6 of 10 puzzles solved**. The house baseline, line-guess 1.0.0, scores
200,000 (2 of 10) on the same set. Both graded executions take 8.3 s of
the 60 s wall budget, and the two runs reproduce byte for byte.

## Run it locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT. See `LICENSE`.
