#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { StaticSiteServer } from '../src/adapters/static-site-server.ts';

const { values } = parseArgs({ options: { root: { type: 'string' }, port: { type: 'string', default: '8081' } } });
if (!values.root) {
  console.error('usage: static-server.ts --root <build dir> [--port 8081]');
  process.exit(2);
}
const server = new StaticSiteServer(values.root);
console.log(`serving ${values.root} at ${await server.start(Number(values.port))}`);
const stop = () => void server.stop().then(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
