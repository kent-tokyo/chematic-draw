# Documentation

Start with the document that matches your task. The source, manifests, tests,
and published release artifacts remain authoritative when documentation and
implementation differ.

## Choose a guide

| Need | Read |
|---|---|
| Open, draw, save, export | [Quick Start](QUICK_START.md), then [Tutorial](TUTORIAL.md) |
| Move from another editor | [Migration](MIGRATION.md), [Interop](INTEROP.md), and [Known Limitations](KNOWN_LIMITATIONS.md) |
| Build, test, package, release | [Build](BUILD.md), [CI/CD](CI_CD.md), and [Contributing](../CONTRIBUTING.md) |
| Assess a release boundary | [Release Readiness](RELEASE_READINESS.md) and [Security](../SECURITY.md) |
| Embed or extend | [API](API.md), [Architecture](ARCHITECTURE.md), [`@chematic/contract`](../packages/chematic-contract/README.md), and [`@chematic/web`](../packages/chematic-web/README.md) |
| Compare, diagnose, or report | [Comparison](COMPARISON.md), [Troubleshooting](TROUBLESHOOTING.md), and [Security](../SECURITY.md) |

[Japanese README](../README_ja.md) and [Chinese README](../README_zh.md) provide
short project introductions. [Discoverability](DISCOVERABILITY.md) is a
maintainer reference for public copy and metadata.

## Current release

The `v2.32.0` browser release uses `chematic` v1.3.14 plus later main (2cdc7366). The last desktop release,
`v1.0.16`, uses v1.2.11. See the [changelog](../CHANGELOG.md) for release history.

## Boundaries to read before relying on an output

- CDXML and RXN are loss-aware interchange paths, not complete source-format
  presentation models.
- Reaction diagnostics report structural consistency, not a proven mechanism,
  full stoichiometry, or product prediction.
- PubChem is an explicit networked exact InChIKey lookup. Core editing runs
  locally in the browser.
- NMR accepts generic JSON and Bruker 1D peak lists; raw FID, prediction, and
  automatic assignment are outside the documented workflow.

## Development

Run browser application commands from `web/`:

```bash
npm ci
npm run build:wasm
npm run build
npm run test:e2e
```

For prerequisites and focused commands, see [Build](BUILD.md). Rebuild WASM
after a Rust change.
