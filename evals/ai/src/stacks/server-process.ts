import { BackgroundProcess, type BackgroundProcessSpec } from '../process/background-process.ts';
import type { RunningServer } from './stack-adapter.ts';

/** A {@link RunningServer} backed by a background process. */
export class ProcessServer implements RunningServer {
  readonly baseUrl: string;
  readonly #process: BackgroundProcess;

  private constructor(baseUrl: string, process: BackgroundProcess) {
    this.baseUrl = baseUrl;
    this.#process = process;
  }

  /** Starts the process and waits for `<baseUrl>/health`; stops it again if it never gets healthy. */
  static async start(spec: BackgroundProcessSpec, baseUrl: string, timeoutMs: number): Promise<ProcessServer> {
    const process = new BackgroundProcess(spec);
    process.start();
    try {
      await process.waitUntilHealthy(`${baseUrl}/health`, timeoutMs);
    } catch (error) {
      await process.stop();
      throw error;
    }
    return new ProcessServer(baseUrl, process);
  }

  get output(): string {
    return this.#process.output;
  }

  async stop(): Promise<void> {
    await this.#process.stop();
  }
}
