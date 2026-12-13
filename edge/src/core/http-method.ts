/** HTTP methods the hub knows about, matching the Go hub's `HTTPMethod`. */
export const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT'] as const;

/** One HTTP method in upper case. */
export type HttpMethod = (typeof HTTP_METHODS)[number];

const known: ReadonlySet<string> = new Set(HTTP_METHODS);

/** Returns the method in upper case, or `undefined` when it is not an HTTP method. */
export function parseHttpMethod(value: string): HttpMethod | undefined {
  const upper = value.toUpperCase();
  return known.has(upper) ? (upper as HttpMethod) : undefined;
}
