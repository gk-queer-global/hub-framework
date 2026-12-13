#!/usr/bin/env node
import { createCli } from '../src/cli/default-cli.ts';

const cli = createCli({ out: (line) => console.log(line), err: (line) => console.error(line) });
process.exit(await cli.run(process.argv.slice(2)));
