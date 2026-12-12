# Edge or server: choosing a version of the hub, and when to move up

As of 12 December 2026.

This repository holds two versions of the hub. Both run the same aggregates from the same files, so an app can start on the small one and move an aggregate to the big one without changing its screens or its data.

| | Edge version (`edge/`) | Server version (the Go code at the root) |
| --- | --- | --- |
| Status | Planned. Built as part of the QueerGlobal prototype ([stack spike](https://github.com/gk-queer-global/qg-docs/blob/claude/project-thread-varrr5/architecture/2026-12-stack-spike.md)). | Exists. Builds and passes its tests; saves no data yet, because every storage target in the example is `Noop`. |
| Language for steps | TypeScript | Go, plus any language through remote tasks over HTTP (the Python service in `integrations/python` is the working example) |
| Runs on | A Cloudflare Worker, inside the app | Its own always-on server: Railway, or Cloudflare Containers on the $5 a month Workers Paid plan |
| Stores data in | Cloudflare D1 (SQLite), through a D1 adapter | D1 too, through the remote HTTP target writing to the app's private `/internal/<aggregate>` route, so there is still one database |
| Hosting cost | Cloudflare's free tier | An always-on server |
| Best for | One or two people, one language, a prototype | Several contributors working in different languages |

## What both versions share

- **Aggregate files.** An aggregate (a main record with everything nested inside it, such as a Resource) is described by a JSON Schema file, draft 2020-12, and an aggregate YAML file with one handler per HTTP method. `example/recipe-app` is the reference. The edge version reads these files with @cfworker/json-schema, because Workers cannot run the generated code that the usual validator (Ajv) relies on.
- **Pipeline.** Each handler runs ordered inbound steps, one target (the store) and ordered outbound steps. In the edge version these are the `WorkflowStep` and `AggregateRepository` interfaces; in Go they are the existing task and target types. This is ports and adapters (hexagonal architecture): the core talks to the outside only through interfaces.
- **Routes.** `/api/<aggregate>` with GET, POST, PUT and DELETE.
- **A conformance suite.** `conformance/` holds HTTP test cases written as data (a request and the expected status and body), run against the recipe example on both versions in CI. If both versions pass, an aggregate behaves the same after it moves. This is the contract test idea applied to two implementations of one contract.

## When to move an aggregate to the server version

Move when any one of these is true:

1. Two or more people contribute to the backend regularly, and at least one wants to write steps in a language other than TypeScript.
2. A step needs something Workers cannot run, such as a Python library for image or text processing.
3. One aggregate needs to deploy or scale on its own schedule.

If none is true, stay on the edge version. The server version costs an always-on host and one more thing to keep patched.

## How to move one aggregate

This is the strangler fig pattern: the new part grows beside the old one and takes over piece by piece.

1. **Get the server ready once.** Upgrade to a current Go release, add sign-in and permissions ([GKT-1937](https://linear.app/gkt/issue/GKT-1937) hub-framework: write an ADR for identity and authorization before it serves user data), settle the module path ([GKT-1939](https://linear.app/gkt/issue/GKT-1939) gk-queer-global Go repos: decide the Go module path (still github.com/QueerGlobal/...)), and teach the remote HTTP target to send the app's shared write secret as a header. Today it sends only `Content-Type` and an allowlist of the incoming request's headers (`service/remoteforward/forward_headers.go`). Storage ([GKT-1935](https://linear.app/gkt/issue/GKT-1935) hub-framework: choose where aggregate data is stored before any real data) is settled by writing to D1 through the app.
2. **Deploy it** at hub.staging.grandkru.com ([GKT-1462](https://linear.app/gkt/issue/GKT-1462) hub-framework: deploy hub-app and python-handler on Railway at hub.staging.grandkru.com).
3. **Security review before the move.** A second person who did not build the move reviews the private door below, how its secret is rotated, the server's sign-in and permissions, and walks the new path through STRIDE (spoofing, tampering, repudiation, information disclosure, denial of service, elevation of privilege). Nothing moves until that review is written up and its findings are fixed or ticketed.
4. **Open the private door for that aggregate.** The app's `/internal/<aggregate>` route fails closed: the Worker checks the shared secret (`INTERNAL_WRITE_SECRET`) on every request, on every hostname, with a constant-time comparison, and returns 401 without it. The Worker's `workers.dev` address and preview URLs stay off (`workers_dev = false`, `preview_urls = false`).
5. **Switch the adapter.** In the app, set that aggregate's repository from the D1 adapter to the hub adapter, which sends its requests to the server version. Run the conformance suite against staging.
6. **Move the steps.** Contributors rewrite that aggregate's steps in their own language as remote tasks. The server runs them and saves through the private door into D1.
7. **Repeat** for other aggregates only where one of the three reasons above holds.

```text
Edge:    Screen -> /api/resource -> edge steps -> D1 adapter -------------------> D1
Server:  Screen -> /api/resource -> hub adapter -> server (steps in any language)
                                                     `-> remote HTTP target -> /internal/resource -> D1
```

## How to move back

Set the aggregate's repository back to the D1 adapter. The data never left D1, so nothing needs copying. Port any steps that were written in another language back to TypeScript first.

## Living in one repository

- **CI.** Each version has its own job, filtered by path: the Go jobs run on changes outside `edge/`, the edge job on changes inside it, and the conformance job on any change to either version or to `conformance/`.
- **Dependabot.** One entry for Go modules at the root and one for npm in `edge/`.
- **Releases.** The Go module keeps plain `vX.Y.Z` tags. The edge package uses `edge-vX.Y.Z` tags, so the Go tooling never reads them as Go module versions.
- **Go tooling.** `go build ./...` skips folders without `.go` files, but some npm packages ship `.go` files inside `node_modules`. Keep `edge/node_modules` out of the Go build by giving `edge/` its own `go.mod`, which makes Go treat it as a separate module and skip it.

## Security checks for both versions

- **Dependencies.** Run `govulncheck ./...` in CI for the Go version, which reports only problems in code the hub actually calls, and `npm audit` for `edge/`. Clear the open Dependabot alerts on main before either version serves real data.
- **Code scanning.** Run a code scanner on every pull request (Semgrep Community Edition or its open fork Opengrep).
- **Second reviewer.** Changes to sign-in, permissions, secrets, the remote HTTP target or the conformance suite's auth tests need a reviewer who did not write them; for now that is the hub's original author.
- **Checklist.** Before either version serves members, review it against OWASP ASVS 5.0: Level 1 overall, Level 2 for sign-in, sessions and access control.

## Further reading

- [Strangler Fig](https://www.martinfowler.com/bliki/StranglerFigApplication.html), Martin Fowler
- [Contract Test](https://martinfowler.com/bliki/ContractTest.html), Martin Fowler
- [Hexagonal architecture (ports and adapters)](https://en.wikipedia.org/wiki/Hexagonal_architecture_(software)), Wikipedia
- [@cfworker/json-schema](https://cdn.jsdelivr.net/npm/@cfworker/json-schema@4.1.1/README.md)
- [OWASP ASVS](https://github.com/OWASP/ASVS), version 5.0.0
- [Threat Modeling Cheat Sheet (STRIDE)](https://cheatsheetseries.owasp.org/cheatsheets/Threat_Modeling_Cheat_Sheet.html), OWASP
- [govulncheck](https://pkg.go.dev/golang.org/x/vuln/cmd/govulncheck), Go team
- [Cloudflare Containers pricing](https://developers.cloudflare.com/containers/pricing/)
