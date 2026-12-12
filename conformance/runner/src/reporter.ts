import { writeFile } from 'node:fs/promises';
import type { RunReport } from './model.ts';

/** Formats a run report as readable lines (TAP-like). */
export class TextReporter {
  format(report: RunReport): string {
    const lines = [`# conformance against ${report.baseUrl} (run ${report.runId})`];
    report.cases.forEach((result, index) => {
      lines.push(`${result.passed ? 'ok' : 'not ok'} ${index + 1} - ${result.name} (${result.file})`);
      for (const step of result.steps) {
        if (step.passed) continue;
        lines.push(`  # step "${step.name}" failed`);
        for (const mismatch of step.mismatches) lines.push(`  #   ${mismatch.path}: ${mismatch.message}`);
      }
    });
    lines.push(`# passed ${report.passed}, failed ${report.failed}, ${Math.round(report.durationMs)} ms`);
    return lines.join('\n');
  }
}

/** Writes the full report as JSON for the evaluation harness. */
export class JsonReportWriter {
  async write(report: RunReport, file: string): Promise<void> {
    await writeFile(file, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  }
}
