// Opens, saves and reopens every CDXML file the way the editor does.
// usage: node chematic-draw.js FIXTURES OUT (see README.md)
import * as fs from 'fs';
import * as path from 'path';
import { exportCdxml } from '../../web/src/renderer/lib/cdxmlExport';
import { withCdxmlAppearance } from '../../web/src/renderer/lib/appearance';
import { withCdxmlSru } from '../../web/src/renderer/lib/cdxmlDrawing';
import type { MoleculeDto } from '../../web/src/renderer/store/types';

const wasm = require(path.resolve('src/renderer/wasm/pkg-node/chem_wasm'));
const open = (text: string): MoleculeDto => withCdxmlAppearance(text, withCdxmlSru(text, wasm.parse_any(text)));

const [, , source, out] = process.argv;
fs.mkdirSync(out, { recursive: true });
for (const file of fs.readdirSync(source).filter((name) => name.endsWith('.cdxml'))) {
  const write = (extension: string, text: string) => fs.writeFileSync(path.join(out, `${file.slice(0, -6)}.${extension}`), text);
  const writeMol = (molecule: MoleculeDto, extension: string) => {
    try {
      write(extension, wasm.to_mol_v3000(molecule));
    } catch (error) {
      write(`${extension}err`, String(error));
    }
  };
  try {
    const molecule = open(fs.readFileSync(path.join(source, file), 'utf8'));
    if (!molecule.atoms.length) {
      write('err', 'empty');
      continue;
    }
    write('open', `${molecule.atoms.length} ${molecule.bonds.length}`);
    writeMol(molecule, 'mol1');
    const saved = exportCdxml(molecule);
    write('saved.cdxml', saved);
    writeMol(open(saved), 'mol2');
  } catch (error) {
    write('err', String(error));
  }
}
