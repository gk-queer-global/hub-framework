import { Harness } from '../harness.ts';
import { type CliIo, type Command, type CommandContext, UsageError } from './command.ts';

/** Command registry and dispatcher for `hub-ai-evals <command> ...`. */
export class Cli {
  readonly #commands = new Map<string, Command>();
  readonly #io: CliIo;
  readonly #loadHarness: () => Promise<Harness>;

  constructor(io: CliIo, loadHarness: () => Promise<Harness> = () => Harness.load({ progress: (message) => io.err(`# ${message}`) })) {
    this.#io = io;
    this.#loadHarness = loadHarness;
  }

  register(command: Command): this {
    this.#commands.set(command.name, command);
    return this;
  }

  usage(): string {
    return ['usage: hub-ai-evals <command> [arguments]', '', ...[...this.#commands.values()].map((command) => `  ${command.usage}\n      ${command.summary}`)].join('\n');
  }

  async run(argv: readonly string[]): Promise<number> {
    const [name, ...rest] = argv;
    if (name === undefined || name === 'help' || name === '--help' || name === '-h') {
      this.#io.out(this.usage());
      return name === undefined ? 2 : 0;
    }
    const command = this.#commands.get(name);
    if (!command) {
      this.#io.err(`unknown command "${name}"\n\n${this.usage()}`);
      return 2;
    }
    let harness: Promise<Harness> | undefined;
    const context: CommandContext = { io: this.#io, harness: () => (harness ??= this.#loadHarness()) };
    try {
      return await command.run(rest, context);
    } catch (error) {
      if (error instanceof UsageError) {
        this.#io.err(`${error.message}\n\nusage: hub-ai-evals ${command.usage}`);
        return 2;
      }
      this.#io.err(error instanceof Error ? (error.stack ?? error.message) : String(error));
      return 2;
    }
  }
}
