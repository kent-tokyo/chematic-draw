import { MoleculeDto } from '../store/types';
import type { RxnDocument as ContractRxnDocument, RxnV2000Loss as ContractRxnV2000Loss } from '../../../../packages/chematic-contract/src/index';
export type { RxnDocument, RxnV2000Loss, RxnV2000LossCode } from '../../../../packages/chematic-contract/src/index';
type RxnDocument = ContractRxnDocument;
type RxnV2000Loss = ContractRxnV2000Loss;

/** Return semantic fields that RXN V2000 cannot represent. */
export function rxnV2000Losses(document: RxnDocument): RxnV2000Loss[] {
  const losses: RxnV2000Loss[] = [];
  if (document.agents && document.agents.length > 0) {
    losses.push({ code: 'agents', message: 'RXN V2000 cannot preserve non-participating agents; export reaction-document JSON v2 instead.' });
  }
  if (document.reactantCoefficients?.some((coefficient) => coefficient !== 1) || document.productCoefficients?.some((coefficient) => coefficient !== 1)) {
    losses.push({ code: 'coefficients', message: 'RXN V2000 cannot preserve stoichiometric coefficients; export reaction-document JSON v2 instead.' });
  }
  return losses;
}

export function rxnSchemeV2000Losses(stepCount: number): RxnV2000Loss[] {
  return stepCount === 1 ? [] : [{ code: 'multi-step', message: 'RXN export supports one authored step; use JSON for multi-step schemes. RXN V2000 cannot preserve multiple reaction-step boundaries.' }];
}

type MolWriter = (molecule: MoleculeDto) => string;
type MolParser = (text: string) => MoleculeDto;

/** Bounds applied before RXN blocks are handed to the molecule parser. */
export const MAX_RXN_TEXT_LENGTH = 10_000_000;
export const MAX_RXN_MOLECULES = 256;

/**
 * A molecule whose atoms all sit on one point has no drawing to keep. Files
 * written by 2.1.0 and earlier are like this.
 */
export function lacksCoordinates(molecule: MoleculeDto): boolean {
  const [first] = molecule.atoms;
  return molecule.atoms.length > 1 && molecule.atoms.every((atom) => atom.x === first.x && atom.y === first.y);
}

/** Write the authored reactants/products to MDL RXN V2000. */
export function exportRxn(document: RxnDocument, writeMol: MolWriter): string {
  const molecules = [...document.reactants, ...document.products];
  let output = '$RXN\n\n     chematic-draw\n\n';
  output += `${document.reactants.length.toString().padStart(3)}${document.products.length.toString().padStart(3)}\n`;
  for (const molecule of molecules) output += `$MOL\n${writeMol(molecule)}`;
  return output;
}

/** Parse an MDL RXN V2000 document without guessing missing molecule blocks. */
/** Write a reaction as MDL RXN V3000, which also holds agents. */
export function exportRxnV3000(document: RxnDocument, writeMol: MolWriter): string {
  const agents = document.agents ?? [];
  const ctab = (molecule: MoleculeDto) => {
    const lines = writeMol(molecule).split('\n');
    const begin = lines.findIndex((line) => line.startsWith('M  V30 BEGIN CTAB'));
    const end = lines.findIndex((line) => line.startsWith('M  V30 END CTAB'));
    if (begin < 0 || end < 0) throw new Error('A molecule block could not be written');
    return lines.slice(begin, end + 1).join('\n');
  };
  const section = (name: string, molecules: MoleculeDto[]) => (molecules.length
    ? [`M  V30 BEGIN ${name}`, ...molecules.map(ctab), `M  V30 END ${name}`]
    : []);
  return [
    '$RXN V3000', '', '     chematic-draw', '',
    `M  V30 COUNTS ${document.reactants.length} ${document.products.length}${agents.length ? ` ${agents.length}` : ''}`,
    ...section('REACTANT', document.reactants),
    ...section('PRODUCT', document.products),
    ...section('AGENT', agents),
    'M  END', '',
  ].join('\n');
}

function importRxnV3000(lines: string[], parseMol: MolParser): RxnDocument {
  const sides: Record<string, MoleculeDto[]> = { REACTANT: [], PRODUCT: [], AGENT: [] };
  let side: string | null = null;
  let ctab: string[] | null = null;
  let total = 0;
  for (const line of lines) {
    const begin = /^M {2}V30 BEGIN (REACTANT|PRODUCT|AGENT)/.exec(line);
    if (begin) side = begin[1];
    else if (line.startsWith('M  V30 BEGIN CTAB')) ctab = [line];
    else if (line.startsWith('M  V30 END CTAB')) {
      if (!ctab || !side) throw new Error('RXN V3000 has a molecule outside a reactant, product or agent block');
      if (++total > MAX_RXN_MOLECULES) throw new Error(`RXN contains more than ${MAX_RXN_MOLECULES} molecule blocks; maximum is ${MAX_RXN_MOLECULES}`);
      const molfile = ['', '  chematic-draw', '', '  0  0  0  0  0  0  0  0  0  0999 V3000', ...ctab, line, 'M  END', ''].join('\n');
      sides[side].push(parseMol(molfile));
      ctab = null;
    } else ctab?.push(line);
  }
  const counts = lines.find((line) => line.startsWith('M  V30 COUNTS'))?.trim().split(/\s+/).slice(3).map(Number) ?? [];
  if (counts[0] !== sides.REACTANT.length || counts[1] !== sides.PRODUCT.length) {
    throw new Error('RXN V3000 molecule blocks do not match its counts');
  }
  return { reactants: sides.REACTANT, products: sides.PRODUCT, ...(sides.AGENT.length > 0 && { agents: sides.AGENT }) };
}

/** `reactants>agents>products` as SMILES. */
export function exportReactionSmiles(document: RxnDocument, writeSmiles: MolWriter): string {
  const side = (molecules: MoleculeDto[]) => molecules.map(writeSmiles).join('.');
  return `${side(document.reactants)}>${side(document.agents ?? [])}>${side(document.products)}\n`;
}

/**
 * Read one reaction SMILES. A dot separates molecules, so the ions of a salt
 * become separate molecules; a CXSMILES block after the reaction is ignored.
 */
export function importReactionSmiles(text: string, parseSmiles: MolParser): RxnDocument {
  if (text.length > MAX_RXN_TEXT_LENGTH) throw new Error('Reaction SMILES is too long');
  const [reaction] = text.trim().split(/\s+/);
  const parts = reaction.split('>');
  if (parts.length !== 3) throw new Error('A reaction SMILES has the form reactants>agents>products');
  const [reactants, agents, products] = parts.map((part) => part.split('.').filter(Boolean));
  if (reactants.length + agents.length + products.length > MAX_RXN_MOLECULES) {
    throw new Error(`A reaction holds at most ${MAX_RXN_MOLECULES} molecules; maximum is ${MAX_RXN_MOLECULES}`);
  }
  const read = (side: string[]) => side.map((smiles) => parseSmiles(smiles));
  return { reactants: read(reactants), products: read(products), ...(agents.length > 0 && { agents: read(agents) }) };
}

/** An RDF file with one record for each reaction. */
export function exportRdf(reactions: RxnDocument[], writeMol: MolWriter, date: Date = new Date()): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const stamp = `${two(date.getMonth() + 1)}/${two(date.getDate())}/${two(date.getFullYear() % 100)} ${two(date.getHours())}:${two(date.getMinutes())}`;
  return `$RDFILE 1\n$DATM    ${stamp}\n${reactions.map((reaction) => `$RFMT\n${exportRxnV3000(reaction, writeMol)}`).join('')}`;
}

/** The reactions of an RDF file, each as RXN text. */
export function rdfReactions(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const reactions: string[] = [];
  lines.forEach((line, start) => {
    if (!line.startsWith('$RXN')) return;
    const length = lines.slice(start + 1).findIndex((next) => /^\$(?:DTYPE|RFMT|MFMT|RIREG|REREG|RXN)/.test(next));
    reactions.push(`${lines.slice(start, length < 0 ? undefined : start + 1 + length).join('\n')}\n`);
  });
  if (reactions.length === 0) throw new Error('This RDF file holds no reaction');
  return reactions;
}

export function importRxn(text: string, parseMol: MolParser): RxnDocument {
  if (text.length > MAX_RXN_TEXT_LENGTH) {
    throw new Error(`RXN file exceeds the ${MAX_RXN_TEXT_LENGTH.toLocaleString()} character limit`);
  }
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines[0]?.trim() === '$RXN V3000') return importRxnV3000(lines, parseMol);
  if (lines[0]?.trim() !== '$RXN') throw new Error('RXN file must start with $RXN');
  const countIndex = 4;
  const counts = (lines[countIndex] ?? '').trim().split(/\s+/).map(Number);
  if (counts.length < 2 || !Number.isInteger(counts[0]) || !Number.isInteger(counts[1]) || counts.some((n) => n < 0)) {
    throw new Error('RXN reactant/product counts are invalid');
  }
  // Some writers give the agents as a third count, after the products.
  const agentCount = counts[2] ?? 0;
  const expected = counts[0] + counts[1] + agentCount;
  if (expected > MAX_RXN_MOLECULES) {
    throw new Error(`RXN contains ${expected} molecule blocks; maximum is ${MAX_RXN_MOLECULES}`);
  }
  const blocks = text.replace(/\r\n?/g, '\n').split('$MOL\n').slice(1).filter((block) => block.trim().length > 0);
  if (blocks.length !== expected) throw new Error(`RXN contains ${blocks.length} molecule blocks; expected ${expected}`);
  const molecules = blocks.map((block) => parseMol(block));
  return {
    reactants: molecules.slice(0, counts[0]),
    products: molecules.slice(counts[0], counts[0] + counts[1]),
    ...(agentCount > 0 && { agents: molecules.slice(counts[0] + counts[1]) }),
  };
}
