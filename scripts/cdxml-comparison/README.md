# CDXML comparison

Opens, saves and reopens the 75 ChemDraw files in
`web/src/__tests__/fixtures/chemdraw-cdxml` with chematic-draw and with
[BondSmith](https://github.com/jameshyojaelee/BondSmith), and judges both with
RDKit (2026.09.3 for the numbers in [COMPARISON.md](../../docs/COMPARISON.md)).

- `open`: the file opens with a structure.
- `self`: the tool's own open, save and reopen gives the same structure.
- `ext`: RDKit reads the saved file as the same molecules as the original.

Atom map numbers, R-group numbers and the kind of generic label (A, Q, X) are
not compared. Element lists are. An atom with no hydrogens stated and a radical
count as the same, because readers differ.

```sh
# From web/, after npm run build:wasm:test
FX=src/__tests__/fixtures/chemdraw-cdxml
npx esbuild ../scripts/cdxml-comparison/chematic-draw.ts --bundle --platform=node --outfile=/tmp/cdxml/run.cjs
node /tmp/cdxml/run.cjs $FX /tmp/cdxml/chematic-draw

# BondSmith cloned next to this repository, at the commit named in COMPARISON.md
cargo run --manifest-path ../scripts/cdxml-comparison/bondsmith/Cargo.toml -- $FX /tmp/cdxml/bondsmith

python ../scripts/cdxml-comparison/judge.py $FX /tmp/cdxml/chematic-draw /tmp/cdxml/bondsmith
```
