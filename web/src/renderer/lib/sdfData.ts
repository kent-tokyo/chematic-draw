import type { SdfField } from '@chematic/contract';

/** Data items ("> <NAME>") of the first record in SDF text. */
export function parseSdfFields(text: string): SdfField[] {
  const lines = text.split(/\r\n?|\n/);
  const end = lines.findIndex((line) => /^M {2}END/.test(line));
  const fields: SdfField[] = [];
  if (end < 0) return fields;
  for (let i = end + 1; i < lines.length && !lines[i].startsWith('$$$$'); i += 1) {
    const name = lines[i].startsWith('>') ? /<([^<>]*)>/.exec(lines[i])?.[1] : undefined;
    if (name === undefined) continue;
    const value: string[] = [];
    // A blank line ends a data item, so a value may contain "$$$$" or ">" lines.
    while (i + 1 < lines.length && lines[i + 1].trim() !== '') value.push(lines[++i]);
    fields.push({ name, value: value.join('\n') });
  }
  return fields;
}

/** Add data items to a single-record SDF written by the core. */
export function withSdfFields(sdf: string, fields: SdfField[] | undefined): string {
  if (!fields?.length) return sdf;
  const end = sdf.lastIndexOf('$$$$');
  if (end < 0) return sdf;
  const data = fields.map(({ name, value }) => `>  <${name}>\n${value ? `${value}\n` : ''}\n`).join('');
  return sdf.slice(0, end) + data + sdf.slice(end);
}
