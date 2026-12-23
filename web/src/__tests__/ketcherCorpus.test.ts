/**
 * @jest-environment node
 *
 * Files from Ketcher's test data, opened and saved as KET again.
 */
import { readFileSync } from 'fs';
import { gunzipSync } from 'zlib';
import { parseKet, writeKet } from '../renderer/lib/ket';

interface Doc { root: { nodes: Array<{ $ref?: string }> }; [key: string]: any }

const corpus = JSON.parse(gunzipSync(readFileSync(`${__dirname}/fixtures/ketcher/corpus.json.gz`)).toString()) as Record<string, Doc>;

/** What a saved file must still hold. */
function contents(doc: Doc): Record<string, number> {
  const molecules = doc.root.nodes.filter((node) => node.$ref).map((node) => doc[node.$ref!]);
  const atoms = molecules.flatMap((molecule) => molecule.atoms ?? []);
  const bonds = molecules.flatMap((molecule) => molecule.bonds ?? []);
  return {
    nodes: doc.root.nodes.length,
    molecules: molecules.length,
    atoms: atoms.length,
    bonds: bonds.length,
    stereoBonds: bonds.filter((bond) => bond.stereo).length,
    stereoLabels: atoms.filter((atom) => atom.stereoLabel).length,
    sgroups: molecules.flatMap((molecule) => molecule.sgroups ?? []).length,
    queries: atoms.filter((atom) => atom.queryProperties || atom.type).length + bonds.filter((bond) => bond.type > 4 || bond.customQuery).length,
  };
}

it('keeps the content of Ketcher files through save', () => {
  const unopened: string[] = [];
  const changed: string[] = [];
  for (const [name, doc] of Object.entries(corpus)) {
    let saved: Doc;
    try {
      saved = JSON.parse(writeKet(parseKet(JSON.stringify(doc)))) as Doc;
    } catch (error) {
      unopened.push(`${name}: ${String(error)}`);
      continue;
    }
    const before = contents(doc);
    const after = contents(saved);
    if (Object.keys(before).some((key) => before[key] !== after[key])) changed.push(`${name}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  }
  expect(changed).toEqual([]);
  expect(unopened).toEqual([]);
});
