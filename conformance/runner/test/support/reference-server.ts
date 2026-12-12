import { randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';

/**
 * In-memory reference implementation of the conformance contract. It exists
 * only to prove the cases are consistent with each other and with the schema;
 * it is not a hub version.
 */

type Status = 'pending' | 'approved' | 'rejected';
interface ResourceRecord { id: string; title: string; kind: string; location?: string; link?: string; description?: string; status: Status; createdAt: string; updatedAt: string; seq: number }

/** Switches that break one rule each, used to check the suite catches the bug. */
export interface Faults { readonly publicCanReadPending?: boolean; readonly allowWrongToken?: boolean; readonly oldestFirst?: boolean }

const schema = JSON.parse(readFileSync(new URL('../../../../aggregates/resource/resource.schema.json', import.meta.url), 'utf8'));
const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => Ajv2020;
const validate = addFormats(new Ajv2020({ allErrors: true })).compile(schema);

export class ReferenceServer {
  readonly #records = new Map<string, ResourceRecord>();
  readonly #adminToken: string;
  readonly #faults: Faults;
  #seq = 0;
  #server: Server | undefined;

  constructor(adminToken: string, faults: Faults = {}) {
    this.#adminToken = adminToken;
    this.#faults = faults;
  }

  async start(): Promise<string> {
    this.#server = createServer((req, res) => void this.#handle(req, res));
    await new Promise<void>((resolve) => this.#server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve, reject) => this.#server?.close((error) => (error ? reject(error) : resolve())));
  }

  #isAdmin(req: IncomingMessage): boolean {
    const header = req.headers.authorization ?? '';
    if (this.#faults.allowWrongToken && header.startsWith('Bearer ')) return true;
    const given = Buffer.from(header.replace(/^Bearer /, ''));
    const expected = Buffer.from(this.#adminToken);
    return header.startsWith('Bearer ') && given.length === expected.length && timingSafeEqual(given, expected);
  }

  async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://local');
    const send = (status: number, body?: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };
    if (url.pathname === '/health') return send(200, { status: 'ok' });
    const match = url.pathname.match(/^\/api\/resource(?:\/([^/]+))?(?:\/(approve|reject))?$/);
    if (!match) return send(404, { error: 'not_found' });
    const [, id, action] = match;
    const admin = this.#isAdmin(req);

    if (!id && req.method === 'POST') {
      let body: unknown;
      try { body = JSON.parse(await readBody(req)); } catch { return send(400, { error: 'validation', details: [{ message: 'body is not JSON' }] }); }
      if (!validate(body)) return send(400, { error: 'validation', details: validate.errors });
      const now = new Date().toISOString();
      const record: ResourceRecord = { ...(body as object), id: randomUUID(), status: 'pending', createdAt: now, updatedAt: now, seq: ++this.#seq } as ResourceRecord;
      this.#records.set(record.id, record);
      return send(201, publicView(record));
    }
    if (!id && req.method === 'GET') {
      const status = url.searchParams.get('status') ?? 'approved';
      if (status !== 'approved' && !admin) return send(401, { error: 'unauthorized' });
      const words = (url.searchParams.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const kind = url.searchParams.get('kind');
      const items = [...this.#records.values()]
        .filter((r) => r.status === status && (!kind || r.kind === kind))
        .filter((r) => words.every((w) => `${r.title} ${r.description ?? ''}`.toLowerCase().includes(w)))
        .sort((a, b) => (this.#faults.oldestFirst ? a.seq - b.seq : b.seq - a.seq))
        .map(publicView);
      return send(200, { items, total: items.length });
    }
    if (id && !action && req.method === 'GET') {
      const record = this.#records.get(id);
      const visible = record && (record.status === 'approved' || admin || this.#faults.publicCanReadPending);
      return visible ? send(200, publicView(record)) : send(404, { error: 'not_found' });
    }
    if (id && action && req.method === 'POST') {
      if (!admin) return send(401, { error: 'unauthorized' });
      const record = this.#records.get(id);
      if (!record) return send(404, { error: 'not_found' });
      if (record.status !== 'pending') return send(409, { error: 'not_pending' });
      record.status = action === 'approve' ? 'approved' : 'rejected';
      record.updatedAt = new Date().toISOString();
      return send(200, publicView(record));
    }
    return send(405, { error: 'method_not_allowed' });
  }
}

const publicView = ({ seq: _seq, ...rest }: ResourceRecord) => rest;

const readBody = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
};
