import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SolverMetrics } from '../../src/domain/solver-metrics.ts';
import { MarkdownReport } from '../../src/reporting/markdown-report.ts';
import { result } from '../support/builders.ts';

const row = (markdown: string, task: string, stack: string): string[] => {
  const line = markdown.split('\n').find((text) => text.startsWith(`| ${task} | ${stack} |`));
  assert.ok(line, `row for ${task} on ${stack}`);
  return line.split('|').slice(1, -1).map((cell) => cell.trim());
};

describe('MarkdownReport', () => {
  const results = [
    result({ task: 'add-field', stack: 'a' }),
    result({ task: 'add-field', stack: 'a', ownTests: false }),
    result({ task: 'add-field', stack: 'b', solver: new SolverMetrics({ tokens: 1000, toolCalls: 10, wallTimeSeconds: 60 }) }),
    result({ task: 'fix-bug', stack: 'b', hidden: { '01.yaml': false }, solver: new SolverMetrics({ tokens: 500 }) }),
  ];
  const markdown = new MarkdownReport().render(results, { tasks: ['add-field', 'fix-bug', 'add-filter'], stacks: ['a', 'b'] });

  it('gives pass@1 per task per stack with the three graded parts', () => {
    assert.deepEqual(row(markdown, 'add-field', 'a').slice(2, 8), ['2', '1', '0.50', '2/2', '2/2', '1/2']);
    assert.deepEqual(row(markdown, 'fix-bug', 'b').slice(2, 6), ['1', '0', '0.00', '0/1']);
  });

  it('lists tasks without attempts with a dash, not a zero', () => {
    assert.deepEqual(row(markdown, 'add-filter', 'a').slice(2, 6), ['0', '0', '–', '–']);
  });

  it('fills solver columns from results that carry them and leaves the rest blank', () => {
    assert.deepEqual(row(markdown, 'add-field', 'b').slice(8), ['1000', '10', '60']);
    assert.deepEqual(row(markdown, 'add-field', 'a').slice(8), ['', '', '']);
  });

  it('totals per stack with the mean of per-task pass@1', () => {
    const stackB = markdown.split('\n').find((line) => line.startsWith('| b | '))!.split('|').slice(1, -1).map((cell) => cell.trim());
    assert.deepEqual(stackB, ['b', '2', '2', '1', '0.50', '1500', '10', '60']);
    const stackA = markdown.split('\n').find((line) => line.startsWith('| a | '))!.split('|').slice(1, -1).map((cell) => cell.trim());
    assert.deepEqual(stackA, ['a', '1', '2', '1', '0.50', '', '', '']);
  });

  it('cites the scoring method', () => {
    assert.match(markdown, /Chen et al\. 2021/);
    assert.match(markdown, /SWE-bench, Jimenez et al\. 2024/);
  });
});
