import { Principal } from '../domain/principal.js';
import { constantTimeEqual } from './constant-time.js';

/** Port: works out who sent a request. */
export interface Authenticator {
  authenticate(request: Request): Promise<Principal>;
}

/**
 * Treats a request as admin when it carries `Authorization: Bearer <token>`
 * with the configured token, compared in constant time. With no configured
 * token (secret missing) nobody is admin: the hub fails closed.
 */
export class BearerTokenAuthenticator implements Authenticator {
  constructor(private readonly adminToken: string | undefined) {}

  async authenticate(request: Request): Promise<Principal> {
    return (await this.isAdminToken(BearerTokenAuthenticator.tokenOf(request.headers.get('Authorization')))) ? Principal.admin() : Principal.anonymous();
  }

  /** Whether `candidate` is the admin token. Also used by UI sign-in forms. */
  async isAdminToken(candidate: string | undefined): Promise<boolean> {
    if (!this.adminToken || candidate === undefined) return false;
    return constantTimeEqual(candidate, this.adminToken);
  }

  /** The token of a `Bearer` header, or `undefined`. */
  static tokenOf(header: string | null): string | undefined {
    const match = /^Bearer[ ]+(\S+)\s*$/u.exec(header ?? '');
    return match?.[1];
  }
}
