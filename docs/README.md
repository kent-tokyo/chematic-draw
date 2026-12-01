# Documentation

Start with the document that matches your task. The source, manifests, tests,
and published release artifacts remain authoritative when documentation and
implementation differ.

## Choose a guide

| Need | Read |
|---|---|
| Install, draw, save, export | [Quick Start](QUICK_START.md), then [Tutorial](TUTORIAL.md) |
| Move from another editor | [Migration](MIGRATION.md), [Interop](INTEROP.md), and [Known Limitations](KNOWN_LIMITATIONS.md) |
| Build, test, package, release | [Build](BUILD.md), [CI/CD](CI_CD.md), and [Contributing](../CONTRIBUTING.md) |
| Assess a release boundary | [Release Readiness](RELEASE_READINESS.md) and [Security](../SECURITY.md) |
| Embed or extend | [API](API.md), [Architecture](ARCHITECTURE.md), [`@chematic/contract`](../packages/chematic-contract/README.md), and [`@chematic/web`](../packages/chematic-web/README.md) |
| Compare, diagnose, or report | [Comparison](COMPARISON.md), [Troubleshooting](TROUBLESHOOTING.md), and [Security](../SECURITY.md) |

[Japanese README](../README_ja.md) and [Chinese README](../README_zh.md) provide
short project introductions. [Discoverability](DISCOVERABILITY.md) is a
maintainer reference for public copy and metadata.

## Current release and development line

The current tagged release is `v1.0.14` (2026-10-03), which pins `chematic`
v1.0.31. Current `main` pins v1.2.11. The app version must agree in
`electron/package.json` and `crates/chem-wasm/Cargo.toml`; CI checks this.
[Unreleased](../CHANGELOG.md) changes are not release claims.

## Boundaries to read before relying on an output

- CDXML and RXN are loss-aware interchange paths, not complete source-format
  presentation models.
- Reaction diagnostics report structural consistency, not a proven mechanism,
  full stoichiometry, or product prediction.
- PubChem is a networked exact InChIKey lookup. ChemSpider is desktop-only and
  opt-in. The rest of the core editing workflow is local-first.
- NMR accepts generic JSON and Bruker 1D peak lists; raw FID, prediction, and
  automatic assignment are outside the documented workflow.

## Development

Run application commands from `electron/`:

```bash
npm run verify:candidate # normal local candidate gate
npm run package          # required before Electron smoke
npm run test:e2e:electron
```

For focused commands and outputs, see [Build](BUILD.md). Rebuild WASM after a
Rust change; browser E2E does not cover main-process or preload behavior.
