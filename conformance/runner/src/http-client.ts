/** A response as the runner needs it: status, parsed JSON body (if any) and timing. */
export interface HttpResult {
  readonly status: number;
  readonly json: unknown;
  readonly text: string;
  readonly latencyMs: number;
}

export interface HttpRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
}

/** Port for sending requests, so tests can swap in a fake. */
export interface HttpClient {
  send(request: HttpRequest): Promise<HttpResult>;
}

/** Sends requests with the platform `fetch`. */
export class FetchHttpClient implements HttpClient {
  readonly #timeoutMs: number;

  constructor(timeoutMs = 10_000) {
    this.#timeoutMs = timeoutMs;
  }

  async send(request: HttpRequest): Promise<HttpResult> {
    const started = performance.now();
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(this.#timeoutMs),
    });
    const text = await response.text();
    const latencyMs = performance.now() - started;
    let json: unknown = undefined;
    if (text !== '') {
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
    }
    return { status: response.status, json, text, latencyMs };
  }
}
