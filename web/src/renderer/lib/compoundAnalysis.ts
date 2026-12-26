/** The structure work behind the compound table, run in the analysis worker. */
import type { MoleculeDto, PropertiesDto } from '../store/types';
import type { CompoundFacts, CompoundRow } from './compoundTable';

export type CompoundInput = Pick<CompoundRow, 'kind' | 'structure'>;
export interface CompoundEngine {
  parse(text: string): MoleculeDto | null | undefined;
  properties(molecule: MoleculeDto): PropertiesDto;
  smiles(molecule: MoleculeDto): string;
  match(molecule: MoleculeDto, smarts: string): ArrayLike<number>;
  svg(molecule: MoleculeDto): string;
  molfile(molecule: MoleculeDto): string;
}

function read(input: CompoundInput, engine: CompoundEngine): MoleculeDto {
  const molecule = input.structure ? engine.parse(input.structure) : null;
  if (!molecule?.atoms.length) throw new Error('Not a structure');
  return molecule;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const round = (value: number) => Math.round(value * 100) / 100;

export function describeCompounds(inputs: CompoundInput[], engine: CompoundEngine): CompoundFacts[] {
  return inputs.map((input) => {
    try {
      const molecule = read(input, engine);
      const p = engine.properties(molecule);
      return { smiles: engine.smiles(molecule), formula: p.formula, mw: round(p.molecular_weight), logp: round(p.logp), tpsa: round(p.tpsa), hbd: p.hbd, hba: p.hba };
    } catch (error) {
      return { error: message(error) };
    }
  });
}

/** Whether each compound holds the substructure. A pattern that cannot be read throws. */
export function matchCompounds(inputs: CompoundInput[], smarts: string, engine: CompoundEngine): boolean[] {
  engine.match(read({ kind: 'smiles', structure: 'C' }, engine), smarts);
  return inputs.map((input) => {
    try {
      return engine.match(read(input, engine), smarts).length > 0;
    } catch {
      return false;
    }
  });
}

/** A picture or a molfile of each compound; empty for one that cannot be read. */
export function renderCompounds(inputs: CompoundInput[], to: 'svg' | 'molfile', engine: CompoundEngine): string[] {
  return inputs.map((input) => {
    try {
      return engine[to](read(input, engine));
    } catch {
      return '';
    }
  });
}
