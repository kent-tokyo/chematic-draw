import { applyPrimitiveEdit, validateMolecule, type Molecule, type MoleculeEdit } from '@chematic/contract';
import { serializeMolecule } from './index';

export type { MoleculeEdit };

/** Apply one immutable, validated edit without importing a UI framework. */
export function applyMoleculeEdit(molecule: Molecule, edit: MoleculeEdit): Molecule {
  const next = applyPrimitiveEdit(JSON.parse(serializeMolecule(molecule)) as Molecule, edit);
  const errors = validateMolecule(next);
  if (errors.length) throw new Error(`Molecule edit rejected: ${errors.join('; ')}`);
  return next;
}
