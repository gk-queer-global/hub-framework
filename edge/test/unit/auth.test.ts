import { describe, expect, it } from 'vitest';
import { BearerTokenAuthenticator, constantTimeEqual } from '../../src/index.js';

const withAuthorization = (value?: string): Request =>
  new Request('https://hub.test/', value === undefined ? {} : { headers: { Authorization: value } });

describe('constantTimeEqual', () => {
  it('is true only for identical strings, whatever their lengths', async () => {
    expect(await constantTimeEqual('secret', 'secret')).toBe(true);
    expect(await constantTimeEqual('secret', 'secreT')).toBe(false);
    expect(await constantTimeEqual('secret', 'secret-but-longer')).toBe(false);
    expect(await constantTimeEqual('', '')).toBe(true);
    expect(await constantTimeEqual('ünïcødé', 'ünïcødé')).toBe(true);
  });
});

describe('BearerTokenAuthenticator', () => {
  const authenticator = new BearerTokenAuthenticator('s3cret-token');

  it('recognizes the admin token in a Bearer header', async () => {
    expect((await authenticator.authenticate(withAuthorization('Bearer s3cret-token'))).isAdmin).toBe(true);
  });

  it.each([undefined, '', 'Bearer', 'Bearer wrong', 'Basic s3cret-token', 'bearer s3cret-token', 'Bearer s3cret-token extra', 's3cret-token'])(
    'treats %j as anonymous',
    async (header) => {
      expect((await authenticator.authenticate(withAuthorization(header))).isAdmin).toBe(false);
    },
  );

  it('fails closed when no admin token is configured', async () => {
    for (const secret of [undefined, '']) {
      const unconfigured = new BearerTokenAuthenticator(secret);
      expect((await unconfigured.authenticate(withAuthorization('Bearer '))).isAdmin).toBe(false);
      expect(await unconfigured.isAdminToken('')).toBe(false);
    }
  });

  it('extracts bearer tokens', () => {
    expect(BearerTokenAuthenticator.tokenOf('Bearer abc')).toBe('abc');
    expect(BearerTokenAuthenticator.tokenOf('Bearer   abc  ')).toBe('abc');
    expect(BearerTokenAuthenticator.tokenOf(null)).toBeUndefined();
  });
});
