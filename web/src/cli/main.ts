/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { version } from '../../package.json';
import * as wasmBridge from '../renderer/wasm/wasmBridge';
import { convert, FORMATS, type Format } from './convert';
import { handleLine } from './mcp';
import { checkRoundtrip, compare, editStructure, nameStructures, resolveName, search, validate, type Report } from './tools';

const USAGE = `Usage:
  chematic-draw convert <input|-> --to <${FORMATS.join('|')}> [--style acs|nature|rsc] [-o <output>]
  chematic-draw edit <input|-> <edits.json> [--to <format>] [--style acs|nature|rsc] [-o <output>]
  chematic-draw validate <input|->
  chematic-draw name <input|->
  chematic-draw resolve <compound name>
  chematic-draw compare <input> <input>
  chematic-draw search <SMARTS> <input|->
  chematic-draw roundtrip <input|->
  chematic-draw mcp        serve these tools to an AI assistant (MCP over stdio)

validate, name, resolve, compare, search and roundtrip exit with 1 when the
answer is no (invalid, unnamed, not found, different).
`;

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function read(input: string): string {
  const bytes = readFileSync(input === '-' ? 0 : input);
  return input.toLowerCase().endsWith('.cdx') ? wasmBridge.cdxToCdxml(new Uint8Array(bytes)) : bytes.toString('utf8');
}

const REPORTS: Record<string, [number, (args: string[]) => Report]> = {
  validate: [1, ([input]) => validate(read(input), input)],
  name: [1, ([input]) => nameStructures(read(input), input)],
  resolve: [1, ([name]) => resolveName(name)],
  compare: [2, ([first, second]) => compare(read(first), read(second))],
  search: [2, ([pattern, input]) => search(read(input), pattern, input)],
  roundtrip: [1, ([input]) => checkRoundtrip(read(input), input)],
};

function run(args: string[]) {
  const [command, ...rest] = args;
  if (command === 'mcp') {
    createInterface({ input: process.stdin }).on('line', (line) => {
      const reply = line.trim() ? handleLine(line, version) : null;
      if (reply) process.stdout.write(`${reply}\n`);
    });
    return;
  }
  const report = Object.hasOwn(REPORTS, command ?? '') ? REPORTS[command] : undefined;
  if (report) {
    if (rest.length !== report[0]) fail(USAGE);
    const { output, ok } = report[1](rest);
    process.stdout.write(output);
    if (!ok) process.exitCode = 1;
    return;
  }
  if (command !== 'convert' && command !== 'edit') fail(USAGE);
  const options: Record<string, string> = {};
  const files: string[] = [];
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '--to' || rest[i] === '--style' || rest[i] === '-o') options[rest[i]] = rest[++i] ?? fail(USAGE);
    else files.push(rest[i]);
  }
  const [input, edits] = files;
  const format = (options['--to'] ?? (command === 'edit' ? 'mol' : undefined)) as Format;
  if (files.length !== (command === 'edit' ? 2 : 1) || !FORMATS.includes(format)) fail(USAGE);
  const text = read(input);
  if (command === 'edit') {
    const { output, problems } = editStructure(text, read(edits), format, options['--style']);
    if (options['-o']) writeFileSync(options['-o'], output);
    else process.stdout.write(output);
    for (const problem of problems) process.stderr.write(`${problem}\n`);
    return;
  }
  const result = convert(text, format, { inputName: input, style: options['--style'] });
  if (options['-o']) writeFileSync(options['-o'], result.output);
  else process.stdout.write(result.output);
  for (const error of result.errors) process.stderr.write(`${error}\n`);
  process.stderr.write(`${result.converted} converted, ${result.errors.length} failed\n`);
  if (result.errors.length) process.exitCode = 1;
}

try {
  run(process.argv.slice(2));
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
