import { readFile, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.map': 'application/json',
};

/**
 * Serves a built single-page app from memory-cached files, falling back to
 * index.html for unknown paths (as a CDN rewrite would). It stands in for a
 * static host so a client-rendered frontend has a page route to measure.
 */
export class StaticSiteServer {
  readonly #root: string;
  readonly #cache = new Map<string, { body: Buffer; type: string }>();
  #server: Server | undefined;

  constructor(root: string) {
    this.#root = resolve(root);
  }

  async start(port: number, host = '127.0.0.1'): Promise<string> {
    this.#server = createServer((req, res) => {
      void this.#file(new URL(req.url ?? '/', 'http://local').pathname).then((file) => {
        if (req.url === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"status":"ok"}'); return; }
        if (!file) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': file.type, 'content-length': file.body.length });
        res.end(file.body);
      });
    });
    await new Promise<void>((r) => this.#server!.listen(port, host, r));
    return `http://${host}:${(this.#server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((r) => this.#server?.close(() => r()) ?? r());
  }

  async #file(pathname: string): Promise<{ body: Buffer; type: string } | undefined> {
    const cached = this.#cache.get(pathname);
    if (cached) return cached;
    const candidate = resolve(join(this.#root, normalize(decodeURIComponent(pathname))));
    if (candidate !== this.#root && !candidate.startsWith(this.#root + sep)) return undefined;
    const isFile = await stat(candidate).then((s) => s.isFile(), () => false);
    const path = isFile ? candidate : join(this.#root, 'index.html');
    const entry = { body: await readFile(path), type: TYPES[extname(path)] ?? 'application/octet-stream' };
    this.#cache.set(pathname, entry);
    return entry;
  }
}
