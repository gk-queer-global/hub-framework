import { readdir, readFile } from 'node:fs/promises';
import type { ProcessSampler, ProcessSnapshot } from '../ports/process-sampler.ts';

/** Reads Linux /proc: parent links from /proc/<pid>/stat, RSS from /proc/<pid>/status (VmRSS). */
export class ProcFsProcessSampler implements ProcessSampler {
  readonly #procRoot: string;
  readonly #ticksPerSecond: number;

  /** `ticksPerSecond` is the kernel's USER_HZ (getconf CLK_TCK), 100 on mainstream Linux builds. */
  constructor(procRoot = '/proc', ticksPerSecond = 100) {
    this.#procRoot = procRoot;
    this.#ticksPerSecond = ticksPerSecond;
  }

  async tree(rootPid: number): Promise<ProcessSnapshot[]> {
    const all = await this.#all();
    const byParent = new Map<number, ProcessSnapshot[]>();
    for (const p of all) byParent.set(p.parentPid, [...(byParent.get(p.parentPid) ?? []), p]);
    const root = all.find((p) => p.pid === rootPid);
    if (!root) return [];
    const result: ProcessSnapshot[] = [];
    const queue = [root];
    while (queue.length > 0) {
      const next = queue.shift()!;
      result.push(next);
      queue.push(...(byParent.get(next.pid) ?? []));
    }
    return result;
  }

  async #all(): Promise<ProcessSnapshot[]> {
    const entries = (await readdir(this.#procRoot)).filter((name) => /^\d+$/.test(name));
    const snapshots = await Promise.all(entries.map((name) => this.#read(Number(name))));
    return snapshots.filter((s): s is ProcessSnapshot => s !== undefined);
  }

  async #read(pid: number): Promise<ProcessSnapshot | undefined> {
    try {
      const [stat, status] = await Promise.all([
        readFile(`${this.#procRoot}/${pid}/stat`, 'utf8'),
        readFile(`${this.#procRoot}/${pid}/status`, 'utf8'),
      ]);
      return ProcFsProcessSampler.parse(pid, stat, status, this.#ticksPerSecond);
    } catch {
      return undefined; // exited while reading
    }
  }

  /** Parses one process's stat and status files. */
  static parse(pid: number, stat: string, status: string, ticksPerSecond = 100): ProcessSnapshot {
    const open = stat.indexOf('(');
    const close = stat.lastIndexOf(')');
    const comm = stat.slice(open + 1, close);
    const fields = stat.slice(close + 2).split(' ');
    const parentPid = Number(fields[1]);
    const rssKb = Number(/^VmRSS:\s+(\d+)\s+kB/m.exec(status)?.[1] ?? 0);
    const cpuTicks = Number(fields[11]) + Number(fields[12]); // utime + stime (fields 14 and 15 of stat)
    return { pid, parentPid, comm, rssBytes: rssKb * 1024, cpuSeconds: cpuTicks / ticksPerSecond };
  }
}
