# chematic-draw

[日本語](README_ja.md) · [简体中文](README_zh.md)

[![CI](https://github.com/kent-tokyo/chematic-draw/actions/workflows/test.yml/badge.svg)](https://github.com/kent-tokyo/chematic-draw/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/kent-tokyo/chematic-draw?display_name=tag&sort=semver)](https://github.com/kent-tokyo/chematic-draw/releases/latest)
[![Docs](https://img.shields.io/badge/docs-documentation-2563eb)](docs/README.md)

The next major release will run in the browser. Desktop development and distribution will end with the 1.x series. Save your work as a session bundle or an appropriate structure or reaction file for migration.

An open-source browser application for viewing, converting, and editing
chemical structures. Enter SMILES or open a structure file, then export or
continue editing. Chemistry runs locally through the Rust/WASM bridge at
[`crates/chem-wasm`](crates/chem-wasm).

chematic-draw is production-oriented for its documented workflows. It is a
practical option for students, researchers, teachers, and developers who need
everyday structure drawing, exchange, or review while keeping format and
presentation limits explicit.

Open the [browser application](https://kent-tokyo.github.io/chematic-draw/playground/).
Desktop releases from the 1.x series remain available on [GitHub Releases](https://github.com/kent-tokyo/chematic-draw/releases).

## What you can do

- Draw and edit 2D structures with mouse, keyboard, templates, undo/redo,
  autosave, recovery, and ChemDraw-familiar or compact workspaces.
- Inspect properties, Lipinski rules, stereoisomers, SMARTS matches, ECFP4
  similarity, bounded MCS results, local 3D structures, and supported NMR data.
- Author reaction schemes, mechanism arrows, coefficients, and conditions;
  review structural-consistency diagnostics and run bounded multi-reactant
  SMIRKS transformations.
- Exchange SMILES, MOL V2000/V3000, SDF, CML, supported-subset CDXML, RXN,
  reaction JSON, SVG, PNG, PDF, and session bundles with explicit loss warnings.
- Use English, Japanese, or Simplified Chinese UI with dark mode. PubChem is
  an explicit network lookup; ChemSpider is an opt-in desktop-host integration.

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

![chematic-draw application](docs/images/chematic-draw-app.jpeg)

## Start developing

To build the browser application, install Node.js 24+, Rust, the
`wasm32-unknown-unknown` target, and `wasm-pack`, then run:

```bash
cd web
npm ci
npm run build:wasm
npm run build
```

The output is in `web/dist`. The existing desktop development commands follow.

```bash
git clone https://github.com/kent-tokyo/chematic-draw.git
cd chematic-draw/electron
npm install
npm run build:wasm
npm start
```

Node.js 24+, Rust, the `wasm32-unknown-unknown` target, and `wasm-pack` are
required. See [Quick Start](docs/QUICK_START.md) to install a release and
[Build](docs/BUILD.md) for development, testing, and packaging.

## Documentation and current development line

The [documentation index](docs/README.md) is the starting point for user,
format, API, and release-boundary documentation. The public data contract and
Electron-free embedding package are documented in
[`packages/chematic-contract`](packages/chematic-contract/README.md) and
[`packages/chematic-web`](packages/chematic-web/README.md).

Version `v1.0.16` uses `chematic` v1.2.11. This development branch uses
`chematic` v1.3.4. The app is MIT-licensed. See
[Contributing](CONTRIBUTING.md) and [Security](SECURITY.md) for project policy.
