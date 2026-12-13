const encoder = new TextEncoder();

/**
 * Compares two secrets in time that does not depend on where they differ or
 * on their lengths: both are hashed with SHA-256 first, then the digests are
 * compared byte by byte without early exit. Works in Workers, Node and
 * browsers (Web Crypto only).
 */
export async function constantTimeEqual(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0;
}

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}
