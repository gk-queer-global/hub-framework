import { connect } from 'node:net';

/** Answers whether something accepts TCP connections on a host and port. */
export class PortProbe {
  static isListening(host: string, port: number, timeoutMs = 500): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = connect({ host, port });
      const finish = (listening: boolean) => { socket.destroy(); resolve(listening); };
      socket.setTimeout(timeoutMs, () => finish(false));
      socket.once('connect', () => finish(true));
      socket.once('error', () => finish(false));
    });
  }

  /** Resolves once nothing listens on the port; false after the timeout. */
  static async waitUntilFree(host: string, port: number, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (!(await PortProbe.isListening(host, port))) return true;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return !(await PortProbe.isListening(host, port));
  }

  static hostAndPort(baseUrl: string): { host: string; port: number } {
    const url = new URL(baseUrl);
    const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
    const host = url.hostname === 'localhost' ? '127.0.0.1' : url.hostname.replace(/^\[|\]$/g, '');
    return { host, port };
  }
}
