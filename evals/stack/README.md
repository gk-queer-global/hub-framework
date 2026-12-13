# Stack evaluation suite (`evals/stack`)

Measures two or more implementations ("stacks") of the same app the same way, so a stack decision can rest on measured numbers. Each stack is described in a YAML file; every measurement reads only that description, so adding a stack means writing one file, not changing code.

The suite was written to compare:

- **A, existing stack**: the Go hub app `apps/queerglobal` (SQLite, pure Go) plus the Create React App frontend `qg-frontend-v2` ([stacks/a-go-hub.yaml](stacks/a-go-hub.yaml)).
- **B, proposed stack**: `qg-application`, React Router framework mode in one Cloudflare Worker with D1, measured locally under `wrangler dev` ([stacks/b-react-router-workers.yaml](stacks/b-react-router-workers.yaml)).

Results of each full run are kept in `results/<date>/` (`results.json` with every number, `report.md` with one table per measurement).

## What it measures

| # | Measurement (id) | Method | Source |
|---|---|---|---|
| 1 | Functional parity (`functional-parity`) | The hub conformance runner sends every case in `conformance/cases` to the running stack, after the fixture is loaded. | [Martin Fowler, ContractTest](https://martinfowler.com/bliki/ContractTest.html) |
| 2 | API latency and throughput (`latency-throughput`) | Four endpoints (list, two-word search, get by id, write), each under two load models. **Fixed rate** (open model): this package's generator sends at a constant rate and measures latency from each request's *intended* send time, so a stalled server's queueing delay is counted instead of hidden. **Max throughput** (closed model): autocannon with a fixed number of connections. One warm-up run discarded, then N repetitions; reported as median (min–max). p50/p95/p99/max from an HDR histogram. | [Gil Tene, How NOT to Measure Latency](https://www.infoq.com/presentations/latency-response-time/), [wrk2](https://github.com/giltene/wrk2), [autocannon](https://github.com/mcollina/autocannon), [HdrHistogram](https://hdrhistogram.github.io/HdrHistogram/) |
| 2b | Page route (`page-route`) | Same load models on one HTML route per stack. **Not like-for-like**: A's page is a static HTML shell (data comes later from the API), B's is server-rendered with data. | as above |
| 3 | Cold start (`cold-start`) | Reset to an empty, migrated database (not timed), then time from spawning the start command to the first 200 on `/health` (polled every 5 ms). N runs, median and nearest-rank p90. | [Hyndman and Fan 1996](https://doi.org/10.1080/00031305.1996.10473566) |
| 4 | Resource use (`resource-use`) | VmRSS and CPU time of every process in the server's tree, from `/proc`, idle and during a max-throughput run; peak, steady (median of the second half of the load window) and CPU cores, per process role. | [proc(5)](https://man7.org/linux/man-pages/man5/proc.5.html) |
| 5 | Size (`size`) | Built artifacts: raw bytes and per-file gzip level 9 (close to what a CDN sends). | [RFC 1952](https://www.rfc-editor.org/rfc/rfc1952) |
| 6 | Security (`security`) | `npm audit --json` per lockfile; Semgrep CE on the prototype code; `govulncheck` on the Go module (call-graph aware: "called" = high). Counts by severity; every high/critical finding listed with its location. | [npm audit](https://docs.npmjs.com/cli/commands/npm-audit), [Semgrep CE](https://semgrep.dev/docs/getting-started/quickstart-oss), [semgrep-rules](https://github.com/semgrep/semgrep-rules), [govulncheck](https://go.dev/doc/tutorial/govulncheck) |
| 7 | Setup time (`setup-time`) | A new empty directory and empty Go/npm caches per run; fresh `git clone` of the pushed branch, install, build, migrate, start; ends at the first 200 on `/health`. | [Twelve-Factor, Build release run](https://12factor.net/build-release-run) |
| 8 | Maintenance surface (`maintenance-surface`) | Code lines per category (source/tests/config) and per part of the code, with scc when installed (else the built-in counter); direct and total dependencies from `go.mod`/`go list -m all` and `package.json`/`package-lock.json`; running parts in production; languages. | [scc](https://github.com/boyter/scc), [go list -m](https://go.dev/ref/mod#go-list-m), [package-lock.json](https://docs.npmjs.com/cli/configuring-npm/package-lock-json) |
| 9 | Test suites (`test-suites`) | Each stack's own suites, run once each; test count and wall time per suite and per layer of the test pyramid. | [The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html) |

### Coordinated omission, and how each generator handles it

A load generator that waits for a response before sending the next request stops sending while the server stalls, so the stall shows up as one slow request instead of the many requests that would have queued behind it. Gil Tene calls this coordinated omission. This suite handles it as follows:

- **Fixed-rate runs** use `ConstantRateLoadGenerator` (this package). Request *i* is due at `start + i / rate`, sent whether or not earlier requests have answered (up to a connection cap; over the cap it waits in the agent's queue, and that wait is counted), and its latency is measured from the due time. That is the correction wrk2 applies. The latency from the actual send time is also kept (`serviceLatency` in results.json). Timer granularity (about 1 ms) adds up to about 1 ms to every measured latency, equally for every stack.
- **Max-throughput runs** use autocannon without a rate. There is no intended schedule in a closed model, so their latency is service time at saturation, not a coordinated-omission-free number; read them for throughput.
- autocannon's own fixed-rate mode was not used. In autocannon 9 (lib/run.js) the correction calls `recordValueWithExpectedInterval(responseTime, Math.ceil(1 / rate))`, where `rate` is requests per second per connection and `responseTime` is in milliseconds, so the expected interval is always 1 ms instead of `1000 / rate` ms. Its rate limit is also a per-second budget, which sends in bursts instead of evenly.

## Run it

Prerequisites: Node 22.18 or later, Go, git. Optional tools that add measurements when present: `scc` (line counts; built-in counter otherwise), `semgrep`, `govulncheck`. Both prototypes must be checked out (see the stack files' `variables` for the paths; override any of them with an environment variable of the same name).

1. Install the package's dependencies:
   ```sh
   cd evals/stack && npm ci
   ```
2. Install the conformance runner's dependencies (the parity measurement and the tests use it):
   ```sh
   (cd ../../conformance/runner && npm ci)
   ```
3. Optional scanners and counter:
   ```sh
   go install github.com/boyter/scc/v3@latest
   go install golang.org/x/vuln/cmd/govulncheck@latest
   python3 -m venv ~/.venvs/semgrep && ~/.venvs/semgrep/bin/pip install semgrep
   git clone --depth 1 https://github.com/semgrep/semgrep-rules.git /tmp/semgrep-rules
   ```
   If the Semgrep registry (semgrep.dev) is reachable you can pass `--semgrep-config p/default` instead of the local rule folders.
4. Make sure ports 8080, 8081 and 8787 are free (the suite refuses to start on a port another process holds; it never stops processes it did not start).
5. Run the full evaluation (about an hour, most of it setup-time runs and load tests):
   ```sh
   PATH=$HOME/go/bin:$PATH SEMGREP_BIN=$HOME/.venvs/semgrep/bin/semgrep \
   node bin/stack-eval.ts \
     --stack stacks/a-go-hub.yaml --stack stacks/b-react-router-workers.yaml \
     --profile full --out results/$(date +%F) \
     --semgrep-config /tmp/semgrep-rules/go --semgrep-config /tmp/semgrep-rules/typescript \
     --semgrep-config /tmp/semgrep-rules/javascript --semgrep-config /tmp/semgrep-rules/generic/secrets
   ```
   Useful flags: `--only latency-throughput,cold-start` (a subset), `--skip-build` (reuse built artifacts), `--profile smoke` (tiny durations, for checking a stack file), `--verbose` (echo command output), `--work-dir <dir>` (scratch files), `--merge-into` (with `--only`: re-run some measurements and fold them into the `results.json` already in `--out`; the report lists them under Amendments).
6. Read `results/<date>/report.md`. While a run is going, `results/<date>/results.partial.json` holds everything measured so far.

What the run does, in order: builds every stack; static measurements (size, maintenance surface, security); cold start; then, one stack at a time, resets it, starts it, loads the fixture (500 approved and 50 pending resources through the public API and admin approval, same seed for every stack) and runs parity, resource use, page route and latency; finally the test suites and the setup-time runs.

### Run the suite's own tests

```sh
npm run typecheck
npm run test:unit          # metrics math, percentiles, config parsing, parsers, renderer, orchestration with fakes
npm run test:integration   # against the conformance reference server (in-process and as a spawned process)
npm run test:e2e           # one tiny real run of the CLI against stack A (needs Go; port 8080 free)
```

## Manual test steps

Use these to check the suite by hand after a change.

1. **Smoke run against stack A.** Build the binary: `mkdir -p /tmp/stack-eval && (cd ../.. && CGO_ENABLED=0 go build -o /tmp/stack-eval/queerglobal ./apps/queerglobal)`. Run `node bin/stack-eval.ts --stack stacks/a-go-hub.yaml --profile smoke --skip-build --only cold-start,functional-parity,latency-throughput --out /tmp/smoke-a`. Expect: the log ends with `wrote .../results.json and report.md` and no `failed:` line; `/tmp/smoke-a/report.md` shows `| Cases passed | cases | 9 |` and every `errors (all runs)` row is 0.
2. **Smoke run against stack B.** In `qg-application` run `npm run build`. Then `node bin/stack-eval.ts --stack stacks/b-react-router-workers.yaml --profile smoke --skip-build --only cold-start,functional-parity,resource-use --out /tmp/smoke-b`. Expect: 9 cases passed; the resource table lists separate rows for workerd, wrangler (node) and esbuild.
3. **Port safety.** Start anything on port 8080 (for example `python3 -m http.server 8080`), repeat step 1. Expect: each live and cold measurement fails with "port of http://127.0.0.1:8080 is already in use by a process this run did not start", and your process is still running afterwards. Stop it.
4. **No leftovers.** After any run, `pgrep -a -f 'queerglobal|workerd|wrangler|static-server'` prints nothing.
5. **Report shape.** Open a full run's `report.md`: every measurement has a Method line, a table with one column per stack, units in the Unit column, "median (min–max)" where there were repetitions, the stack notes (B's cold-start note says it is not the production cold start) and a Caveats section.

## Add a stack

1. Copy one of the files in `stacks/` and give it a new `id` (letters, digits, `-`, `_`).
2. Fill in the fields. Only `id`, `name`, `adminToken` and `server` are required; a measurement whose fields are missing reports "skipped" for that stack.

   | Field | Used by | Meaning |
   |---|---|---|
   | `variables` | all | Defaults for `${NAME}` placeholders; an environment variable of the same name wins. `${CONFIG_DIR}` is the file's directory. `${WORK_DIR}`, `${SETUP_DIR}` and `${REPORT_FILE}` are filled in at run time. |
   | `server` | live, cold start | `cwd`, `run` (use `exec` so the shell is replaced), `env`, `baseUrl`, `healthPath` (default `/health`), `readyTimeoutMs`. The server must implement the contract in `conformance/README.md`. |
   | `build` | all | Commands run once before measuring. |
   | `reset` | live, cold start | Commands that give the server an empty, migrated database. |
   | `processRoles` | resource use | `label` and kernel command name (`comm`, as in `/proc/<pid>/comm`) for each kind of process in the server's tree; anything unmatched is reported as "other". |
   | `pageRoute` | page route | `path`, a `label` saying what the page does, and an optional separate `server` (for a static frontend). |
   | `size` | size | Artifacts: `kind` `file` (raw bytes), `gzip-file`, or `gzip-glob` (`path` + `include` globs), with optional `prepare` commands. |
   | `sourceRoots` | maintenance | Parts of the code (`label`, `root`) with `source`, `tests`, `config` globs and `exclude`. A file counts once: tests before config before source, earlier roots first. |
   | `dependencies` | maintenance | `kind` `go-module` or `npm`, `path` to the directory holding the manifest. |
   | `productionParts` | maintenance | What must run in production (`name`, `kind`, `note`). |
   | `security` | security | Targets: `scanner` (`npm-audit`, `semgrep`, `govulncheck`), `label`, `paths`. |
   | `setup` | setup time | Parts, each a list of `steps` run in `${SETUP_DIR}` with empty caches, and an optional `start` server whose first 200 ends the part. |
   | `testSuites` | test suites | `name`, `layer` (`typecheck`, `unit`, `integration`, `e2e`), `cwd`, `run`, `parser` (`go-test-json`, `jest-json`, `vitest-json`, `text-summary`, `exit-code`). Write machine-readable reports to `${REPORT_FILE}`. |
   | `versionProbes` | report | Commands whose output names a tool version, listed with the environment. |
   | `annotations` | report | Notes per measurement id (for example a vendor's published claim), plus `caveats`. |
3. Check it parses and runs: `node bin/stack-eval.ts --stack stacks/<new>.yaml --profile smoke --skip-build --out /tmp/smoke-new`.
4. Add it to the full run with another `--stack` flag.

## Add a measurement

Implement `Measurement` (`src/measurements/measurement.ts`): an `id`, a `title`, a `phase` (`static`, `cold`, `live` or `isolated`), a one-paragraph `method`, at least one `source`, and `measure(stack, context)` returning `StackOutcomes.ok(metrics, notes)`. Use `Metrics.sampled` for repeated values so the report shows median and spread. Register it in `defaultRegistry()` (`src/catalog.ts`), add a unit test for its arithmetic and an integration test against the reference server, and list it in the table above. New tools go behind a port (see `src/ports/`) or a registry (`ScannerRegistry`, `TestReportParserRegistry`, `DependencyCounter`) rather than a branch in the measurement.

## Design

- `src/domain`: value objects (`Sample`, `LatencyRecorder`, `Metric`, `StackOutcome`, `StackUnderTest`).
- `src/config`: YAML loading with field-path errors (`StackConfigLoader`, `ConfigReader`, `TemplateString`).
- `src/ports` and `src/adapters`: `CommandRunner`, `ProcessSupervisor` (process groups, port checks, health polling), `ProcessSampler` (`/proc`), `LoadGenerator` (autocannon closed model; built-in open model), a static file server.
- `src/fixture`: the seeded data set and its loader (public API plus admin approval only).
- `src/measurements`: one class per measurement, collected in a `MeasurementRegistry`; scanners, line counters, dependency readers and test-report parsers are registries of small classes.
- `src/orchestration`: `EvaluationRun` (build, phases, one live server per stack at a time), settings profiles, environment probe.
- `src/report`: `JsonResultWriter` and `MarkdownReportRenderer`.

## Limits to keep in mind

- Everything runs on one machine: the load generator and the server share CPUs.
- Stack B runs under `wrangler dev` (workerd with Miniflare's local D1). That is not Cloudflare's production edge: no network hop to a Cloudflare location, no D1 primary elsewhere, and the local dev processes (wrangler's Node process, Miniflare's entry workerd) do not exist in production.
- Setup time includes downloads through this machine's network, so absolute values vary; compare stacks within one run.
