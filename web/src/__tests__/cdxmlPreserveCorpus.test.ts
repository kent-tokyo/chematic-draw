/**
 * @jest-environment node
 *
 * Editing a ChemDraw-saved file and writing it back must keep the source
 * document, not rebuild it from the molecule.
 */
import * as fs from 'fs';
import * as path from 'path';
import { captureRichCdxmlSession, serializeCdxmlForPath } from '../renderer/lib/cdxmlWorkflow';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import type { MoleculeDto } from '../renderer/store/types';

const DIR = path.join(__dirname, 'fixtures', 'chemdraw-cdxml');

it('keeps the ChemDraw document after moving the whole structure', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const wasm = require('../renderer/wasm/pkg-node/chem_wasm');
  let opened = 0;
  let preserved = 0;
  for (const file of fs.readdirSync(DIR).filter((name) => name.endsWith('.cdxml'))) {
    const source = fs.readFileSync(path.join(DIR, file), 'utf8');
    let molecule: MoleculeDto;
    try { molecule = wasm.parse_any(source); } catch { continue; }
    if (molecule.atoms.length === 0) continue;
    opened += 1;
    const session = captureRichCdxmlSession(source, file, molecule);
    expect(serializeCdxmlForPath(molecule, file, session)).toBe(source);
    const moved = { ...molecule, atoms: molecule.atoms.map((atom) => ({ ...atom, x: atom.x + 5 })) };
    const output = serializeCdxmlForPath(moved, file, session);
    if (output === exportCdxml(moved)) continue;
    preserved += 1;
    expect(wasm.to_canonical_smiles(wasm.parse_any(output))).toBe(wasm.to_canonical_smiles(molecule));
    expect(output.match(/<page\b/g)?.length).toBe(source.match(/<page\b/g)?.length);
    expect(output.match(/<colortable\b/g)?.length).toBe(source.match(/<colortable\b/g)?.length);
  }
  // 12 files hold abbreviations the editor expands; those are rebuilt.
  expect({ opened, preserved }).toEqual({ opened: 65, preserved: 53 });
}, 600_000);
