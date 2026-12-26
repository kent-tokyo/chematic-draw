import { MoleculeDto } from '../store/types';
import type { ExportLoss, MoleculeExportFormat } from '../../../../packages/chematic-contract/src/index';

export type { ExportLoss, MoleculeExportFormat } from '../../../../packages/chematic-contract/src/index';

const extensionToFormat: Record<string, MoleculeExportFormat> = {
  smi: 'smiles',
  smiles: 'smiles',
  mol: 'mol-v2000',
  rxn: 'rxn-v2000',
  sdf: 'sdf',
  cml: 'cml',
  cdxml: 'cdxml',
  ket: 'ket',
};
const CDXML_ELEMENTS = new Set(['H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca', 'Fe', 'Cu', 'Zn', 'Br', 'Ag', 'I']);

export function formatForFilePath(filePath: string): MoleculeExportFormat {
  const extension = filePath.split(/[\\/.]/).pop()?.toLowerCase() ?? '';
  return extensionToFormat[extension] ?? 'mol-v2000';
}

export function exportLosses(molecule: MoleculeDto, format: MoleculeExportFormat): ExportLoss[] {
  const losses: ExportLoss[] = [];
  const wildcardCount = molecule.atoms.filter((atom) => atom.wildcard === true).length;
  const isotopeCount = molecule.atoms.filter((atom) => atom.isotope !== undefined).length;
  const molFormats: MoleculeExportFormat[] = ['mol-v2000', 'rxn-v2000', 'sdf', 'cml', 'cdxml'];
  const drawingCount = (molecule.drawing?.texts.length ?? 0) + (molecule.drawing?.arrows.length ?? 0) + (molecule.drawing?.brackets.length ?? 0) + (molecule.drawing?.shapes?.length ?? 0);

  // KET holds text and arrows, not brackets or shapes.
  const lostDrawing = format === 'cdxml' ? 0 : format === 'ket' ? (molecule.drawing?.brackets.length ?? 0) + (molecule.drawing?.shapes?.length ?? 0) : drawingCount;
  if (lostDrawing > 0) {
    losses.push({ code: 'drawing', message: `${lostDrawing} drawing annotation${lostDrawing === 1 ? '' : 's'} can only be preserved in a session bundle.` });
  }

  if (format !== 'cdxml' && molecule.drawing?.texts.some((item) => item.runs)) {
    losses.push({ code: 'unsupported-format', message: 'Bold, italic, sizes and colours of page text can only be saved as CDXML or in a session bundle.' });
  }

  const bent = format === 'ket' ? molecule.drawing?.arrows.filter((arrow) => arrow.sweep && !arrow.ket).length ?? 0 : 0;
  if (bent > 0) {
    losses.push({ code: 'drawing', message: `${bent} curved arrow${bent === 1 ? ' is' : 's are'} saved straight in KET.` });
  }

  const ketOnly = (molecule.ket?.sgroups.length ?? 0)
    + molecule.atoms.filter((atom) => atom.ket?.stereoLabel !== undefined || atom.ket?.type !== undefined || atom.ket?.queryProperties !== undefined).length
    + molecule.bonds.filter((bond) => bond.ket?.type !== undefined).length;
  if (ketOnly > 0 && format !== 'ket') {
    losses.push({ code: 'unsupported-format', message: 'S-groups, enhanced stereo labels and query features from KET can only be saved as KET or in a session bundle.' });
  }

  const sgroupCount = molecule.sgroups?.length ?? 0;
  if (sgroupCount > 0 && !['ket', 'mol-v2000', 'sdf'].includes(format)) {
    losses.push({ code: 'unsupported-format', message: `${sgroupCount} superatom or data S-group${sgroupCount === 1 ? '' : 's'} will be dropped by this format.` });
  }
  const sruCount = molecule.sru?.length ?? 0;
  if (sruCount > 0 && !['ket', 'mol-v2000', 'sdf', 'cdxml'].includes(format)) {
    losses.push({ code: 'unsupported-format', message: `${sruCount} polymer repeating unit${sruCount === 1 ? '' : 's'} will be dropped by this format.` });
  }

  if (format !== 'cdxml' && [...molecule.atoms, ...molecule.bonds].some((item) => item.color || ('style' in item && item.style))) {
    losses.push({ code: 'unsupported-format', message: 'Highlight colours and line styles can only be saved as CDXML or in a session bundle.' });
  }

  const fieldCount = molecule.sdf_fields?.length ?? 0;
  if (fieldCount > 0 && format !== 'sdf') {
    losses.push({ code: 'sdf-data', message: `${fieldCount} SDF data field${fieldCount === 1 ? '' : 's'} can only be saved as SDF or in a session bundle.` });
  }

  if (format === 'cdxml') {
    const unsupportedElements = [...new Set(molecule.atoms.filter((atom) => !atom.wildcard && !CDXML_ELEMENTS.has(atom.element)).map((atom) => atom.element))];
    if (unsupportedElements.length > 0) {
      losses.push({ code: 'unsupported-format', message: `CDXML cannot write element${unsupportedElements.length === 1 ? '' : 's'}: ${unsupportedElements.join(', ')}.` });
    }
    const unsupportedBondOrders = [...new Set(molecule.bonds.filter((bond) => ![0, 1, 2, 3, 4].includes(bond.order)).map((bond) => bond.order))];
    if (unsupportedBondOrders.length > 0) {
      losses.push({ code: 'unsupported-format', message: `CDXML cannot write bond order${unsupportedBondOrders.length === 1 ? '' : 's'}: ${unsupportedBondOrders.join(', ')}.` });
    }
  }

  const hydrogenBonds = molecule.bonds.filter((bond) => bond.order === 0).length;
  if (hydrogenBonds > 0 && format !== 'cdxml' && format !== 'ket') {
    losses.push({ code: 'unsupported-format', message: `${hydrogenBonds} hydrogen bond${hydrogenBonds === 1 ? '' : 's'} may be read as another bond from this format.` });
  }

  if (wildcardCount > 0 && molFormats.includes(format) && format !== 'cdxml') {
    losses.push({
      code: 'wildcard',
      message: `${wildcardCount} wildcard atom${wildcardCount === 1 ? '' : 's'} will be written as ordinary carbon by this format.`,
    });
  }

  if (isotopeCount > 0 && (format === 'mol-v2000' || format === 'rxn-v2000' || format === 'sdf')) {
    losses.push({
      code: 'isotope',
      message: `${isotopeCount} isotope label${isotopeCount === 1 ? '' : 's'} will be dropped by this format.`,
    });
  }

  return losses;
}

export function exportLossMessage(filePath: string, losses: ExportLoss[]): string {
  return [
    `Exporting to ${filePath} may lose chemical information:`,
    ...losses.map((loss) => `• ${loss.message}`),
    '',
    'Continue anyway?',
  ].join('\n');
}
