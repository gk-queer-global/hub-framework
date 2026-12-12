import { Validator, type OutputUnit, type Schema } from '@cfworker/json-schema';
import type { ValidationIssue } from '../core/errors.js';
import type { SchemaValidator, SchemaValidatorFactory, ValidationResult } from './schema-validator.js';

/**
 * Keywords whose failure only says "a child failed"; the child's own error
 * carries the useful detail, so these are dropped from the issue list.
 */
const AGGREGATE_KEYWORDS: ReadonlySet<string> = new Set([
  'properties',
  'patternProperties',
  'items',
  'prefixItems',
  'contains',
  'allOf',
  'anyOf',
  'oneOf',
  'not',
  'if',
  'then',
  'else',
  '$ref',
  '$dynamicRef',
  'dependentSchemas',
  'unevaluatedItems',
  'false',
]);

type Node = Readonly<Record<string, unknown>>;

/** Builds one issue (or several) from a failed keyword. */
type IssueBuilder = (context: { instancePath: string; keywordValue: unknown; schemaNode: Node; instance: unknown }) => ValidationIssue[];

const describe = (path: string): string => (path === '' ? 'The document' : `"${path.slice(1).replaceAll('/', '.')}"`);

/**
 * Turns keyword failures into readable sentences, one entry per keyword.
 * A registry rather than a switch, so new keywords are a one-line addition.
 */
const ISSUE_BUILDERS: Readonly<Record<string, IssueBuilder>> = {
  required: ({ instancePath, keywordValue, instance }) =>
    (Array.isArray(keywordValue) ? (keywordValue as string[]) : [])
      .filter((name) => !(typeof instance === 'object' && instance !== null && name in instance))
      .map((name) => ({ path: `${instancePath}/${name}`, keyword: 'required', message: `${describe(`${instancePath}/${name}`)} is required.` })),
  additionalProperties: ({ instancePath, schemaNode, instance }) => {
    const allowed = new Set(Object.keys((schemaNode['properties'] as Node | undefined) ?? {}));
    const keys = typeof instance === 'object' && instance !== null ? Object.keys(instance) : [];
    return keys
      .filter((key) => !allowed.has(key))
      .map((key) => ({ path: `${instancePath}/${key}`, keyword: 'additionalProperties', message: `${describe(`${instancePath}/${key}`)} is not an allowed field.` }));
  },
  minLength: ({ instancePath, keywordValue }) => [
    { path: instancePath, keyword: 'minLength', message: `${describe(instancePath)} must be at least ${String(keywordValue)} characters long.` },
  ],
  maxLength: ({ instancePath, keywordValue }) => [
    { path: instancePath, keyword: 'maxLength', message: `${describe(instancePath)} must be at most ${String(keywordValue)} characters long.` },
  ],
  enum: ({ instancePath, keywordValue }) => [
    {
      path: instancePath,
      keyword: 'enum',
      message: `${describe(instancePath)} must be one of: ${(Array.isArray(keywordValue) ? keywordValue : []).join(', ')}.`,
    },
  ],
  pattern: ({ instancePath, keywordValue }) => [
    { path: instancePath, keyword: 'pattern', message: `${describe(instancePath)} must match the pattern ${String(keywordValue)}.` },
  ],
  format: ({ instancePath, keywordValue }) => [
    { path: instancePath, keyword: 'format', message: `${describe(instancePath)} must be a valid ${String(keywordValue)}.` },
  ],
  type: ({ instancePath, keywordValue }) => [
    { path: instancePath, keyword: 'type', message: `${describe(instancePath)} must be of type ${[keywordValue].flat().join(' or ')}.` },
  ],
};

/**
 * {@link SchemaValidator} backed by `@cfworker/json-schema`, which interprets
 * schemas instead of generating code. Workers forbid `eval` and
 * `new Function`, which Ajv's runtime compilation needs, so this validator
 * runs unchanged in workerd, Node and browsers.
 */
export class CfWorkerSchemaValidator implements SchemaValidator {
  readonly #validator: Validator;

  constructor(private readonly schema: Node) {
    const draft = String(schema['$schema'] ?? '').includes('2019-09') ? '2019-09' : '2020-12';
    this.#validator = new Validator(schema as Schema, draft, false);
  }

  validate(document: unknown): ValidationResult {
    const result = this.#validator.validate(document);
    if (result.valid) return { valid: true };
    const issues = result.errors.flatMap((error) => this.#toIssues(error, document));
    const unique = new Map(issues.map((issue) => [`${issue.path}|${issue.keyword}`, issue]));
    return { valid: false, issues: unique.size > 0 ? [...unique.values()] : [{ path: '', keyword: 'schema', message: 'The document does not match the schema.' }] };
  }

  #toIssues(error: OutputUnit, document: unknown): ValidationIssue[] {
    if (AGGREGATE_KEYWORDS.has(error.keyword)) return [];
    const instancePath = error.instanceLocation.replace(/^#/u, '');
    const schemaPath = error.keywordLocation.replace(/^#/u, '').split('/').slice(1);
    const keywordValue = resolvePointer(this.schema, schemaPath);
    const schemaNode = (resolvePointer(this.schema, schemaPath.slice(0, -1)) as Node | undefined) ?? {};
    const instance = resolvePointer(document, instancePath.split('/').slice(1));
    const build = ISSUE_BUILDERS[error.keyword];
    if (build) return build({ instancePath, keywordValue, schemaNode, instance });
    return [{ path: instancePath, keyword: error.keyword, message: error.error }];
  }
}

/** Factory for {@link CfWorkerSchemaValidator}. */
export class CfWorkerSchemaValidatorFactory implements SchemaValidatorFactory {
  create(schema: Node): SchemaValidator {
    return new CfWorkerSchemaValidator(schema);
  }
}

function resolvePointer(value: unknown, segments: readonly string[]): unknown {
  let current = value;
  for (const raw of segments) {
    const segment = decodeURIComponent(raw).replaceAll('~1', '/').replaceAll('~0', '~');
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}
