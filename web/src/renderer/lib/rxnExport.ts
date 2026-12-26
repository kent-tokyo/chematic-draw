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
/** The first reaction of an RDF file, as RXN text. */
export function rxnFromRdf(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((line) => line.trim() === '$RXN');
  if (start < 0) throw new Error('This RDF file holds no reaction');
  const length = lines.slice(start + 1).findIndex((line) => /^\$(?:DTYPE|RFMT|MFMT|RIREG|REREG)/.test(line));
  return `${lines.slice(start, length < 0 ? undefined : start + 1 + length).join('\n')}\n`;
}

export function importRxn(text: string, parseMol: MolParser): RxnDocument {
  if (text.length > MAX_RXN_TEXT_LENGTH) {
    throw new Error(`RXN file exceeds the ${MAX_RXN_TEXT_LENGTH.toLocaleString()} character limit`);
  }
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines[0]?.trim() !== '$RXN') throw new Error('RXN file must start with $RXN');
  const countIndex = 4;
  const counts = (lines[countIndex] ?? '').trim().split(/\s+/).map(Number);
  if (counts.length < 2 || !Number.isInteger(counts[0]) || !Number.isInteger(counts[1]) || counts.some((n) => n < 0)) {
    throw new Error('RXN reactant/product counts are invalid');
  }
  const expected = counts[0] + counts[1];
  if (expected > MAX_RXN_MOLECULES) {
    throw new Error(`RXN contains ${expected} molecule blocks; maximum is ${MAX_RXN_MOLECULES}`);
  }
  const blocks = text.replace(/\r\n?/g, '\n').split('$MOL\n').slice(1).filter((block) => block.trim().length > 0);
  if (blocks.length !== expected) throw new Error(`RXN contains ${blocks.length} molecule blocks; expected ${expected}`);
  const molecules = blocks.map((block) => parseMol(block));
  return { reactants: molecules.slice(0, counts[0]), products: molecules.slice(counts[0]) };
}
