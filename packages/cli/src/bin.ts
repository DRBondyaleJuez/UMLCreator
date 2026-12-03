#!/usr/bin/env node
// Entry point for the `dstudio` command (package.json "bin"). All logic is in cli.ts.
import { runCli } from './cli.js';

process.exitCode = await runCli(process.argv.slice(2));
