#!/usr/bin/env node
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  AutocannonLoadGenerator, ConstantRateLoadGenerator, defaultRegistry, EnvironmentProbe, EvaluationRun, GENERAL_CAVEATS, HEADLINES,
  type EvaluationResult, JsonResultWriter, MarkdownReportRenderer, ResultMerger, NodeCommandRunner, NodeProcessSupervisor, ProcFsProcessSampler, settingsFor, StackConfigLoader,
} from '../src/index.ts';

const { values } = parseArgs({
  options: {
    stack: { type: 'string', multiple: true },
    profile: { type: 'string', default: 'full' },
    out: { type: 'string' },
    only: { type: 'string' },
    'skip-build': { type: 'boolean', default: false },
    'semgrep-config': { type: 'string', multiple: true },
    'work-dir': { type: 'string' },
    verbose: { type: 'boolean', default: false },
    'merge-into': { type: 'boolean', default: false },
  },
});

if (!values.stack?.length || !values.out) {
  console.error('usage: stack-eval.ts --stack <stack.yaml> [--stack ...] --out <dir> [--profile full|smoke] [--only id,id] [--skip-build] [--semgrep-config <rules>]... [--merge-into]');
  process.exit(2);
}

const log = (message: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`);
const outDir = resolve(values.out);
const workDir = resolve(values['work-dir'] ?? join(outDir, '..', '..', '.work', new Date().toISOString().replace(/[:.]/g, '-')));
const loader = new StackConfigLoader();
const stacks = await Promise.all(values.stack.map((file) => loader.loadFile(resolve(file))));
const settings = settingsFor(values.profile!, { semgrepConfigs: values['semgrep-config'] ?? [] });
const registry = values.only ? defaultRegistry().select(values.only.split(',').map((s) => s.trim())) : defaultRegistry();
const commands = new NodeCommandRunner({ echo: values.verbose });
const environment = await new EnvironmentProbe(commands).describe(stacks.flatMap((s) => s.versionProbes));
const writer = new JsonResultWriter();
const renderer = new MarkdownReportRenderer(HEADLINES);
await mkdir(outDir, { recursive: true });

const run = new EvaluationRun(stacks, registry, settings, {
  commands,
  supervisor: new NodeProcessSupervisor(),
  sampler: new ProcFsProcessSampler(),
  loadGenerators: { 'max-throughput': new AutocannonLoadGenerator(), 'fixed-rate': new ConstantRateLoadGenerator() },
  log,
  onProgress: async (partial) => writer.write(partial, join(outDir, 'results.partial.json')),
});

const caveats = [...GENERAL_CAVEATS, ...stacks.flatMap((s) => s.annotations('caveats').map((c) => `${s.id}: ${c}`))];
const measured = await run.run({ workDir, environment, caveats, skipBuild: values['skip-build'] });
// --merge-into: fold this run's measurements into the results.json already in --out (re-running one measurement).
const result: EvaluationResult = values['merge-into']
  ? new ResultMerger().merge(JSON.parse(await readFile(join(outDir, 'results.json'), 'utf8')) as EvaluationResult, measured)
  : measured;
await writer.write(result, join(outDir, 'results.json'));
await writeFile(join(outDir, 'report.md'), renderer.render(result));
await rm(join(outDir, 'results.partial.json'), { force: true });
log(`wrote ${join(outDir, 'results.json')} and report.md`);
const failed = result.measurements.flatMap((m) => Object.entries(m.stacks).filter(([, o]) => o.status === 'failed').map(([id, o]) => `${m.id}/${id}: ${o.reason}`));
if (failed.length) log(`failed: \n  ${failed.join('\n  ')}`);
