import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ProcFsProcessSampler } from '../../src/adapters/procfs-process-sampler.ts';
import { GoModuleReader, NpmReader } from '../../src/measurements/maintenance/dependency-counter.ts';
import { BuiltinLineCounter, SccLineCounter } from '../../src/measurements/maintenance/line-counter.ts';
import { GovulncheckScanner } from '../../src/measurements/security/govulncheck-scanner.ts';
import { NpmAuditScanner } from '../../src/measurements/security/npm-audit-scanner.ts';
import { SemgrepScanner } from '../../src/measurements/security/semgrep-scanner.ts';
import { GoTestJsonParser, JestJsonParser, TestReportParserRegistry, TextSummaryParser } from '../../src/measurements/test-report-parsers.ts';

describe('test report parsers', () => {
  it('counts go test -json test events, subtests included, package events ignored', () => {
    const stream = [
      '{"Action":"run","Package":"p","Test":"TestA"}',
      '{"Action":"pass","Package":"p","Test":"TestA"}',
      '{"Action":"pass","Package":"p","Test":"TestB/case_1"}',
      '{"Action":"fail","Package":"p","Test":"TestC"}',
      '{"Action":"skip","Package":"p","Test":"TestD"}',
      '{"Action":"pass","Package":"p"}',
      'not json',
    ].join('\n');
    assert.deepEqual(GoTestJsonParser.parseText(stream), { total: 4, passed: 2, failed: 1, skipped: 1 });
  });

  it('reads jest/vitest JSON totals', () => {
    assert.deepEqual(JestJsonParser.parseReport({ numTotalTests: 10, numPassedTests: 8, numFailedTests: 1, numPendingTests: 1 }), { total: 10, passed: 8, failed: 1, skipped: 1 });
  });

  it('sums vitest summaries and conformance runner lines, ignoring colour codes', () => {
    const text = '# passed 9, failed 0, 120 ms\n9 passed, 0 failed\n\x1b[2m      Tests \x1b[22m \x1b[1m\x1b[32m12 passed\x1b[39m\x1b[22m (12)\n';
    assert.deepEqual(TextSummaryParser.parseText(text), { total: 21, passed: 21, failed: 0, skipped: 0 });
    assert.equal(TextSummaryParser.parseText('nothing here'), null);
  });

  it('registry knows the built-in parsers and rejects unknown names', () => {
    const registry = TestReportParserRegistry.default();
    assert.equal(registry.get('vitest-json').name, 'vitest-json');
    assert.throws(() => registry.get('tap'), /unknown test report parser/);
  });
});

describe('security scan parsers', () => {
  it('npm audit: counts by severity and lists high/critical packages', () => {
    const json = JSON.stringify({
      metadata: { vulnerabilities: { info: 0, low: 1, moderate: 2, high: 1, critical: 0, total: 4 }, dependencies: { total: 300 } },
      vulnerabilities: {
        lodash: { severity: 'high', isDirect: true, via: [{ title: 'Prototype pollution', url: 'https://github.com/advisories/GHSA-x' }], nodes: ['node_modules/lodash'] },
        thing: { severity: 'moderate', via: ['lodash'], nodes: ['node_modules/thing'] },
      },
    });
    const result = NpmAuditScanner.parse(json);
    assert.deepEqual(result.counts, { critical: 0, high: 1, medium: 2, low: 1, info: 0 });
    assert.equal(result.serious.length, 1);
    assert.match(result.serious[0]!.location, /lodash \(direct\) at node_modules\/lodash/);
    assert.match(result.serious[0]!.title, /Prototype pollution/);
  });

  it('npm audit: an error report is not a result', () => {
    assert.throws(() => NpmAuditScanner.parse('{"error":{"summary":"no lockfile"}}'), /no lockfile/);
  });

  it('semgrep: maps ERROR to high and gives file:line', () => {
    const json = JSON.stringify({
      results: [
        { check_id: 'rule.a', path: 'src/x.ts', start: { line: 7 }, extra: { severity: 'ERROR', message: 'Bad thing\nmore' } },
        { check_id: 'rule.b', path: 'src/y.ts', start: { line: 1 }, extra: { severity: 'WARNING', message: 'Meh' } },
      ],
      errors: [{ level: 'warn' }, { level: 'error' }],
      paths: { scanned: ['src/x.ts', 'src/y.ts'] },
    });
    const result = SemgrepScanner.parse(json);
    assert.equal(result.counts.high, 1);
    assert.equal(result.counts.medium, 1);
    assert.deepEqual(result.serious, [{ severity: 'high', id: 'rule.a', title: 'Bad thing', location: 'src/x.ts:7' }]);
    assert.ok(result.notes.some((n) => n.includes('1 semgrep errors')));
  });

  it('govulncheck: called vulnerabilities count as high, module-only as low', () => {
    const stream = `{"config":{"scanner_name":"govulncheck"}}
{"osv":{"id":"GO-1","summary":"Called vuln"}}
{"osv":{"id":"GO-2","summary":"Imported only"}}
{"finding":{"osv":"GO-2","trace":[{"module":"example.com/m","version":"v1.0.0"}]}}
{"finding":{"osv":"GO-1","trace":[{"module":"example.com/m"}]}}
{"finding":{"osv":"GO-1","trace":[{"module":"example.com/m","package":"example.com/m/p","function":"Do"},{"module":"me","function":"main","position":{"filename":"main.go","line":12}}]}}`;
    const result = GovulncheckScanner.parse(stream);
    assert.equal(result.counts.high, 1);
    assert.equal(result.counts.low, 1);
    assert.deepEqual(result.serious, [{ severity: 'high', id: 'GO-1', title: 'Called vuln', location: 'main.go:12' }]);
  });
});

describe('line counting', () => {
  it('splits code, comment and blank lines', () => {
    const go = BuiltinLineCounter.languageOf('main.go');
    const text = 'package main\n\n// comment\n/* block\n still */\nfunc main() {}\n';
    assert.deepEqual(BuiltinLineCounter.countText(text, go), { language: 'Go', code: 2, comment: 3, blank: 1 });
  });

  it('treats a one-line block comment as a comment and recognises files by name', () => {
    assert.equal(BuiltinLineCounter.countText('/* x */\ncode\n', BuiltinLineCounter.languageOf('a.ts')).comment, 1);
    assert.equal(BuiltinLineCounter.languageOf('/x/Dockerfile').name, 'Dockerfile');
    assert.equal(BuiltinLineCounter.languageOf('q.sql').name, 'SQL');
  });

  it('reads scc --by-file JSON', () => {
    const json = JSON.stringify([{ Name: 'Go', Files: [{ Location: 'a.go', Language: 'Go', Code: 10, Comment: 2, Blank: 1 }] }, { Name: 'YAML' }]);
    assert.deepEqual(SccLineCounter.parse(json), [{ file: 'a.go', language: 'Go', code: 10, comment: 2, blank: 1 }]);
  });
});

describe('dependency manifests', () => {
  it('counts go.mod direct and indirect requires, single-line and block', () => {
    const gomod = 'module m\n\nrequire example.com/single v1.0.0\n\nrequire (\n\tgithub.com/a v1 \n\tgithub.com/b v1 // indirect\n\t// comment\n)\n';
    assert.deepEqual(GoModuleReader.parseGoMod(gomod), { direct: 2, indirect: 1 });
  });

  it('counts npm direct (runtime + dev) and installed packages, skipping links', () => {
    const counts = NpmReader.count(
      { dependencies: { a: '1', b: '1' }, devDependencies: { c: '1' } },
      { packages: { '': {}, 'node_modules/a': {}, 'node_modules/b': {}, 'node_modules/a/node_modules/x': {}, 'node_modules/local': { link: true }, 'vendor/local': {} } },
    );
    assert.deepEqual(counts, { direct: 3, directRuntime: 2, total: 3 });
  });
});

describe('ProcFsProcessSampler.parse', () => {
  it('reads parent pid, command (even with spaces and parentheses), RSS and CPU time', () => {
    const stat = '4242 (my (odd) cmd) S 17 4242 4242 0 -1 4194560 100 0 0 0 250 50 0 0 20 0 1 0 1000 1000 1000';
    const status = 'Name:\tcmd\nVmRSS:\t   2048 kB\nThreads:\t1\n';
    assert.deepEqual(ProcFsProcessSampler.parse(4242, stat, status), { pid: 4242, parentPid: 17, comm: 'my (odd) cmd', rssBytes: 2048 * 1024, cpuSeconds: 3 });
  });
});
