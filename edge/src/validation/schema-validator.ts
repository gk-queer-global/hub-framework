import type { ValidationIssue } from '../core/errors.js';

/** The outcome of checking one document against a schema. */
export type ValidationResult =
  | { readonly valid: true }
  | { readonly valid: false; readonly issues: readonly ValidationIssue[] };

/** Port: checks documents against one JSON Schema. */
export interface SchemaValidator {
  validate(document: unknown): ValidationResult;
}

/** Port: builds a validator for a JSON Schema object. */
export interface SchemaValidatorFactory {
  create(schema: Readonly<Record<string, unknown>>): SchemaValidator;
}
