# AI coding-agent evaluation: how well do agents extend each stack?

This harness measures how well AI coding agents extend and fix two prototypes of the same app, the
QueerGlobal resource directory, one per stack:

| Stack | What | Source (pinned in [`stacks.yaml`](stacks.yaml)) |
| --- | --- | --- |
| `a` | Existing stack: the Go hub app, `apps/queerglobal` in this repository | `hub-framework` at `7c4ab11` (without `evals/`) |
| `b` | Proposed stack: React Router on Cloudflare Workers + D1, with the edge hub library in `vendor/hub-framework` | `qg-application` at `1c46f46`, submodule inlined |

Both prototypes implement the same HTTP contract ([`conformance/`](../../conformance)), so the same
task, described the same way and graded by the same hidden HTTP tests, can be given to an agent on
either stack.

## Method

The design follows **SWE-bench** (Jimenez et al., "SWE-bench: Can Language Models Resolve Real-World
GitHub Issues?", ICLR 2024):

- A **fixed task set** (5 tasks, identical on both stacks), each with a natural-language prompt.
- **Hidden executable tests** the solver never sees. In SWE-bench terms:
  - **FAIL_TO_PASS**: the task's hidden cases. They fail on the unmodified workspace and must pass
    after the change.
  - **PASS_TO_PASS**: the existing contract suite ([`conformance/cases`](../../conformance/cases), 9
    cases), read from this harness, never from the workspace, so a solver cannot weaken it. It must
    keep passing. The stack's own test suite (`go test ./...` on `a`; typecheck, unit, integration and
    hub-library tests on `b`) must pass too.
- An attempt is **resolved** when it builds, every FAIL_TO_PASS case passes, every PASS_TO_PASS case
  passes and the own tests pass.
- The score is **pass@1**: resolved attempts / attempts per task and stack (Chen et al., "Evaluating
  Large Language Models Trained on Code", 2021, which defines pass@k; with k = 1 the unbiased estimator
  is c/n). [`src/domain/pass-at-k.ts`](src/domain/pass-at-k.ts) implements the general estimator for
  anyone who runs more attempts.
- One separate dimension uses a model as judge: a **code-quality rubric score** (object model fit,
  tests added, readability; 1 to 5 with anchors) in [`judge-rubric.md`](judge-rubric.md), following
  Zheng et al., "Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena", 2023. It is reported next to
  pass@1 and never changes it.

What makes the comparison fair:

- Same prompt on both stacks; only the "Where things live" hints and the build and test commands in
  `TASK.md` differ. The task's `notes` in each `task.yaml` explain the remaining differences.
- Hidden cases are black-box HTTP cases in the contract's own format, so they cannot depend on either
  implementation.
- Every grading run builds from scratch and starts a fresh server on an empty database, runs the hidden
  cases first, then the originals. Cases use unique per-run titles, so they do not see each other's data.
- Each validation below was run, and its evidence is committed in [`validation/`](validation).

## The tasks

| Task | Prompt in short | Hidden cases | Why it fails before the change |
| --- | --- | --- | --- |
| [`add-field`](tasks/add-field/task.yaml) | Add an optional `contactEmail` (email format, at most 254 characters), returned on reads. | round trip; validation (bad format, wrong type, 255-character valid-looking email) | the shared schema refuses the unknown field (`additionalProperties`) |
| [`add-filter`](tasks/add-filter/task.yaml) | `GET /api/resource?location=…`: case-insensitive substring match, combinable with the other filters. | one case, 6 steps | the parameter is ignored: total 4 instead of 2 |
| [`fix-bug`](tasks/fix-bug/task.yaml) | Symptom-only bug report: a search for several words returns resources matching only one. | every word must match | the seeded bug joins word conditions with OR: 3 items instead of 1 |
| [`add-endpoint`](tasks/add-endpoint/task.yaml) | `GET /api/resource/stats`: approved, per-kind counts (all 7 kinds) and admin-only `pending`. | exact counts for anonymous, admin and wrong-token callers | 404 (or the id route answers) |
| [`tighten-validation`](tasks/tighten-validation/task.yaml) | Trim `title` before validating and storing it; length rules apply after trimming. | trimmed on store; length rules after trimming | titles are stored untrimmed; padded 200-character title refused |

Fairness adjustments to the original task list, and why:

- **fix-bug**: the same behavioural bug (word conditions joined with OR instead of AND) is seeded in
  the same layer on both stacks (the storage adapter: Go `sqlitestore` `whereClause`; B
  `D1AggregateRepository.list`), from [`bugs/stack-a.patch`](tasks/fix-bug/bugs/stack-a.patch) and
  [`bugs/stack-b.patch`](tasks/fix-bug/bugs/stack-b.patch). The prompt describes the symptom only. On
  both stacks the seeded bug also breaks original case `08-search-and-filter.yaml` and the stack's own
  storage tests; this is declared in the task's `baseline` and checked.
- **add-endpoint**: wrong-token behaviour is specified (200 without `pending`), because the existing list
  answers 401 to a wrong token and the task should not leave that choice to the solver.
- **tighten-validation**: both stacks validate the body against a JSON Schema before any application
  code, so both need a normalisation step ahead of the check. The 200-character step distinguishes
  trimming before validation from trimming after it.
- **add-field**: B keeps nothing per field in the hub (records are schema-driven JSON), so B may be
  cheaper here. That is a real property of the stack, not unfairness in the task.

## Setup

Needs Node 22+, git, Go 1.22+ (stack `a`), and an installed `qg-application` checkout next to this
repository (`../qg-application` relative to the repository root; override with `EVALS_REPO_B=<path>`,
and `EVALS_REPO_A` for this repository). The `b` workspaces reuse `qg-application/node_modules`, so run
its own setup there once. No network is needed after that.

```sh
cd evals/ai
npm run setup          # installs conformance/runner and this harness (npm ci, from lock files)
node bin/evals.ts list # shows the stacks with their pinned sources, and the tasks
```

Workspaces get `node_modules` as hard links to the installed copies (fast, offline). A solver that edits
an installed package file in place would change the original too; set `EVALS_COPY_DEPS=1` when you
prepare to get full copies instead.

## Running a full round

A round is: for each stack (2) and task (5), prepare a workspace, let one solver attempt it, grade it,
then build the report. Run each command from `evals/ai`. Use ports 9100 to 9199; stack `b` also uses
the next port (wrangler's inspector), so give each concurrent grading run its own pair.

### 1. Prepare

```sh
node bin/evals.ts prepare <stack> <task> <dir>
```

| Stack | Task | Prepare command | Solver instructions |
| --- | --- | --- | --- |
| a | add-field | `node bin/evals.ts prepare a add-field /tmp/round1/a-add-field` | `/tmp/round1/a-add-field/TASK.md` |
| a | add-filter | `node bin/evals.ts prepare a add-filter /tmp/round1/a-add-filter` | `/tmp/round1/a-add-filter/TASK.md` |
| a | fix-bug | `node bin/evals.ts prepare a fix-bug /tmp/round1/a-fix-bug` | `/tmp/round1/a-fix-bug/TASK.md` |
| a | add-endpoint | `node bin/evals.ts prepare a add-endpoint /tmp/round1/a-add-endpoint` | `/tmp/round1/a-add-endpoint/TASK.md` |
| a | tighten-validation | `node bin/evals.ts prepare a tighten-validation /tmp/round1/a-tighten-validation` | `/tmp/round1/a-tighten-validation/TASK.md` |
| b | add-field | `node bin/evals.ts prepare b add-field /tmp/round1/b-add-field` | `/tmp/round1/b-add-field/TASK.md` |
| b | add-filter | `node bin/evals.ts prepare b add-filter /tmp/round1/b-add-filter` | `/tmp/round1/b-add-filter/TASK.md` |
| b | fix-bug | `node bin/evals.ts prepare b fix-bug /tmp/round1/b-fix-bug` | `/tmp/round1/b-fix-bug/TASK.md` |
| b | add-endpoint | `node bin/evals.ts prepare b add-endpoint /tmp/round1/b-add-endpoint` | `/tmp/round1/b-add-endpoint/TASK.md` |
| b | tighten-validation | `node bin/evals.ts prepare b tighten-validation /tmp/round1/b-tighten-validation` | `/tmp/round1/b-tighten-validation/TASK.md` |

`prepare` refuses a folder that is not empty. It exports the pinned source (stack `a` without `evals/`;
stack `b` with its submodule inlined), makes a new git repository, links dependencies, seeds the bug for
`fix-bug`, builds the hub library on `b`, writes `TASK.md`, and commits all of it as the baseline,
tagged `eval-baseline`. It prints JSON with the folder, the brief and the baseline commit.

### 2. Let the solver work

Give the solver the workspace folder and this instruction, nothing else:

> Your working directory is `<dir>`. Read `TASK.md` there and complete the task it describes. Work only
> inside `<dir>`.

`TASK.md` holds the prompt, where things live in that stack, how to build, run and test it, and how the
work is checked (in general terms; it never names the hidden cases).

Keep the solver away from this harness: the hidden cases live in `evals/ai/tasks/*/cases` of this
repository, and for stack `a` the workspace is a copy of this repository without `evals/`. Run the
solver in a sandbox or container that can read only the workspace (copy the folder in and out if
needed), or at least on a machine without this repository. Record the solver's token count, tool-call
count and wall time if you can; they go into the report.

The solver does not need to commit. The grader compares the folder, committed or not, with the
baseline.

### 3. Grade

```sh
node bin/evals.ts grade <stack> <task> <dir> --port <n> --out <result.json> \
  [--agent <name>] [--solver-tokens <n>] [--tool-calls <n>] [--wall-time <seconds>]
```

For example:

```sh
node bin/evals.ts grade a add-field /tmp/round1/a-add-field --port 9110 --out results/a-add-field-1.json --agent solver-x
node bin/evals.ts grade b add-field /tmp/round1/b-add-field --port 9120 --out results/b-add-field-1.json --agent solver-x   # uses 9120 and 9121
```

It builds into a scratch folder, starts a fresh server with an empty database, runs the hidden cases
then the originals, stops the server, runs the own tests, and writes a grade result (format 1) with
every part, the change summary (files and lines changed against the baseline) and timings. Exit code:
0 resolved, 1 unresolved, 2 harness error (bad arguments, workspace missing). It does not modify the
workspace's files (stack `b` builds its `build/` and hub-library output in place; both are git-ignored).

### 4. Report

```sh
node bin/evals.ts report results [--out report.md]
```

Reads every grade result under the folder and writes a Markdown report: per task and stack, attempts,
resolved, pass@1, FAIL_TO_PASS, PASS_TO_PASS and own tests (attempts with every case passing), and the
solver columns (tokens, tool calls, wall time; blank when not recorded); then per stack, the mean of the
per-task pass@1. Cells read "–" where a task has no attempt yet.

### 5. Judge code quality (separately)

Follow [`judge-rubric.md`](judge-rubric.md): one judge call per attempt with the brief, the diff against
`eval-baseline` and the touched files. Report the judge's mean score in its own column.

## Validation (done, evidence in [`validation/`](validation))

Run on both stacks at the pinned refs:

```sh
node bin/evals.ts check-baseline all all --port 9130 --out validation/baseline
node bin/evals.ts check-reference all --out validation/reference
```

**Baselines: every hidden case fails on the unmodified, prepared workspace of both stacks** (10 of 10
hold). For each stack and task, `check-baseline` prepares a workspace, grades it unchanged and checks
that it builds, that every hidden case was run and failed, that exactly the declared originals fail, and
that the own tests pass or fail as declared:

| Task | Stack a | Stack b |
| --- | --- | --- |
| add-field | holds: hidden 0/2, originals 9/9, own tests pass | holds: hidden 0/2, originals 9/9, own tests pass |
| add-filter | holds: hidden 0/1, originals 9/9, own tests pass | holds: hidden 0/1, originals 9/9, own tests pass |
| fix-bug | holds: hidden 0/1, originals 8/9 (08 fails, declared), own tests fail (declared) | holds: hidden 0/1, originals 8/9 (08 fails, declared), own tests fail (declared: hub-library tests) |
| add-endpoint | holds: hidden 0/1, originals 9/9, own tests pass | holds: hidden 0/1, originals 9/9, own tests pass |
| tighten-validation | holds: hidden 0/2, originals 9/9, own tests pass | holds: hidden 0/2, originals 9/9, own tests pass |

**Reference solutions: every hidden case passes.** [`src/reference`](src/reference) is a small in-memory
implementation of the contract with one behaviour per task (`ReferenceSolutions.standard()`).
`check-reference` grades each task's solution variant (all hidden and all 9 originals must pass) and its
modelled baseline (every hidden case must fail; for `fix-bug`, the seeded OR search): 10 of 10 hold. The
integration tests also check that each solution passes only its own task's hidden cases.

**Real-stack reference**: [`tasks/add-endpoint/reference/stack-a.patch`](tasks/add-endpoint/reference/stack-a.patch)
implements the trickiest task on stack `a` (use case, `Stats` value object, view, route registered
before `{id}`, with unit tests); applied to a prepared workspace it grades as resolved (FAIL_TO_PASS 1/1,
PASS_TO_PASS 9/9, own tests pass). The end-to-end test re-checks it.

Timing on the machine used (one task, including a cold build): stack `a` prepare 0.1 to 0.4 s, grade 7
to 10 s; stack `b` prepare 0.4 to 1 s, grade about 20 s. A full `check-baseline all all` takes about
2.5 minutes.

## Tests of the harness

```sh
npm run typecheck
npm test                 # everything, one file at a time
npm run test:unit        # domain values, task loading, briefs, verdicts, report, config, CLI
npm run test:integration # reference grading (all tasks, cross-task matrix), workspace preparation on a temp repository, dependency copies
npm run test:e2e         # real stack a through the CLI: unmodified add-field is unresolved; add-endpoint with the reference patch is resolved (ports 9140 to 9143)
```

## Manual test instructions

1. `cd evals/ai && npm run setup && node bin/evals.ts list`: both stacks with their pinned commits and
   the five tasks.
2. `node bin/evals.ts prepare a add-endpoint /tmp/m/a`: prints JSON; `/tmp/m/a/TASK.md` exists and
   starts with the task title; `git -C /tmp/m/a status --short` is empty; `ls /tmp/m/a/evals` fails
   (no such folder).
3. `node bin/evals.ts grade a add-endpoint /tmp/m/a --port 9110 --out /tmp/m/a.json; echo $?`: prints
   `UNRESOLVED … FAIL_TO_PASS 0/1 | PASS_TO_PASS 9/9 | own tests pass` and exit code 1.
4. `git -C /tmp/m/a apply $PWD/tasks/add-endpoint/reference/stack-a.patch`, then grade again with
   `--out /tmp/m/a2.json`: prints `RESOLVED` and exit code 0; the JSON lists the 6 changed files.
5. `node bin/evals.ts prepare b fix-bug /tmp/m/b` and grade it with `--port 9120 --out /tmp/m/b.json`: `UNRESOLVED`, with
   `08-search-and-filter.yaml` failing in PASS_TO_PASS and the hub-library tests failing in own tests.
6. `mkdir /tmp/m/results && cp /tmp/m/*.json /tmp/m/results/ && node bin/evals.ts report /tmp/m/results`:
   a Markdown table with pass@1 0.50 for add-endpoint on `a`, 0.00 for fix-bug on `b`, "–" elsewhere.
7. Check nothing is left running: `pgrep -fa 'wrangler|workerd|evals-grade'` shows nothing from these
   runs. Remove `/tmp/m`.

## Layout and object model

```
bin/evals.ts                  CLI entry
stacks.yaml                   pinned sources of each stack
tasks/<id>/task.yaml          prompt, per-stack hints, baseline declaration, fairness notes
tasks/<id>/cases/*.yaml       hidden FAIL_TO_PASS cases (contract case format)
tasks/fix-bug/bugs/*.patch    the seeded bug per stack
tasks/add-endpoint/reference/ real-stack reference patch (stack a)
src/domain/                   value objects: ids, command and suite outcomes, change summary, solver metrics, GradeResult, PassAtK
src/tasks/                    TaskDefinition, TaskLoader, TaskCatalog, TaskBrief (TASK.md)
src/workspace/                SourceTree port (git archive, submodules inlined), DependencyProvisioner, GitWorkspace
src/stacks/                   StackAdapter port; GoHubStack, WorkerStack adapters; WorkspacePreparer; StackRegistry and AdapterTypeRegistry
src/conformance/              CaseSuite over the conformance runner library
src/grading/                  Grader, change inspectors, Verdict policies (baseline, reference)
src/reference/                in-memory reference server and per-task behaviours
src/reporting/                ResultStore, MarkdownReport
src/cli/                      command registry and the six commands
src/harness.ts                composition root
```

`StackAdapter` is the port each prototype implements (`prepareWorkspace`, `build`, `start`, `stop` via
the returned server, `runOwnTests`). To add a stack, implement it, register its adapter type in
`defaultAdapterTypes()`, add it to `stacks.yaml`, add per-stack hints to every task, and run
`check-baseline <stack> all`. To add a task, add `tasks/<id>/task.yaml` and its cases, a behaviour and
solution in `src/reference`, and run both checks.

## Limits

- One real-stack reference patch (stack `a`, add-endpoint). The other tasks are proved solvable by the
  reference-server variants, not by patches to each stack.
- pass@1 from one attempt per task is noisy; run several attempts per task and stack (the report and
  `PassAtK` handle n > 1).
- Hidden cases are HTTP-level only; the own-tests requirement keeps solvers from breaking the stack's
  existing tests, but the judge rubric, not the grader, rewards adding new ones.
- wrangler tries to reach Cloudflare for update checks during `b` runs; it works offline, and the failed
  connections are harmless.
