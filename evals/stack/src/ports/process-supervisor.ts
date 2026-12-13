import type { ServerSpec } from '../domain/stack.ts';

/** A server started by the supervisor and answering its health path. */
export interface RunningServer {
  /** Pid of the process the supervisor spawned (the leader of its process group). */
  readonly pid: number;
  readonly baseUrl: string;
  /** Milliseconds from spawn to the first 200 on the health path. */
  readonly readyAfterMs: number;
  /** What the process printed so far (tail), for failure reports. */
  output(): string;
  /** Stops the whole process group and waits until its port is free again. */
  stop(): Promise<void>;
}

export interface StartOptions {
  /** Extra environment for this start only. */
  readonly env?: Readonly<Record<string, string>>;
  /** Health poll interval in milliseconds (default 5). */
  readonly pollIntervalMs?: number;
}

/** Starts and stops servers; never touches a process it did not start. */
export interface ProcessSupervisor {
  start(spec: ServerSpec, options?: StartOptions): Promise<RunningServer>;
}
