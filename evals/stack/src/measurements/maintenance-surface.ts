import { Metrics } from '../domain/metric-factory.ts';
import { type Metric, type StackOutcome, StackOutcomes } from '../domain/results.ts';
import type { StackUnderTest } from '../domain/stack.ts';
import type { CommandRunner } from '../ports/command-runner.ts';
import { DependencyCounter } from './maintenance/dependency-counter.ts';
import { type FileLines, type LineCounter, SccLineCounter } from './maintenance/line-counter.ts';
import { SourceFileSelector } from './maintenance/source-file-selector.ts';
import type { Measurement, MeasurementContext } from './measurement.ts';

const NOT_CODE = new Set(['Markdown', 'JSON', 'Plain Text', 'License', 'SVG', 'Other']);

/** Lines of code, dependencies, production parts and languages. */
export class MaintenanceSurfaceMeasurement implements Measurement {
  readonly id = 'maintenance-surface';
  readonly title = 'Maintenance surface';
  readonly phase = 'static' as const;
  readonly method = 'Code lines (non-blank, non-comment) per category from the stack\'s source globs, counted with scc when it is installed (else the built-in counter); a file counts once, tests before config before source. Dependencies from go.mod / go list -m all and package.json / package-lock.json. Production parts are what the stack\'s description declares it needs running.';
  readonly sources = [
    { title: 'scc (Sloc Cloc and Code)', url: 'https://github.com/boyter/scc' },
    { title: 'go list -m', url: 'https://go.dev/ref/mod#go-list-m' },
    { title: 'package-lock.json', url: 'https://docs.npmjs.com/cli/configuring-npm/package-lock-json' },
  ];
  readonly notes: readonly string[] = [];
  readonly #counter: LineCounter | undefined;
  readonly #selector = new SourceFileSelector();
  readonly #dependencies = new DependencyCounter();

  constructor(counter?: LineCounter) {
    this.#counter = counter;
  }

  async measure(stack: StackUnderTest, context: MeasurementContext): Promise<StackOutcome> {
    const counter = this.#counter ?? (await SccLineCounter.detect(context.commands));
    const parts = await this.#selector.selectByRoot(stack.sourceRoots);
    const metrics: Metric[] = [];
    const languages = new Map<string, number>();
    const detail: Record<string, unknown> = { counter: counter.name };
    const totals = { source: { lines: 0, files: 0 }, tests: { lines: 0, files: 0 }, config: { lines: 0, files: 0 } };
    const perRoot: Metric[] = [];
    for (const { root, files } of parts) {
      for (const category of ['source', 'tests', 'config'] as const) {
        const counted = files[category].length ? await counter.count(files[category]) : [];
        const lines = counted.reduce((total, f: FileLines) => total + f.code, 0);
        totals[category].lines += lines;
        totals[category].files += counted.length;
        if (category !== 'config') perRoot.push(Metrics.value(`root.${root.label}.${category}`, `Code lines: ${root.label}, ${category}`, 'lines', lines));
        for (const f of counted) if (!NOT_CODE.has(f.language) && category !== 'config') languages.set(f.language, (languages.get(f.language) ?? 0) + f.code);
        detail[`${root.label}.${category}`] = counted;
      }
    }
    for (const category of ['source', 'tests', 'config'] as const) {
      metrics.push(Metrics.value(`loc.${category}`, `Code lines: ${category} (all parts)`, 'lines', totals[category].lines));
      metrics.push(Metrics.value(`files.${category}`, `Files: ${category} (all parts)`, 'files', totals[category].files));
    }
    metrics.push(...perRoot);
    const languageList = [...languages.entries()].filter(([, lines]) => lines > 0).sort((a, b) => b[1] - a[1]);
    metrics.push(Metrics.value('languages.count', 'Programming languages (source + tests)', 'languages', languageList.length));
    metrics.push(Metrics.value('languages.list', 'Languages by code lines', '', languageList.map(([name, lines]) => `${name} ${lines}`).join(', ')));
    metrics.push(...(await this.#dependencyMetrics(stack, context.commands, detail)));
    metrics.push(Metrics.value('production.parts', 'Running parts in production', 'parts', stack.productionParts.length));
    metrics.push(Metrics.value('production.list', 'Production parts', '', stack.productionParts.map((p) => `${p.name} (${p.kind})`).join('; ')));
    return StackOutcomes.ok(metrics, [`Line counter: ${counter.name}`, ...stack.productionParts.filter((p) => p.note).map((p) => `${p.name}: ${p.note}`), ...stack.annotations(this.id)], detail);
  }

  async #dependencyMetrics(stack: StackUnderTest, commands: CommandRunner, detail: Record<string, unknown>): Promise<Metric[]> {
    const counts = [];
    for (const manifest of stack.dependencies) counts.push(await this.#dependencies.count(manifest, commands));
    detail.dependencies = counts;
    const metrics: Metric[] = [];
    for (const c of counts) {
      metrics.push(Metrics.value(`deps.${c.label}.direct`, `Direct dependencies: ${c.label}`, 'packages', c.kind === 'npm' ? `${c.direct} (${c.directRuntime} runtime + ${c.direct - c.directRuntime} dev)` : c.direct));
      metrics.push(Metrics.value(`deps.${c.label}.total`, `Total resolved dependencies: ${c.label}`, 'packages', c.total));
    }
    metrics.push(Metrics.value('deps.direct.sum', 'Direct dependencies, all manifests', 'packages', counts.reduce((s, c) => s + c.direct, 0)));
    metrics.push(Metrics.value('deps.total.sum', 'Total resolved dependencies, all manifests', 'packages', counts.reduce((s, c) => s + c.total, 0)));
    return metrics;
  }
}
