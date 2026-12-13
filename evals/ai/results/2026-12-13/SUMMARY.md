# AI coding-agent evaluation, round 1 (2026-12-13)

Stacks: **A** = Go hub (`apps/queerglobal`), **B** = React Router on Cloudflare Workers + D1 (`gk-queer-global/qg-application`, hub edge library in `edge/`).

## Method

- Five tasks from `evals/ai/tasks`: add-field, add-filter, fix-bug, add-endpoint, tighten-validation. Each task is worded the same for both stacks.
- One solver attempt for each task on each stack, so 10 attempts in all. Each solver was a fresh Claude Opus 5.5 subagent that got only its workspace folder and the same short instruction: read `TASK.md`, work only inside the folder, follow the owner's object-model code rule.
- Grading used hidden executable tests: FAIL_TO_PASS cases for the task, plus the 9 original contract cases and the stack's own test suites as PASS_TO_PASS (SWE-bench, Jimenez et al. 2024). The score is pass@1 (Chen et al. 2021).
- Code quality was scored separately by an LLM judge, using `judge-rubric.md` (Zheng et al. 2023).
  - Two independent judge runs, each scoring all 10 attempts, in opposite orders.
  - Attempt folders were renamed to random ids (see `judge/blinding-key.json`), and the judge saw no solver or task labels.
  - The language still shows which stack an attempt came from.

## Results

| Measure | A (Go hub) | B (Workers + D1) |
| --- | --: | --: |
| Resolved (pass@1) | 5/5 (1.00) | 5/5 (1.00) |
| Solver wall time, total | 1,030 s | 1,487 s (+44%) |
| Solver tool calls, total | 140 | 145 |
| Solver tokens, total (each includes the same base context) | 1,128,527 | 1,269,458 (+12%) |
| Diff size, total | 59 files, +1,624 / −198 | 93 files, +2,127 / −154 |
| Judge: object model (mean of 2 runs, 1–5) | 5.0 | 4.8 |
| Judge: tests added | 5.0 | 5.0 |
| Judge: readability | 4.7 | 4.3 |

Results per task are in `report.md`, grade records in `grades/`, every solution diff in `diffs/`, and judge scores in `judge/`.

## What the judges said, in short

- **A:** small diffs that follow the existing layers. The domain value objects were `ContactEmail`, `Title` and `Statistics`. New behaviour went through the hub's pipeline step and router extension points. The only readability notes were a re-wrapped package comment and some long-address test helpers.
- **B:** the solvers tended to add general, descriptor-driven subsystems to the edge library for small asks. Examples are a `normalize` block plus a registry to trim one field, a 1,400-line statistics feature, and match-filter registries with compatibility shims. The design was sound and the tests were thorough, but these diffs are heavy to review.

## Limits

- n = 1 attempt per task and stack. With every attempt passing, pass@1 cannot tell the stacks apart. Separating them needs harder tasks or more attempts (pass@k).
- Solvers and judges are the same model family. The rubric asks for a judge from another family; none was available here.
- The hidden cases for stack A live in this repository under `evals/ai/tasks`. Solvers were told to stay inside their workspace, which leaves `evals/` out, but they were not sandboxed.
- Times were measured on one 4-vCPU container while other attempts ran in parallel (6, then 4 at a time).
