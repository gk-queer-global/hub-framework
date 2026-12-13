import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DependencyManifest, DependencyManifestKind } from '../../domain/stack.ts';
import type { CommandRunner } from '../../ports/command-runner.ts';

export interface DependencyCount {
  readonly label: string;
  readonly kind: DependencyManifestKind;
  /** Dependencies the project names itself (npm: dependencies + devDependencies; Go: require lines without // indirect). */
  readonly direct: number;
  /** Of `direct`, those needed at run time (npm: dependencies; Go: same as direct). */
  readonly directRuntime: number;
  /** Everything resolved (npm: packages in the lockfile; Go: `go list -m all` minus the main module). */
  readonly total: number;
}

export interface DependencyReader {
  readonly kind: DependencyManifestKind;
  read(manifest: DependencyManifest, commands: CommandRunner): Promise<DependencyCount>;
}

export class GoModuleReader implements DependencyReader {
  readonly kind = 'go-module' as const;

  async read(manifest: DependencyManifest, commands: CommandRunner): Promise<DependencyCount> {
    const gomod = GoModuleReader.parseGoMod(await readFile(join(manifest.path, 'go.mod'), 'utf8'));
    const list = await commands.run({ name: 'go list -m all', cwd: manifest.path, run: 'go list -m all', env: { GOFLAGS: '-mod=mod' }, timeoutMs: 300_000 });
    if (list.exitCode !== 0) throw new Error(`go list -m all failed: ${list.stderr.slice(0, 300)}`);
    const total = list.stdout.trim().split('\n').filter(Boolean).length - 1;
    return { label: manifest.label, kind: this.kind, direct: gomod.direct, directRuntime: gomod.direct, total };
  }

  static parseGoMod(text: string): { direct: number; indirect: number } {
    let direct = 0;
    let indirect = 0;
    let inBlock = false;
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (line.startsWith('require (')) { inBlock = true; continue; }
      if (inBlock && line === ')') { inBlock = false; continue; }
      const entry = inBlock ? line : line.startsWith('require ') ? line.slice('require '.length) : '';
      if (!entry || entry.startsWith('//')) continue;
      if (entry.includes('// indirect')) indirect += 1;
      else direct += 1;
    }
    return { direct, indirect };
  }
}

export class NpmReader implements DependencyReader {
  readonly kind = 'npm' as const;

  async read(manifest: DependencyManifest): Promise<DependencyCount> {
    const pkg = JSON.parse(await readFile(join(manifest.path, 'package.json'), 'utf8')) as { dependencies?: object; devDependencies?: object };
    const lock = JSON.parse(await readFile(join(manifest.path, 'package-lock.json'), 'utf8')) as { packages?: Record<string, { link?: boolean }> };
    return { label: manifest.label, kind: this.kind, ...NpmReader.count(pkg, lock) };
  }

  static count(pkg: { dependencies?: object; devDependencies?: object }, lock: { packages?: Record<string, { link?: boolean }> }): Omit<DependencyCount, 'label' | 'kind'> {
    const runtime = Object.keys(pkg.dependencies ?? {}).length;
    const dev = Object.keys(pkg.devDependencies ?? {}).length;
    const total = Object.entries(lock.packages ?? {}).filter(([path, entry]) => path !== '' && path.includes('node_modules/') && !entry.link).length;
    return { direct: runtime + dev, directRuntime: runtime, total };
  }
}

/** Dependency readers by manifest kind. */
export class DependencyCounter {
  readonly #readers = new Map<DependencyManifestKind, DependencyReader>();

  constructor(readers: readonly DependencyReader[] = [new GoModuleReader(), new NpmReader()]) {
    for (const reader of readers) this.#readers.set(reader.kind, reader);
  }

  count(manifest: DependencyManifest, commands: CommandRunner): Promise<DependencyCount> {
    const reader = this.#readers.get(manifest.kind);
    if (!reader) throw new Error(`no dependency reader for ${manifest.kind}`);
    return reader.read(manifest, commands);
  }
}
