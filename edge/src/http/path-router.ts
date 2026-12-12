/** The kinds of path under one service. */
export type RouteShape = 'collection' | 'item' | 'action';

/** A parsed `/<api>/<service>[/<id>[/<action>]]` path. */
export interface RouteMatch {
  readonly apiName: string;
  readonly serviceName: string;
  readonly shape: RouteShape;
  readonly id?: string;
  readonly action?: string;
}

const SHAPES: readonly (RouteShape | undefined)[] = [undefined, undefined, 'collection', 'item', 'action'];

/**
 * Splits hub paths into their parts, mirroring the Go hub's
 * `/<apiName>/<serviceName>` routing. Segments are percent-decoded; empty
 * segments (double or trailing slashes other than one final slash) and
 * paths deeper than an action do not match.
 */
export class PathRouter {
  match(pathname: string): RouteMatch | undefined {
    const trimmed = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    const raw = trimmed.split('/').slice(1);
    if (raw.some((segment) => segment === '')) return undefined;
    let segments: string[];
    try {
      segments = raw.map((segment) => decodeURIComponent(segment));
    } catch {
      return undefined;
    }
    const shape = SHAPES[segments.length];
    if (!shape) return undefined;
    const [apiName, serviceName, id, action] = segments as [string, string, string?, string?];
    return {
      apiName,
      serviceName,
      shape,
      ...(id === undefined ? {} : { id }),
      ...(action === undefined ? {} : { action }),
    };
  }
}
