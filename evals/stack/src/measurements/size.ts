import { readFile, stat } from 'node:fs/promises';
import { glob } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { TemplateString } from '../config/template.ts';
import { Metrics } from '../domain/metric-factory.ts';
import { type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { SizeArtifact, StackUnderTest } from '../domain/stack.ts';
import { CommandSteps } from './command-steps.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';

const KIB = 1024;

export interface ArtifactSize {
  readonly rawBytes: number;
  readonly gzipBytes: number | null;
  readonly files: number;
}

/** Measures built artifacts: raw bytes, and gzip -9 bytes per file (as a server would send them). */
export class ArtifactSizer {
  async measure(artifact: SizeArtifact): Promise<ArtifactSize> {
    if (artifact.kind === 'file') return { rawBytes: (await stat(artifact.path)).size, gzipBytes: null, files: 1 };
    if (artifact.kind === 'gzip-file') return this.#files([artifact.path]);
    const files: string[] = [];
    for await (const entry of glob(artifact.include.length ? [...artifact.include] : ['**/*'], { cwd: artifact.path })) {
      const full = join(artifact.path, entry);
      if ((await stat(full)).isFile()) files.push(full);
    }
    if (files.length === 0) throw new Error(`no files match ${artifact.include.join(', ')} under ${artifact.path}`);
    return this.#files(files);
  }

  async #files(files: readonly string[]): Promise<ArtifactSize> {
    let rawBytes = 0;
    let gzipBytes = 0;
    for (const file of files) {
      const content = await readFile(file);
      rawBytes += content.length;
      gzipBytes += gzipSync(content, { level: 9 }).length;
    }
    return { rawBytes, gzipBytes, files: files.length };
  }
}

export class SizeMeasurement implements Measurement {
  readonly id = 'size';
  readonly title = 'Artifact size';
  readonly phase = 'static' as const;
  readonly method = 'Each artifact the stack declares is built by its prepare commands, then measured: raw bytes, and the sum of each file compressed with gzip level 9 (Node zlib), which is close to what a server or CDN sends.';
  readonly sources = [{ title: 'RFC 1952, GZIP file format', url: 'https://www.rfc-editor.org/rfc/rfc1952' }];
  readonly notes: readonly string[] = [];
  readonly #sizer = new ArtifactSizer();

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    const steps = new CommandSteps(context.commands);
    const metrics = [];
    const detail: Record<string, ArtifactSize> = {};
    for (const artifact of stack.size) {
      const variables = { WORK_DIR: context.workDir };
      await steps.runAll(artifact.prepare, variables);
      const size = await this.#sizer.measure({ ...artifact, path: TemplateString.resolve(artifact.path, variables) });
      detail[artifact.key] = size;
      metrics.push(Metrics.value(`${artifact.key}.raw`, `${artifact.label} (raw)`, 'KiB', size.rawBytes / KIB));
      if (size.gzipBytes !== null) metrics.push(Metrics.value(`${artifact.key}.gzip`, `${artifact.label} (gzip -9)`, 'KiB', size.gzipBytes / KIB));
    }
    return StackOutcomes.ok(metrics, stack.annotations(this.id), detail);
  }
}
