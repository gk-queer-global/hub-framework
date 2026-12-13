#!/usr/bin/env node
/**
 * Runs the conformance reference server (in-memory, conformance/runner/test/support)
 * behind a fixed port so it can be started as a separate process, like a real
 * stack. Usage: PORT=18080 ADMIN_TOKEN=t node test/support/serve-reference.ts
 */
import { createServer, request } from 'node:http';
import { ReferenceServer } from '../../../../conformance/runner/test/support/reference-server.ts';

const port = Number(process.env.PORT ?? 18080);
const reference = new ReferenceServer(process.env.ADMIN_TOKEN ?? 'test-token');
const target = new URL(await reference.start());
const delayMs = Number(process.env.START_DELAY_MS ?? 0);
if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));

const proxy = createServer((req, res) => {
  const upstream = request({ host: target.hostname, port: target.port, method: req.method, path: req.url, headers: req.headers }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(upstream);
});
proxy.listen(port, '127.0.0.1', () => console.log(`reference server on ${port}`));
const stop = () => proxy.close(() => void reference.stop().then(() => process.exit(0)));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
