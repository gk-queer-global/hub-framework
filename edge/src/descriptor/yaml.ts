import { parse } from 'yaml';
import { parseAggregateDescriptor, type AggregateDescriptor } from './aggregate-descriptor.js';

/**
 * Parses an aggregate descriptor written in YAML. Kept in its own entry point
 * (`@queerglobal/hub-edge/yaml`) so Workers that load descriptors at build
 * time do not bundle a YAML parser.
 */
export function parseAggregateDescriptorYaml(text: string): AggregateDescriptor {
  return parseAggregateDescriptor(parse(text));
}
