import { Cli } from './cli.ts';
import type { Harness } from '../harness.ts';
import type { CliIo } from './command.ts';
import { CheckBaselineCommand } from './commands/check-baseline-command.ts';
import { CheckReferenceCommand } from './commands/check-reference-command.ts';
import { GradeCommand } from './commands/grade-command.ts';
import { ListCommand } from './commands/list-command.ts';
import { PrepareCommand } from './commands/prepare-command.ts';
import { ReportCommand } from './commands/report-command.ts';

/** The CLI with every command registered. */
export const createCli = (io: CliIo, loadHarness?: () => Promise<Harness>): Cli =>
  new Cli(io, loadHarness)
    .register(new PrepareCommand())
    .register(new GradeCommand())
    .register(new ReportCommand())
    .register(new CheckBaselineCommand())
    .register(new CheckReferenceCommand())
    .register(new ListCommand());
