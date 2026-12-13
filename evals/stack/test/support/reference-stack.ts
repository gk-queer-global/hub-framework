import { fileURLToPath } from 'node:url';
import { StackConfigLoader } from '../../src/config/stack-config-loader.ts';
import type { StackUnderTest } from '../../src/domain/stack.ts';

export const SUPPORT_DIR = fileURLToPath(new URL('.', import.meta.url));
export const PACKAGE_DIR = fileURLToPath(new URL('../../', import.meta.url));

/** A stack description whose server is the conformance reference server, run as its own process. */
export function referenceStack(port: number, extraYaml = ''): StackUnderTest {
  const yaml = `
id: REF
name: Reference server
adminToken: test-token
server:
  cwd: ${PACKAGE_DIR}
  run: exec node test/support/serve-reference.ts
  baseUrl: http://127.0.0.1:${port}
  readyTimeoutMs: 20000
  env: { PORT: "${port}", ADMIN_TOKEN: test-token }
processRoles:
  - { label: reference server (node), comm: node }
${extraYaml}`;
  return new StackConfigLoader({}).parse(yaml);
}
