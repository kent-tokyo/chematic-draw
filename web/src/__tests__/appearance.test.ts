/**
 * @jest-environment node
 *
 * Colours and line styles survive CDXML and show in the figure.
 */
import * as path from 'path';
import { withCdxmlAppearance } from '../renderer/lib/appearance';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import type { MoleculeDto } from '../renderer/store/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const wasm = require(path.join(__dirname, '../renderer/wasm/pkg-node/chem_wasm'));

/** A six-atom chain: bold, dashed, wavy, dative and coloured bonds, and a coloured oxygen. */
function styled(): MoleculeDto {
  const molecule = wasm.parse_any('CCCCCO') as MoleculeDto;
  const looks = [{ style: 'bold' }, { style: 'dashed' }, { style: 'wavy' }, { style: 'dative' }, { color: '#2e7d32' }] as const;
  return {
    ...molecule,
    atoms: molecule.atoms.map((atom) => (atom.element === 'O' ? { ...atom, color: '#d32f2f' } : atom)),
    bonds: molecule.bonds.map((bond, i) => ({ ...bond, ...looks[i] })),
  };
}

const appearance = (molecule: MoleculeDto) => ({
  atoms: molecule.atoms.map((atom) => atom.color ?? null),
  bonds: molecule.bonds.map((bond) => [bond.color ?? null, bond.style ?? null]),
});

describe('colours and line styles', () => {
  it('survive CDXML', () => {
    const text = exportCdxml(styled());
    const read = withCdxmlAppearance(text, wasm.parse_any(text) as MoleculeDto);
    expect(appearance(read)).toEqual(appearance(styled()));
  });

  it('reads Dash of a ChemDraw file as a dashed line and Bold as a wedge', () => {
    const text = exportCdxml(styled()).replace(' ChematicStyle="bold"', '');
    const read = withCdxmlAppearance(text, wasm.parse_any(text) as MoleculeDto);
    expect(read.bonds.slice(0, 2).map((bond) => [bond.stereo, bond.style ?? null])).toEqual([[1, null], [0, 'dashed']]);
    const ours = exportCdxml(styled());
    expect(withCdxmlAppearance(ours, wasm.parse_any(ours) as MoleculeDto).bonds.slice(0, 2).map((bond) => bond.stereo)).toEqual([0, 0]);
  });

  it.each(['to_svg', 'to_svg_acs'])('show in %s', (figure) => {
    const svg: string = wasm[figure](styled());
    expect(svg).toContain('stroke="#2e7d32"');
    expect(svg).toMatch(/fill="#d32f2f"/);
    expect(svg.match(/stroke-dasharray/g)).toHaveLength(1);
    expect(svg.match(/<polyline/g)).toHaveLength(1);
    expect(svg.match(/<polygon/g)).toHaveLength(1);
  });

  it('writes no colour that is not one', () => {
    const molecule = styled();
    molecule.bonds[4] = { ...molecule.bonds[4], color: '"/><script>' };
    expect(wasm.to_svg(molecule)).not.toContain('script');
  });
});
