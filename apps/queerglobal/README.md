# QueerGlobal Resource directory (Go hub)

The Resource directory API from [`aggregates/resource`](../../aggregates/resource/README.md), served by this repository's hub. It passes the shared [conformance suite](../../conformance/README.md).

## Run

```sh
ADMIN_TOKEN=change-me go run ./apps/queerglobal      # from the repository root
curl http://localhost:8080/health
```

Or with Docker (build context is the repository root):

```sh
docker build -f apps/queerglobal/Dockerfile -t queerglobal-hub .
docker run -p 8080:8080 -e ADMIN_TOKEN=change-me -v qg-data:/data queerglobal-hub
```

| Variable | Default | Meaning |
|---|---|---|
| `ADMIN_TOKEN` | (required) | Moderator bearer token; compared in constant time |
| `PORT` | `8080` | Listen port |
| `DB_PATH` | `queerglobal.db` | SQLite file (created if missing; WAL mode) |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated browser origins, or `*` |
| `HUB_CONFIG_DIR` | `apps/queerglobal/hubconfig` | Directory with `hub.yaml`, `aggregates/`, `schemas/` |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |

## How a request flows

1. `middleware.CORS` and `middleware.BodyLimit` (64 KiB) wrap everything; `/health` pings the database.
2. The hub routes `/api/resource[/...]` to the `resource` aggregate ([`hubconfig/aggregates/resource.yaml`](hubconfig/aggregates/resource.yaml)).
3. Inbound steps: `BearerTokenAuth` records an `admin` principal when the token matches (anonymous otherwise); `JSONSchemaValidator` checks `POST /api/resource` bodies against `resource.schema.json` (`when:` limits it to that path) and answers `400 {"error":"validation","details":[...]}`.
4. Target `ResourceDirectory` (registered by name through `api.WithTargetType`) is a `route.Router` that dispatches by method and path template to the `directory` use cases. Methods without a handler get `405` with `Allow`.
5. `directory` applies the access policy and the `Resource` domain transitions (`Approve`, `Reject` return `ErrNotPending` unless pending) and persists through the `resource.Repository` port, implemented by `store` on the hub's `document.Collection` port (SQLite adapter `sqlitestore`).

Packages under `internal/`: `resource` (domain: entity, value objects, errors, repository port), `directory` (use cases, access policy), `store` (repository adapter), `httpapi` (hub target, query parsing, views), `config`, `app` (composition root).

## Tests

```sh
go test ./apps/queerglobal/...                              # unit + integration (httptest, real SQLite file)
(cd conformance/runner && npm ci)
go test -tags e2e -count=1 ./apps/queerglobal/e2e/...       # builds and starts the binary, runs the conformance suite
```

CI: [`.github/workflows/queerglobal.yml`](../../.github/workflows/queerglobal.yml). Manual steps: [`docs/manual-test-steps.md`](../../docs/manual-test-steps.md).
