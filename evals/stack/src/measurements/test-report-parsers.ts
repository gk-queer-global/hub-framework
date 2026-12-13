import { readFile } from 'node:fs/promises';
import type { CommandResult } from '../ports/command-runner.ts';

export interface TestCounts {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
}

/** Turns a test command's output (or report file) into counts; null when the format gives none. */
export interface TestReportParser {
  readonly name: string;
  parse(result: CommandResult, reportFile: string): Promise<TestCounts | null>;
}

/** `go test -json`: counts test-level pass/fail/skip events (subtests included, as each is one case). */
export class GoTestJsonParser implements TestReportParser {
  readonly name = 'go-test-json';

  async parse(result: CommandResult): Promise<TestCounts> {
    return GoTestJsonParser.parseText(result.stdout);
  }

  static parseText(text: string): TestCounts {
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    for (const line of text.split('\n')) {
      if (!line.startsWith('{')) continue;
      let event: { Action?: string; Test?: string };
      try { event = JSON.parse(line) as typeof event; } catch { continue; }
      if (!event.Test) continue;
      if (event.Action === 'pass') passed += 1;
      else if (event.Action === 'fail') failed += 1;
      else if (event.Action === 'skip') skipped += 1;
    }
    return { total: passed + failed + skipped, passed, failed, skipped };
  }
}

/** Jest's `--json --outputFile` report; vitest's json reporter writes the same shape. */
export class JestJsonParser implements TestReportParser {
  readonly name: string;

  constructor(name = 'jest-json') {
    this.name = name;
  }

  async parse(_result: CommandResult, reportFile: string): Promise<TestCounts | null> {
    let text: string;
    try { text = await readFile(reportFile, 'utf8'); } catch { return null; }
    return JestJsonParser.parseReport(JSON.parse(text) as Record<string, number>);
  }

  static parseReport(report: Record<string, number>): TestCounts {
    const passed = report.numPassedTests ?? 0;
    const failed = report.numFailedTests ?? 0;
    const skipped = (report.numPendingTests ?? 0) + (report.numTodoTests ?? 0);
    return { total: report.numTotalTests ?? passed + failed + skipped, passed, failed, skipped };
  }
}

/** Reads vitest/jest text summaries ("Tests  12 passed (12)") and conformance runner summaries ("9 passed, 0 failed"), summing every occurrence. */
export class TextSummaryParser implements TestReportParser {
  readonly name = 'text-summary';

  async parse(result: CommandResult): Promise<TestCounts | null> {
    return TextSummaryParser.parseText(`${result.stdout}\n${result.stderr}`);
  }

  static parseText(text: string): TestCounts | null {
    const clean = text.replace(/\x1b\[[0-9;]*m/g, '');
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    let found = false;
    for (const line of clean.split('\n')) {
      const vitest = /^\s*Tests\s+(.*)$/.exec(line);
      const conformance = /^(\d+) passed, (\d+) failed\b/.exec(line.trim());
      if (vitest) {
        found = true;
        passed += Number(/(\d+) passed/.exec(vitest[1]!)?.[1] ?? 0);
        failed += Number(/(\d+) failed/.exec(vitest[1]!)?.[1] ?? 0);
        skipped += Number(/(\d+) skipped/.exec(vitest[1]!)?.[1] ?? 0);
      } else if (conformance) {
        found = true;
        passed += Number(conformance[1]);
        failed += Number(conformance[2]);
      }
    }
    return found ? { total: passed + failed + skipped, passed, failed, skipped } : null;
  }
}

/** No counts; only pass/fail from the exit code (for type checks). */
export class ExitCodeParser implements TestReportParser {
  readonly name = 'exit-code';

  async parse(): Promise<null> {
    return null;
  }
}

export class TestReportParserRegistry {
  readonly #parsers = new Map<string, TestReportParser>();

  static default(): TestReportParserRegistry {
    const registry = new TestReportParserRegistry();
    for (const parser of [new GoTestJsonParser(), new JestJsonParser('jest-json'), new JestJsonParser('vitest-json'), new TextSummaryParser(), new ExitCodeParser()]) registry.register(parser);
    return registry;
  }

  register(parser: TestReportParser): this {
    this.#parsers.set(parser.name, parser);
    return this;
  }

  get(name: string): TestReportParser {
    const parser = this.#parsers.get(name);
    if (!parser) throw new Error(`unknown test report parser ${name}; known: ${[...this.#parsers.keys()].join(', ')}`);
    return parser;
  }
}
