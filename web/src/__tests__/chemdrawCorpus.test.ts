/**
 * @jest-environment node
 *
 * ChemDraw CDXML corpus ratchet.
 *
 * Opens each ChemDraw-saved file in fixtures/chemdraw-cdxml the way
 * parseMolecule (the editor's open path) does, then writes it back with the editor's
 * CDXML exporter and opens it again. The outcome is compared with
 * baseline.json:
 *
 * - a file that opened keeps opening with the same atoms, bonds and SMILES;
 * - a file that survived the round trip (same SMILES, query bonds and line
 *   styles) keeps surviving it;
 * - a file that now opens but did not before fails the test until the
 *   baseline is regenerated, so the published numbers stay accurate.
 *
 * Regenerate with: UPDATE_CHEMDRAW_BASELINE=1 npm test -- chemdrawCorpus
 */
import * as fs from 'fs';
import * as path from 'path';
import { withCdxmlAppearance } from '../renderer/lib/appearance';
import { withCdxmlSru } from '../renderer/lib/cdxmlDrawing';
import { exportCdxml } from '../renderer/lib/cdxmlExport';
import type { MoleculeDto } from '../renderer/store/types';

interface CorpusResult {
  status: 'ok' | 'empty' | 'error';
  error?: string;
  atoms?: number;
  bonds?: number;
  smiles?: string;
  roundTrip?: boolean;
}

const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'chemdraw-cdxml');
const BASELINE_PATH = path.join(FIXTURE_DIR, 'baseline.json');

let wasm: any;

function canonical(mol: MoleculeDto): string {
  try {
    return wasm.to_canonical_smiles(mol);
  } catch (error) {
    return `!${String(error).slice(0, 120)}`;
  }
}

const open = (source: string): MoleculeDto => withCdxmlAppearance(source, withCdxmlSru(source, wasm.parse_any(source)));

/** What canonical SMILES does not say about the bonds. */
const bondLooks = (mol: MoleculeDto) => mol.bonds.map((bond) => `${bond.query ?? ''}:${bond.style ?? ''}`).sort().join();

function evaluate(source: string): CorpusResult {
  let mol: MoleculeDto;
  try {
    mol = open(source);
  } catch (error) {
    return { status: 'error', error: String(error).slice(0, 200) };
  }
  if (mol.atoms.length === 0) return { status: 'empty' };
  const smiles = canonical(mol);
  let roundTrip = false;
  try {
    const back = open(exportCdxml(mol));
    roundTrip = canonical(back) === smiles && bondLooks(back) === bondLooks(mol);
  } catch {
    roundTrip = false;
  }
  return { status: 'ok', atoms: mol.atoms.length, bonds: mol.bonds.length, smiles, roundTrip };
}

function evaluateCorpus(): Record<string, CorpusResult> {
  const results: Record<string, CorpusResult> = {};
  for (const file of fs.readdirSync(FIXTURE_DIR).filter((name) => name.endsWith('.cdxml')).sort()) {
    results[file] = evaluate(fs.readFileSync(path.join(FIXTURE_DIR, file), 'utf8'));
  }
  return results;
}

function summarize(results: Record<string, CorpusResult>) {
  const values = Object.values(results);
  return {
    files: values.length,
    opened: values.filter((r) => r.status === 'ok').length,
    roundTrip: values.filter((r) => r.roundTrip).length,
  };
}

describe('ChemDraw CDXML corpus', () => {
  let results: Record<string, CorpusResult>;

  beforeAll(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    wasm = require('../renderer/wasm/pkg-node/chem_wasm');
    results = evaluateCorpus();
    if (process.env.UPDATE_CHEMDRAW_BASELINE === '1') {
      fs.writeFileSync(BASELINE_PATH, `${JSON.stringify({ summary: summarize(results), files: results }, null, 2)}\n`);
    }
  });

  it('has a baseline entry for every fixture', () => {
    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
    expect(Object.keys(baseline.files).sort()).toEqual(Object.keys(results).sort());
  });

  it('matches the recorded baseline', () => {
    const baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8')) as {
      summary: ReturnType<typeof summarize>;
      files: Record<string, CorpusResult>;
    };
    const regressions: string[] = [];
    const improvements: string[] = [];
    for (const [file, expected] of Object.entries(baseline.files)) {
      const actual = results[file];
      if (!actual) continue;
      if (expected.status === 'ok') {
        if (actual.status !== 'ok') regressions.push(`${file}: no longer opens (${actual.status} ${actual.error ?? ''})`);
        else if (actual.atoms !== expected.atoms || actual.bonds !== expected.bonds || actual.smiles !== expected.smiles) {
          regressions.push(`${file}: structure changed ${expected.smiles} -> ${actual.smiles}`);
        } else if (expected.roundTrip && !actual.roundTrip) regressions.push(`${file}: round trip no longer preserves the structure`);
        else if (!expected.roundTrip && actual.roundTrip) improvements.push(`${file}: round trip now preserves the structure`);
      } else if (actual.status === 'ok') {
        improvements.push(`${file}: now opens`);
      }
    }
    expect(regressions).toEqual([]);
    // Improvements are welcome, but the baseline (and the published numbers)
    // must be regenerated so they stay accurate.
    expect(improvements).toEqual([]);
    expect(summarize(results)).toEqual(baseline.summary);
  });
});
