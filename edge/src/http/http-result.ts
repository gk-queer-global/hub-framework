/** A response before it becomes a `Response`: status, JSON body, extra headers. */
export interface HttpResult {
  readonly status: number;
  readonly body: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

/** Turns a result into a JSON `Response` with safe default headers. */
export function toJsonResponse(result: HttpResult): Response {
  return new Response(JSON.stringify(result.body ?? null), {
    status: result.status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...result.headers,
    },
  });
}
