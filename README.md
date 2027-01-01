# chematic-draw

[日本語](README_ja.md) · [简体中文](README_zh.md)

[![CI](https://github.com/kent-tokyo/chematic-draw/actions/workflows/test.yml/badge.svg)](https://github.com/kent-tokyo/chematic-draw/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/kent-tokyo/chematic-draw?display_name=tag&sort=semver)](https://github.com/kent-tokyo/chematic-draw/releases/latest)
[![Docs](https://img.shields.io/badge/docs-documentation-2563eb)](docs/README.md)

**A free chemical structure editor. Nothing to install: open, edit and save ChemDraw CDXML files in your browser.**

<p align="center">
  <a href="https://kent-tokyo.github.io/chematic-draw/?editor=1"><img src="https://img.shields.io/badge/%E2%96%B6%20Try%20it%20in%20your%20browser-1e6fb8?style=for-the-badge" alt="Try it in your browser" height="44"></a>
</p>

<p align="center">
  <a href="https://kent-tokyo.github.io/chematic-draw/?editor=1"><img src="docs/images/demo.gif" alt="Opening a ChemDraw CDXML file, changing an atom and saving it in chematic-draw" width="960"></a>
</p>

CDXML support is a subset: of 75 files saved by ChemDraw in our test set, 69 open and all 69 keep the same structure after save and reopen ([how we measure](docs/COMPARISON.md#measured-opening-chemdraw-files)). Check your own files first; see [known limitations](docs/KNOWN_LIMITATIONS.md). Your files are processed on your device and are not uploaded.

An open-source browser application for viewing, converting, and editing
chemical structures. Enter SMILES or open a structure file, then export or
continue editing. Chemistry runs locally through the Rust/WASM bridge at
[`crates/chem-wasm`](crates/chem-wasm).

chematic-draw is production-oriented for its documented workflows. It is a
practical option for students, researchers, teachers, and developers who need
everyday structure drawing, exchange, or review while keeping format and
presentation limits explicit.

## What you can do

- Draw and edit 2D structures with mouse, keyboard, templates, undo/redo,
  autosave, recovery, and ChemDraw-familiar or compact workspaces.
- Inspect properties, Lipinski rules, stereoisomers, SMARTS matches, ECFP4
  similarity, bounded MCS results, local 3D structures, 1H/13C NMR shift
  estimates and measured NMR data.
- Fill a reagent table (equivalents, mmol, mass, volume, theoretical and percent
  yield) from the reaction drawn on the canvas;
- Author reaction schemes, mechanism arrows, coefficients, and conditions;
  review structural-consistency diagnostics and run bounded multi-reactant
  SMIRKS transformations.
- Exchange SMILES, CXSMILES, InChI, MOL V2000/V3000, SDF, CML, MRV, MOL2, CDX, supported-subset CDXML, RXN, RDF, reaction SMILES,
  reaction JSON, SVG, PNG, PDF, and session bundles with explicit loss warnings.
- Use English, Japanese, or Simplified Chinese UI with dark mode. PubChem is
  an explicit network lookup.

## Moving a ChemDraw workflow

| Workflow | chematic-draw | Recommendation |
|---|---|---|
| Everyday 2D drawing and reaction schemes | Supported | Edit locally with templates, steps, and diagnostics. |
| SMILES, MOL, SDF, or CML exchange | Supported | Recommended for ordinary structure exchange. |
| Basic CDXML structure and page data | Supported subset | Test representative files before a migration. |
| Advanced templates, automatic layout, or exact publication composition | Partial | Use deterministic layout and SVG/PNG/PDF, but retain the source tool for final presentation review. |

This is a workflow guide, not a feature score. Read the [migration guide](docs/MIGRATION.md),
[format matrix](docs/INTEROP.md), and [known limitations](docs/KNOWN_LIMITATIONS.md)
before moving a production corpus.

## Coming from the 1.x desktop app

Version 2 runs in the browser. Desktop development and distribution ended with the 1.x series. To move 1.x work, save it as a session bundle or an appropriate structure or reaction file; see the [migration guide](docs/MIGRATION.md#from-chematic-draw-1x-desktop). Desktop releases from the 1.x series remain available on [GitHub Releases](https://github.com/kent-tokyo/chematic-draw/releases).

## Start developing

To build the browser application, install Node.js 24+, Rust, the
`wasm32-unknown-unknown` target, `wasm-pack`, and clang, then run:

```bash
cd web
npm ci
npm run build:wasm
npm run build
```

The output is in `web/dist`. See [Quick Start](docs/QUICK_START.md) and
[Build](docs/BUILD.md) for usage and testing.

## Documentation and current release

The [documentation index](docs/README.md) is the starting point for user,
format, API, and release-boundary documentation. The public data contract and
Electron-free embedding package are documented in
[`packages/chematic-contract`](packages/chematic-contract/README.md) and
[`packages/chematic-web`](packages/chematic-web/README.md).

Version `v3.7.0` uses `chematic` v1.3.14 plus later main (2cdc7366). The app is MIT-licensed. See
[Contributing](CONTRIBUTING.md) and [Security](SECURITY.md) for project policy.
