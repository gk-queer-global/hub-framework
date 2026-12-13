import { cpus, totalmem, release, type } from 'node:os';
import type { EnvironmentInfo } from '../domain/results.ts';
import type { CommandRunner } from '../ports/command-runner.ts';

export interface VersionProbe {
  readonly tool: string;
  readonly cwd: string;
  readonly run: string;
}

/** Describes the machine and the tool versions the numbers were measured with. */
export class EnvironmentProbe {
  readonly #commands: CommandRunner;

  constructor(commands: CommandRunner) {
    this.#commands = commands;
  }

  async describe(probes: readonly VersionProbe[]): Promise<EnvironmentInfo> {
    const versions: Record<string, string> = { node: process.version };
    for (const probe of probes) {
      const result = await this.#commands.run({ name: probe.tool, cwd: probe.cwd, run: probe.run, env: { WRANGLER_SEND_METRICS: 'false' }, timeoutMs: 60_000 });
      versions[probe.tool] = result.exitCode === 0 ? EnvironmentProbe.firstVersionLine(result.stdout) : `unavailable (exit ${result.exitCode})`;
    }
    const cpuList = cpus();
    return {
      cpuModel: cpuList[0]?.model ?? 'unknown',
      cpuCount: cpuList.length,
      memoryGiB: totalmem() / 1024 ** 3,
      os: `${type()} ${release()}`,
      versions,
    };
  }

  /** The last non-empty line that looks like a version (skips warnings tools print first). */
  static firstVersionLine(stdout: string): string {
    const lines = stdout.replace(/\x1b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
    return lines.reverse().find((l) => /\d+\.\d+|\d{4}-\d{2}-\d{2}/.test(l)) ?? lines[0] ?? '';
  }
}
