# ChemDraw CDXML corpus

These 75 `.cdxml` files were saved by ChemDraw. They are copied unchanged from
RDKit's test data at commit `0618b7055a6a42522b84d1acb1fd9f19f20b2ada`:

- `Code/GraphMol/test_data/CDXML/*.cdxml`
- `Code/GraphMol/test_data/CDXML/queries/*.cdxml`

They are redistributed under RDKit's BSD 3-Clause License; see
[LICENSE-RDKIT.txt](LICENSE-RDKIT.txt).

`chemdrawCorpus.test.ts` opens each file through `parse_any`, the path the
editor uses, and compares the result with `baseline.json`. The baseline is a
ratchet: a file that opens today must keep opening with the same structure.
After an engine upgrade that makes more files open, regenerate the baseline
with `UPDATE_CHEMDRAW_BASELINE=1 npm test -- chemdrawCorpus` and review the
diff.
