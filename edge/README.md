# @queerglobal/hub-edge

The hub's ideas from the Go server (`core/entity`, `api/`), rebuilt as a TypeScript library for Cloudflare Workers. It passes the same [conformance suite](../conformance/README.md) as the Go hub when served by a Worker (see the QueerGlobal `qg-application` repository for the app that does this).

Not published to a registry. Consume it from a checkout (`file:` dependency) and run `npm ci && npm run build` in this folder first.

## Entry points

| Import | What | Runs on |
|---|---|---|
| `@queerglobal/hub-edge` | Hub, router, services, domain model, validation, workflow steps, in-memory repository | Workers, Node, browsers |
| `@queerglobal/hub-edge/d1` | `D1AggregateRepository`, `aggregateTableSql`, `d1RepositoryFactory` | Workers (any D1-shaped client) |
| `@queerglobal/hub-edge/yaml` | `parseAggregateDescriptorYaml` | anywhere (bundles a YAML parser) |
| `@queerglobal/hub-edge/vite` | `hubDescriptors()` Vite plugin: `import d from './x.aggregate.yaml'` gives the parsed, checked descriptor at build time | Node (build) |

## Concepts and where they live

| Go hub | Edge | File |
|---|---|---|
| Aggregate YAML (`specType: Aggregate`) | `parseAggregateDescriptor`, same shape plus optional `lifecycle` and `query` blocks | `src/descriptor/aggregate-descriptor.ts` |
| `Schemas` registry | `SchemaRegistry` + `SchemaValidator` port, `CfWorkerSchemaValidator` adapter | `src/validation/` |
| `Task` / `WorkflowStep` / `WorkflowTasks` | `WorkflowStep` port, `StepRegistry`, `Workflow` (precedence order, `onError`, `executionType: async` via `waitUntil`) | `src/workflow/` |
| Target registration | `AggregateRepository` port, `RepositoryRegistry`, D1 and memory adapters | `src/persistence/` |
| `Hub.HandleRequest`, `/<apiName>/<serviceName>` | `Hub`, `PathRouter`, `AggregateEndpoint`, `OperationTable` | `src/http/` |
| (not in Go hub) | `Lifecycle` state machine, `AccessPolicy`, `AggregateService` | `src/domain/`, `src/service/` |

Errors are typed (`src/core/errors.ts`) and turned into status codes in one place (`src/http/error-responder.ts`). Admin auth is a bearer token compared in constant time (`src/auth/`). Clock, ids, logger and background scheduler are injected; there is no global state.

## Why `@cfworker/json-schema` and not Ajv

Ajv compiles schemas to JavaScript with `new Function`, which the Workers runtime forbids. `@cfworker/json-schema` interprets schemas instead, supports draft 2020-12 including `format: uri`, and has no dependencies. Ajv would need a separate build step (standalone code generation) for every schema change.

## Descriptor additions

```yaml
spec:
  lifecycle:                 # optional; default: one public state "active"
    initial: pending
    states: [pending, approved, rejected]
    public: [approved]       # visible to anyone; the first is listed by default
    transitions:
      - { name: approve, from: [pending], to: approved }   # POST /<api>/<service>/<id>/approve
  query:                     # optional
    search: [title, description]   # ?q= words, all must appear (substring, any case)
    filters: [kind]                # ?kind= exact match
  handlers:
    - methods: [GET, POST]
      target: { name: persistResource, type: D1, config: { binding: DB, table: resource } }
```

## Develop

```sh
npm ci
npm run typecheck
npm run test:unit         # Node
npm run test:integration  # workerd + local D1 through @cloudflare/vitest-plugin
npm run build             # dist/ with .d.ts
```
