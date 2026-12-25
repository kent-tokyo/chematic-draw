import { convert, FORMATS, type Format } from './convert';

/** A Model Context Protocol server over newline-delimited JSON-RPC (stdio). */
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
    name: 'describe_structure',
    description: 'Canonical SMILES, formula, molecular weight, logP, TPSA, H-bond donors and acceptors, rotatable bonds.',
    inputSchema: { type: 'object', properties: { input: { type: 'string' } }, required: ['input'] },
  },
];

function callTool(name: unknown, args: Record<string, unknown>) {
  if (typeof args.input !== 'string') throw new Error('input must be a string');
  const format = name === 'describe_structure' ? 'tsv' : args.format;
  if (name !== 'describe_structure' && name !== 'convert_structure') throw new Error(`Unknown tool: ${String(name)}`);
  if (!FORMATS.includes(format as Format)) throw new Error(`Unknown format: ${String(format)}`);
  const result = convert(args.input, format as Format, { style: typeof args.style === 'string' ? args.style : undefined });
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
    case 'tools/list': return reply({ tools: TOOLS });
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
