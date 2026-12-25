/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { version } from '../../package.json';
import * as wasmBridge from '../renderer/wasm/wasmBridge';
import { convert, FORMATS, type Format } from './convert';
import { handleLine } from './mcp';

const USAGE = `Usage:
  chematic-draw convert <input|-> --to <${FORMATS.join('|')}> [--style acs|nature|rsc] [-o <output>]
  chematic-draw mcp        serve the converter to an AI assistant (MCP over stdio)
`;

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function run(args: string[]) {
  const [command, ...rest] = args;
  if (command === 'mcp') {
    createInterface({ input: process.stdin }).on('line', (line) => {
      const reply = line.trim() ? handleLine(line, version) : null;
      if (reply) process.stdout.write(`${reply}\n`);
    });
    return;
  }
  if (command !== 'convert') fail(USAGE);
  const options: Record<string, string> = {};
  let input: string | undefined;
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === '--to' || rest[i] === '--style' || rest[i] === '-o') options[rest[i]] = rest[++i] ?? fail(USAGE);
    else input = rest[i];
  }
  const format = options['--to'] as Format;
  if (!input || !FORMATS.includes(format)) fail(USAGE);
  const bytes = readFileSync(input === '-' ? 0 : input);
  const text = input.toLowerCase().endsWith('.cdx') ? wasmBridge.cdxToCdxml(new Uint8Array(bytes)) : bytes.toString('utf8');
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
