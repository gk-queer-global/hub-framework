import type { HttpMethod } from '../core/http-method.js';
import type { Principal } from '../domain/principal.js';

/** The response as far as it is known; outbound steps see the final one. */
export interface ExchangeResponse {
  status: number;
  body: unknown;
}

/**
 * One request travelling through a handler: what came in, who sent it, and
 * (for outbound steps) what goes back. Steps may read everything and add
 * their own values to `attributes`.
 */
export class Exchange {
  readonly attributes = new Map<string, unknown>();
  response: ExchangeResponse | undefined;

  constructor(
    readonly requestId: string,
    readonly method: HttpMethod,
    readonly url: URL,
    readonly headers: Headers,
    readonly principal: Principal,
    readonly route: { readonly apiName: string; readonly serviceName: string; readonly id?: string; readonly action?: string },
  ) {}

  /**
   * A read-only view shaped like the Go hub's template data, so descriptor
   * field templates such as `{{.Request.Method}}`, `{{.URL.Path}}` and
   * `{{.Response.StatusCode}}` work unchanged.
   */
  templateView(): Readonly<Record<string, unknown>> {
    const request = { Method: this.method, URL: { Path: this.url.pathname, RawQuery: this.url.search.replace(/^\?/u, '') }, ID: this.requestId };
    return {
      ...request,
      Request: request,
      Response: this.response ? { StatusCode: this.response.status, Body: JSON.stringify(this.response.body ?? null) } : {},
      Route: this.route,
    };
  }
}
