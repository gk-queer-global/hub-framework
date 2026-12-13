import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import type { JsonSchema, ReferenceBehaviour, ReferenceRequest, ReferenceResponse } from './reference-behaviour.ts';
import { NotPendingError, type RecordFilter, ReferenceDirectory, type ResourceStatus } from './reference-directory.ts';

/** The contract's Resource schema, read from hub-framework's single copy. */
export const CONTRACT_SCHEMA_FILE = new URL('../../../../aggregates/resource/resource.schema.json', import.meta.url);

const loadContractSchema = (): JsonSchema => JSON.parse(readFileSync(CONTRACT_SCHEMA_FILE, 'utf8')) as JsonSchema;
const addFormats = addFormatsModule as unknown as (ajv: Ajv2020) => Ajv2020;
const STATUSES: ReadonlySet<string> = new Set(['pending', 'approved', 'rejected']);

interface Route {
  readonly method: string;
  readonly pattern: RegExp;
  handle(match: RegExpMatchArray, request: ReferenceRequest, body: () => Promise<string>): ReferenceResponse | Promise<ReferenceResponse>;
}

/**
 * In-memory implementation of the conformance contract, the same rules as
 * the conformance runner's own reference server
 * (`conformance/runner/test/support/reference-server.ts`), opened up so a
 * task's reference solution or a seeded bug can be plugged in as
 * {@link ReferenceBehaviour}s. It is cheap and stack-neutral, which makes
 * it the yardstick for the hidden cases: they must pass on the solution and
 * fail on the baseline.
 */
export class ReferenceServer {
  readonly #adminToken: string;
  readonly #behaviours: readonly ReferenceBehaviour[];
  readonly #directory = new ReferenceDirectory();
  readonly #validate: ReturnType<Ajv2020['compile']>;
  readonly #routes: readonly Route[];
  #server: Server | undefined;

  constructor(adminToken: string, behaviours: readonly ReferenceBehaviour[] = []) {
    if (adminToken === '') throw new Error('admin token must not be empty');
    this.#adminToken = adminToken;
    this.#behaviours = Object.freeze([...behaviours]);
    const schema = this.#behaviours.reduce((current, behaviour) => behaviour.extendSchema?.(current) ?? current, loadContractSchema());
    this.#validate = addFormats(new Ajv2020({ allErrors: true })).compile(schema);
    this.#routes = [
      { method: 'GET', pattern: /^\/health$/, handle: () => ({ status: 200, body: { status: 'ok' } }) },
      { method: 'POST', pattern: /^\/api\/resource$/, handle: (_match, _request, body) => this.#submit(body) },
      { method: 'GET', pattern: /^\/api\/resource$/, handle: (_match, request) => this.#list(request) },
      { method: 'GET', pattern: /^\/api\/resource\/([^/]+)$/, handle: (match, request) => this.#read(match[1] ?? '', request) },
      { method: 'POST', pattern: /^\/api\/resource\/([^/]+)\/(approve|reject)$/, handle: (match, request) => this.#decide(match[1] ?? '', match[2] === 'approve' ? 'approved' : 'rejected', request) },
    ];
  }

  get behaviourNames(): string[] {
    return this.#behaviours.map((behaviour) => behaviour.name);
  }

  /** Listens on `port` (0 picks a free one) and returns the base URL. */
  async start(port = 0): Promise<string> {
    this.#server = createServer((req, res) => void this.#handle(req, res));
    await new Promise<void>((resolve, reject) => {
      this.#server!.once('error', reject);
      this.#server!.listen(port, '127.0.0.1', resolve);
    });
    return `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    const server = this.#server;
    if (!server) return;
    this.#server = undefined;
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }

  async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://reference.local');
    const request: ReferenceRequest = { method: req.method ?? 'GET', path: url.pathname, params: url.searchParams, isAdmin: this.#isAdmin(req) };
    const response = await this.#respond(request, () => readBody(req));
    res.writeHead(response.status, { 'Content-Type': 'application/json' });
    res.end(response.body === undefined ? '' : JSON.stringify(response.body));
  }

  async #respond(request: ReferenceRequest, body: () => Promise<string>): Promise<ReferenceResponse> {
    for (const behaviour of this.#behaviours) {
      const answer = behaviour.route?.(request, this.#directory);
      if (answer) return answer;
    }
    let pathMatched = false;
    for (const route of this.#routes) {
      const match = request.path.match(route.pattern);
      if (!match) continue;
      pathMatched = true;
      if (route.method === request.method) return route.handle(match, request, body);
    }
    return pathMatched ? { status: 405, body: { error: 'method_not_allowed' } } : { status: 404, body: { error: 'not_found' } };
  }

  async #submit(readRequestBody: () => Promise<string>): Promise<ReferenceResponse> {
    let body: unknown;
    try {
      body = JSON.parse(await readRequestBody());
    } catch {
      return { status: 400, body: { error: 'validation', details: [{ message: 'body is not JSON' }] } };
    }
    const normalized = this.#behaviours.reduce((current, behaviour) => (behaviour.normalize ? behaviour.normalize(current) : current), body);
    if (!this.#validate(normalized)) return { status: 400, body: { error: 'validation', details: this.#validate.errors } };
    return { status: 201, body: ReferenceDirectory.view(this.#directory.submit(normalized as Record<string, unknown>)) };
  }

  #list(request: ReferenceRequest): ReferenceResponse {
    const status = request.params.get('status') || 'approved';
    if (status !== 'approved' && !request.isAdmin) return { status: 401, body: { error: 'unauthorized' } };
    if (!STATUSES.has(status)) return { status: 400, body: { error: 'validation', details: [{ message: 'unknown status' }] } };
    const words = (request.params.get('q') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const kind = request.params.get('kind');
    const matchWords = this.#behaviours.reduce<(text: string, words: readonly string[]) => boolean>(
      (current, behaviour) => behaviour.matchWords?.bind(behaviour) ?? current,
      (text, all) => all.every((word) => text.includes(word)),
    );
    const filters: RecordFilter[] = [
      (record) => !kind || record.body['kind'] === kind,
      (record) => matchWords(`${String(record.body['title'] ?? '')}\n${String(record.body['description'] ?? '')}`.toLowerCase(), words),
      ...this.#behaviours.map((behaviour) => behaviour.listFilter?.(request.params)).filter((filter): filter is RecordFilter => filter !== undefined),
    ];
    const items = this.#directory.list(status as ResourceStatus, filters).map(ReferenceDirectory.view);
    return { status: 200, body: { items, total: items.length } };
  }

  #read(id: string, request: ReferenceRequest): ReferenceResponse {
    const record = this.#directory.get(id);
    const visible = record !== undefined && (record.status === 'approved' || request.isAdmin);
    return visible ? { status: 200, body: ReferenceDirectory.view(record) } : { status: 404, body: { error: 'not_found' } };
  }

  #decide(id: string, to: 'approved' | 'rejected', request: ReferenceRequest): ReferenceResponse {
    if (!request.isAdmin) return { status: 401, body: { error: 'unauthorized' } };
    try {
      const record = this.#directory.decide(id, to);
      return record ? { status: 200, body: ReferenceDirectory.view(record) } : { status: 404, body: { error: 'not_found' } };
    } catch (error) {
      if (error instanceof NotPendingError) return { status: 409, body: { error: 'not_pending' } };
      throw error;
    }
  }

  #isAdmin(req: IncomingMessage): boolean {
    const header = req.headers.authorization ?? '';
    if (!header.startsWith('Bearer ')) return false;
    const given = Buffer.from(header.slice('Bearer '.length));
    const expected = Buffer.from(this.#adminToken);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }
}

const readBody = async (req: IncomingMessage): Promise<string> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
};
