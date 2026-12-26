import { convert, FORMATS, type Format } from './convert';
import { checkRoundtrip, compare, nameStructures, resolveName, search, validate, type Report } from './tools';

/** A Model Context Protocol server over newline-delimited JSON-RPC (stdio). */
const text = (description?: string) => ({ type: 'string', ...(description && { description }) });
const records = text('The structure text. Several SDF records, or SMILES lines, are allowed.');

/** A tool that answers with a report, and the arguments it needs. */
const tool = (name: string, description: string, properties: Record<string, object>, run: (args: Record<string, string>) => Report) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required: Object.keys(properties) },
  run,
});

const REPORTS = [
  tool('validate_structure', 'Check structures for unreadable input and impossible valences.', { input: records }, (a) => validate(a.input)),
  tool('name_structure', 'Systematic English name of each structure (offline; not every structure can be named).', { input: records }, (a) => nameStructures(a.input)),
  tool('resolve_name', 'SMILES for a compound name (English, Japanese, Chinese or Korean; offline).', { name: text() }, (a) => resolveName(a.name)),
  tool('compare_structures', 'Same compound or not (InChI), Tanimoto similarity and common substructure.', { first: text(), second: text() }, (a) => compare(a.first, a.second)),
  tool('search_substructure', 'The records that hold a SMARTS pattern.', { input: records, smarts: text() }, (a) => search(a.input, a.smarts)),
  tool('check_roundtrip', 'Save in SMILES, MOL, SDF and CML, read back and report any InChI change.', { input: records }, (a) => checkRoundtrip(a.input)),
];

const TOOLS = [
  {
    name: 'convert_structure',
    description: 'Convert chemical structures (SMILES, MOL, SDF, CML, CDXML, InChI) to another format, or draw one as SVG.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'The structure text. Several SDF records are allowed.' },
        format: { type: 'string', enum: FORMATS.filter((format) => format !== 'tsv') },
        style: { type: 'string', enum: ['default', 'acs', 'nature', 'rsc'], description: 'Drawing style for svg.' },
      },
      required: ['input', 'format'],
    },
  },
  {
    name: 'convert_sdf',
    description: 'Convert every record of an SDF file to SDF, SMILES or a property table, listing the records that fail.',
    inputSchema: {
      type: 'object',
      properties: { input: records, format: { type: 'string', enum: ['sdf', 'smi', 'tsv'] } },
      required: ['input', 'format'],
    },
  },
  {
    name: 'describe_structure',
    description: 'Canonical SMILES, formula, molecular weight, logP, TPSA, H-bond donors and acceptors, rotatable bonds.',
    inputSchema: { type: 'object', properties: { input: { type: 'string' } }, required: ['input'] },
  },
];

function callTool(name: unknown, args: Record<string, unknown>) {
  const report = REPORTS.find((candidate) => candidate.name === name);
  if (report) {
    for (const key of report.inputSchema.required) {
      if (typeof args[key] !== 'string') throw new Error(`${key} must be a string`);
    }
    // "Different", "invalid" and "not found" are answers, not failures.
    return report.run(args as Record<string, string>).output || 'Nothing found';
  }
  if (name !== 'describe_structure' && name !== 'convert_structure' && name !== 'convert_sdf') throw new Error(`Unknown tool: ${String(name)}`);
  if (typeof args.input !== 'string') throw new Error('input must be a string');
  const format = name === 'describe_structure' ? 'tsv' : args.format;
  if (name === 'convert_sdf' && !['sdf', 'smi', 'tsv'].includes(format as string)) throw new Error(`Unknown format: ${String(format)}`);
  if (!FORMATS.includes(format as Format)) throw new Error(`Unknown format: ${String(format)}`);
  const result = convert(args.input, format as Format, {
    inputName: name === 'convert_sdf' ? 'input.sdf' : undefined,
    style: typeof args.style === 'string' ? args.style : undefined,
  });
  if (result.converted === 0) throw new Error(result.errors.join('\n'));
  return [result.output, ...result.errors].join('\n');
}

/** The reply to one line from the client, or null when it expects none. */
export function handleLine(line: string, version: string): string | null {
  let request: { id?: number | string; method?: string; params?: { name?: unknown; arguments?: Record<string, unknown>; protocolVersion?: unknown } };
  try {
    request = JSON.parse(line);
  } catch {
    return JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  const { id, method, params } = request;
  if (id === undefined) return null;
  const reply = (result: object) => JSON.stringify({ jsonrpc: '2.0', id, result });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'chematic-draw', version },
      });
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: [...TOOLS, ...REPORTS.map(({ run: _, ...listed }) => listed)] });
    case 'tools/call':
      try {
        return reply({ content: [{ type: 'text', text: callTool(params?.name, params?.arguments ?? {}) }] });
      } catch (error) {
        return reply({ content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true });
      }
    default:
      return JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}
