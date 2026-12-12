# Resource aggregate

The one aggregate both hub versions implement for the prototype comparison.

- `resource.schema.json`: what a member may submit (JSON Schema draft 2020-12). Unknown fields are refused, so a member cannot set `id`, `status` or timestamps.
- Stored record = submission + `id` (UUID string), `status` (`pending`, `approved` or `rejected`), `createdAt` and `updatedAt` (RFC 3339 UTC).
- Behaviour is defined by the HTTP contract in [`../../conformance/README.md`](../../conformance/README.md) and checked by the cases in [`../../conformance/cases`](../../conformance/cases).
