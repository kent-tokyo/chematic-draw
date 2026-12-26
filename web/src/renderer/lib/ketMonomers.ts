/**
 * KET macromolecules (Ketcher's "macro" mode): each monomer is a template
 * placed at a point, joined at its attachment points. The editor draws atoms,
 * so every monomer is written out in full and named by a superatom S-group.
 */
interface Point { x: number; y: number }
interface TemplateAtom { label?: string; location?: number[]; stereoLabel?: string; [key: string]: unknown }
interface TemplateBond { type?: number; atoms: number[]; [key: string]: unknown }
interface AttachmentPoint { attachmentAtom: number; leavingGroup?: { atoms: number[] }; type?: string; label?: string }
interface Template { atoms: TemplateAtom[]; bonds: TemplateBond[]; attachmentPoints?: AttachmentPoint[] }
interface Monomer { type?: string; position?: Point; alias?: string; templateId?: string }
interface Endpoint { monomerId?: string; attachmentPointId?: string; moleculeId?: string; atomId?: number | string }
interface Connection { connectionType?: string; endpoint1: Endpoint; endpoint2: Endpoint }
type Root = { nodes?: Array<{ $ref?: string }>; connections?: Connection[] };

/** Room a monomer gets, so that neighbours do not sit on one another. */
const SPACING = 2.6;

/** `R1` is the left end, `R2` the right end, side chains follow from `R3`. */
function attachmentLabels(points: AttachmentPoint[]): Map<string, AttachmentPoint> {
  let side = 3;
  return new Map(points.map((point) => [
    point.label ?? (point.type === 'left' ? 'R1' : point.type === 'right' ? 'R2' : `R${side++}`),
    point,
  ]));
}

/** The document with its monomers turned into one ordinary molecule; other documents are returned as they are. */
export function expandKetMonomers<T extends { root?: Root } & Record<string, unknown>>(document: T): T {
  const nodes = document.root?.nodes ?? [];
  const refs = nodes.flatMap((node) => (node.$ref === undefined ? [] : [node.$ref]));
  const kind = (ref: string) => (document[ref] as Monomer | undefined)?.type;
  const names = refs.filter((ref) => kind(ref) === 'monomer');
  if (!names.length) return document;

  const monomers = names.map((name) => {
    const monomer = document[name] as Monomer;
    const template = document[`monomerTemplate-${monomer.templateId}`] as Template | undefined;
    if (!template?.atoms) throw new Error(`KET monomer template "${monomer.templateId}" is missing`);
    return { name, monomer, template, points: attachmentLabels(template.attachmentPoints ?? []), used: new Set<string>() };
  });
  const byName = new Map(monomers.map((entry) => [entry.name, entry]));

  const joins = (document.root?.connections ?? []).map((connection) => {
    if (connection.connectionType !== 'single') throw new Error(`KET ${connection.connectionType} connection is not supported`);
    return [connection.endpoint1, connection.endpoint2].map((end) => {
      const entry = byName.get(end.monomerId ?? '');
      const point = entry?.points.get(end.attachmentPointId ?? '');
      if (!entry || !point) throw new Error('KET connection refers to something other than a monomer attachment point');
      entry.used.add(end.attachmentPointId!);
      return { entry, atom: point.attachmentAtom };
    });
  });

  // Ketcher places monomers closer than their structures are wide.
  const at = monomers.map(({ monomer }) => monomer.position ?? { x: 0, y: 0 });
  const nearest = Math.min(...at.flatMap((a, i) => at.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))).filter((d) => d > 0), SPACING);
  const spread = SPACING / nearest;

  const atoms: TemplateAtom[] = [];
  const bonds: TemplateBond[] = [];
  const sgroups: Array<{ type: string; name: string; atoms: number[] }> = [];
  const placed = new Map<typeof monomers[number], Map<number, number>>();
  monomers.forEach((entry, i) => {
    const { template, monomer, points, used } = entry;
    // A used attachment point loses its leaving group; an unused hydrogen is implicit anyway.
    const gone = new Set([...points].flatMap(([label, point]) => {
      const leaving = point.leavingGroup?.atoms ?? [];
      return used.has(label) || leaving.every((atom) => template.atoms[atom]?.label === 'H') ? leaving : [];
    }));
    const ids = new Map<number, number>();
    template.atoms.forEach((atom, index) => {
      if (gone.has(index)) return;
      const [x = 0, y = 0] = atom.location ?? [];
      const rest = { ...atom };
      delete rest.stereoLabel;
      ids.set(index, atoms.length);
      atoms.push({ ...rest, location: [x + at[i].x * spread, y + at[i].y * spread, 0] });
    });
    for (const bond of template.bonds) {
      const [from, to] = bond.atoms.map((atom) => ids.get(atom));
      if (from !== undefined && to !== undefined) bonds.push({ ...bond, atoms: [from, to] });
    }
    if (ids.size) sgroups.push({ type: 'SUP', name: monomer.alias ?? monomer.templateId ?? '?', atoms: [...ids.values()] });
    placed.set(entry, ids);
  });
  for (const [a, b] of joins) {
    const [from, to] = [a, b].map((end) => placed.get(end.entry)!.get(end.atom));
    if (from === undefined || to === undefined) throw new Error('KET connection uses an atom that left the monomer');
    bonds.push({ type: 1, atoms: [from, to] });
  }

  const molecule = 'monomersExpanded';
  return {
    ...document,
    [molecule]: { type: 'molecule', atoms, bonds, sgroups },
    root: {
      ...document.root,
      connections: [],
      nodes: [...nodes.filter((node) => node.$ref === undefined || kind(node.$ref) !== 'monomer'), { $ref: molecule }],
    },
  };
}
