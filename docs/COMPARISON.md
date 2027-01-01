# Chemical structure editor comparison

Compare workflows, not feature scores. Competitor capabilities and licensing
change independently, so consult their current documentation before making a
procurement decision. chematic-draw is an open-source, offline-first desktop
editor for Windows, macOS, and Linux.

## At a glance

| Need | chematic-draw | Important qualification |
|---|---|---|
| Local 2D drawing and reaction schemes | Supported | Browser application; chemistry runs in Rust/WASM. |
| SMILES, MOL, SDF, and CML exchange | Supported | Check the [round-trip matrix](INTEROP.md) for format-specific loss. |
| SMARTS and query editing | Supported subset | Unsupported query semantics are rejected rather than guessed. |
| 3D inspection | Supported | XYZ/PDB are coordinate imports; this is not a conformer database. |
| Rich reaction schemes | Supported in JSON v2 | RXN V2000 is intentionally one-step and loss-aware. |
| ChemDraw document exchange | Supported CDXML subset | Advanced presentation semantics are not reproduced losslessly. |
| Browser collaboration or signed distribution | Not a product guarantee | The product is local-first; signing depends on release credentials. |

## Measured: opening ChemDraw files

The test suite opens 75 CDXML files saved by ChemDraw (RDKit's CDXML test
data, BSD 3-Clause) through the editor's own open path, then saves and reopens
each one. The current results, recorded in
[`baseline.json`](../web/src/__tests__/fixtures/chemdraw-cdxml/baseline.json):

| Result | Files |
|---|---|
| Opens with its structure | 69 / 75 |
| Save and reopen keeps the same structure (canonical SMILES and bond kinds) | 69 / 75 |

Generic query atoms (A, Q, X, M and their H variants) and R-group labels open
with their labels and are saved back as ChemDraw generic labels; so are the `G`
label, element lists (`[C,N,O]`, `[!C,N,O]`) and hydrogen bonds. The 6 files
that do not open are intentionally malformed test files; they report an error
rather than open partially. Radicals are read and saved back; the singlet or triplet state of a
carbene is not kept. Stereocentres of the 13 stereo test files open as the
drawn stereoisomer (checked against RDKit's CDXML reader). The test fails on
any change from the recorded results.

### The same files in BondSmith

[BondSmith](https://github.com/jameshyojaelee/BondSmith) is an open-source
desktop editor. Both tools opened, saved and reopened the same 75 files on
2027-01-01, and RDKit 2026.09.3 judged both by the same criteria
([method and scripts](../scripts/cdxml-comparison/README.md)).

| Result | chematic-draw 3.7.0 | chematic-draw, this version | BondSmith 1.3.3 (`2e4a648`) |
|---|---|---|---|
| Opens with its structure | 69 | 69 | 64 |
| Its own save and reopen keeps the structure | 69 | 69 | 64 |
| RDKit reads the saved file as the same molecules | 57 | 61 | 50 |

- These files are chematic-draw's own test set, and the work from 57 to 61 was
  done after seeing these results. BondSmith was not tuned to them.
- The 67 / 75 published for 3.7.0 came from a stricter SMILES check. Of the two
  files added since, one is a fix (a double-or-aromatic query bond). The other, a
  dative bond, already worked in the editor: the test had skipped a step of the
  editor's open path.
- BondSmith does not open 4 files with query bonds and 1 with a variable
  attachment point, besides the 6 malformed ones.
- Of the 8 files that open here and still differ, 7 are large template sheets
  with stereocentres that ChemDraw states only as `Geometry="Tetrahedral"`,
  without a wedge, and that are lost
  ([chematic#2677](https://github.com/kent-tokyo/chematic/issues/2677)). The other is a nested fragment that
  RDKit reads differently.
- This measures CDXML structures only. BondSmith has features that
  chematic-draw lacks, such as raw NMR data.

## Measured: versions 3.1.0 to 3.6.0

| What | Result |
|---|---|
| ChemDraw text formatting, lines, rectangles, orbitals unchanged by open and save | 16/16, 8/8, 8/8, 5/5 sample files |
| Actions to draw 10 fixed structures (counted by hand, not timed) | 26, against 58 in 3.0.0 |
| Compound table with 10,000 records, in Chromium | rows in 0.4 s, all properties in 3.3 s, longest scroll frame 23 ms |
| pKa against textbook values, 30 compounds | mean error 0.80, 22 within 1 unit |
| HELM rings and branches read, written and read again | 6/6 test cases give the same InChI |

## Measured: agreement with RDKit

4,000 drug-like molecules (ChEMBL, ClinTox, BBBP, NCI, Delaney) were opened,
saved and reopened through the editor's own paths, with RDKit 2026.09.3 as the
reference (v2.19.0).

| Differs from RDKit | Molecules |
|---|---|
| Stereo changed on opening SMILES | 3 |
| Stereo changed on opening a MOL file | 3 |
| Changed by a KET save and reopen | 4 |
| InChI | 7 |
| Formula | 2 |
| Molecular weight (by more than 0.5) | 1 |

A second set of 9,891 ChEMBL and NCI molecules was used for stereocentres
(v2.23.0): none changes on opening SMILES and saving as MOL (5 did in 2.22.0).

Offline structure-to-name covers 1,434 of the 4,000; the rest get no name.
Reading the 1,434 names back with OPSIN 2.10.0, none gives a different skeleton
and 1,169 give the same stereochemistry too. The other 265 state none or not all
of it, and the panel says so where the name has no descriptor.

Name-to-structure reads 612 of 635 systematic names in the SAMPL set (552
before 2.22.0), and 883 of 1,068 names in the Delaney solubility set (796
before). Those figures count any answer from the offline tables or the naming
rules.

## Evaluate a real workflow

Use representative source files and the same target format for every tool.
Compare the graph, charge/isotope/stereo data, coordinates and presentation
where relevant, reaction boundaries, and what happens to unsupported fields.
chematic-draw warns or rejects known losses; a successful save does not prove
that every source semantic survived.

## Choose chematic-draw when

- You need a local desktop editor without a chemistry service dependency.
- You exchange structures through SMILES, MOL, SDF, CML, or a supported CDXML
  subset.
- You value explicit validation, deterministic exports, and documented query
  and reaction boundaries.

Keep the source application in the final review loop when a document depends
on CDXML presentation semantics outside the [support matrix](INTEROP.md), or
when a publisher requires an unavailable format or signing workflow.

## Common questions

### Is chematic-draw a free ChemDraw alternative?

It is an open-source option for the supported workflows. It is not a drop-in
replacement for every ChemDraw workflow; test the target interchange format
before migrating a production corpus.

### Can I use it as an offline SMILES editor?

Yes. Editing, parsing, validation, canonical SMILES, and SMARTS matching use
the local WASM bridge. PubChem exact lookup and optional ChemSpider name lookup
are separate network features.

### Will CDXML look exactly the same after a round trip?

Not necessarily. The supported subset preserves documented structure and page
data; advanced presentation attributes remain outside the lossless boundary.

### What should I use for a multi-step reaction?

Use reaction-document JSON v2. RXN V2000 export is blocked when it would hide
multi-step boundaries or other unsupported information.

## Related documentation

- [Migration guide](MIGRATION.md)
- [Format Interoperability](INTEROP.md)
- [Known Limitations](KNOWN_LIMITATIONS.md)
- [Release Readiness](RELEASE_READINESS.md)
- [Quick Start](QUICK_START.md)
