/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { parseAggregateDescriptor } from '../descriptor/aggregate-descriptor.js';

/** The part of a Vite plugin this module implements (kept structural so `vite` stays an optional peer). */
export interface HubDescriptorPlugin {
  readonly name: string;
  readonly enforce: 'pre';
  load(this: { addWatchFile(id: string): void }, id: string): Promise<string | undefined>;
}

/**
 * Vite plugin: `import resource from './resource.aggregate.yaml'` yields the
 * descriptor as a plain object. The YAML is parsed and checked at build time,
 * so Workers ship neither a YAML parser nor a broken descriptor.
 */
export function hubDescriptors(options: { readonly pattern?: RegExp } = {}): HubDescriptorPlugin {
  const pattern = options.pattern ?? /\.aggregate\.ya?ml$/u;
  return {
    name: 'hub-edge:descriptors',
    enforce: 'pre',
    async load(id) {
      const file = id.split('?')[0] ?? id;
      if (!pattern.test(file)) return undefined;
      this.addWatchFile(file);
      const document: unknown = parse(await readFile(file, 'utf8'));
      parseAggregateDescriptor(document);
      return `export default ${JSON.stringify(document)};`;
    },
  };
}
