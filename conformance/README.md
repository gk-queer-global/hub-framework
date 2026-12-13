# Conformance suite

One set of HTTP checks, written as data, that every version of the hub must pass. It is how the Go server version and the TypeScript edge version prove they behave the same, following Martin Fowler's [contract test](https://martinfowler.com/bliki/ContractTest.html) idea.

## Run it

```sh
cd conformance/runner
npm ci
ADMIN_TOKEN=<token the server was started with> \
  node bin/conformance.ts --base-url http://localhost:8080 --cases ../cases --report report.json
```

Exit code 0 means every case passed. `--report` writes a JSON report (per case and step: pass or fail, status, latency in milliseconds) that the evaluation harness reads.

## The contract

All bodies are JSON (`Content-Type: application/json`). Admin requests carry `Authorization: Bearer <ADMIN_TOKEN>`. Ids are UUID strings. Times are RFC 3339 in UTC.

| Request | Who | Result |
|---|---|---|
| `GET /health` | anyone | `200` |
| `POST /api/resource` with a body matching [`resource.schema.json`](../aggregates/resource/resource.schema.json) | anyone | `201`, the stored record with `status: "pending"` |
| `POST /api/resource` with a body that fails the schema (missing or bad field, unknown field such as `status`) | anyone | `400`, `{"error": "validation", "details": [ ...at least one entry ]}` |
| `GET /api/resource` | anyone | `200`, `{"items": [...], "total": n}` with approved records only, newest first (when two share a `createdAt`, the later submission comes first) |
| `GET /api/resource?q=<words>` | anyone | approved records whose title or description contains every word, ignoring case |
| `GET /api/resource?kind=<kind>` | anyone | approved records of that kind |
| `GET /api/resource?status=pending` (or `rejected`) | admin | records with that status; `401` without a valid admin token |
| `GET /api/resource/<id>` | anyone | `200` when approved; `404` when pending, rejected or unknown |
| `GET /api/resource/<id>` | admin | `200` whatever the status |
| `POST /api/resource/<id>/approve` or `/reject` | admin | `200` and the updated record; `401` without a valid admin token; `404` unknown id; `409` when the record is not pending |
| `DELETE /api/resource/<id>` | anyone | `405` (records are never deleted in the prototype) |

`401` and `404` bodies are `{"error": "<short code>"}`. Error bodies never contain stack traces.

## Writing cases

Each file in `cases/` holds one case: a name and ordered steps. A step sends one request and checks the response.

```yaml
name: submitted resource starts as pending
steps:
  - name: submit
    request:
      method: POST
      path: /api/resource
      json: { title: "Clinic ${RUN_ID}", kind: medical }
    expect:
      status: 201
      json: { status: pending, title: "Clinic ${RUN_ID}", id: { $type: string } }
    save: { resourceId: id }
```

- `${NAME}` is replaced from saved values, then from the environment. `${RUN_ID}` is unique per run and `${CASE_ID}` unique per case and run, so cases can run against a database that already has data. Use `${CASE_ID}` when a step counts results, so records from other cases in the same run don't match.
- `expect.json` is a subset match: every key listed must match, other keys are ignored.
- Matchers: `{ $type: string | number | boolean | object | array | null }`, `{ $regex: "..." }`, `{ $length: n }`, `{ $contains: <subset> }` (an array has an element matching), `{ $notContains: <subset> }`, `{ $minLength: n }`.
- `save` maps a name to a dot path in the response body (`items.0.id`).
- `auth: admin` on a request adds the admin bearer token; `auth: wrong` adds a wrong one.
