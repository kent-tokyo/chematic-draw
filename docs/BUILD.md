# Build and test

All application npm commands run from `electron/`; the repository root has no
`package.json`. The active chemistry binary is Rust compiled to WASM, not a
native desktop executable.

## Prerequisites

- Node.js 24 or newer
- current stable Rust, with `wasm32-unknown-unknown`
- `wasm-pack`
- Git; platform build tools required by Electron Forge

```bash
git clone https://github.com/kent-tokyo/chematic-draw.git
cd chematic-draw/electron
npm install
rustup target add wasm32-unknown-unknown
cargo install wasm-pack # once
```

## Daily development

```bash
npm run build:wasm # rebuild after crates/chem-wasm changes
npm start          # Vite + Electron with reload
```

`npm run build:wasm` writes the browser module to
`web/src/wasm/pkg/`; use it instead of a raw `wasm-pack build`.

## Verification

```bash
npm run verify:candidate         # normal pre-commit/candidate gate
npm run typecheck
npm run lint
npm test
npm run test:e2e                 # renderer-only Chromium suite
npm run package
npm run test:e2e:electron        # packaged app; run package first
```

Use `npm run verify:ci` for workflow-facing changes. The browser tests run from
`web` with `npm ci`, `npx playwright install chromium firefox webkit`,
`npm run build`, and `npm run test:e2e`. The Electron directory's
`npm run test:e2e:playground` delegates to the same Web build and tests after
the Web dependencies are installed. Use focused Jest
paths while iterating. Rebuild WASM after Rust changes and package again before
Electron smoke tests so the suite does not use a stale bundle.

## Outputs and boundaries

| Output | Command | Purpose |
|---|---|---|
| WASM web module | `npm run build:wasm` | renderer and Playground chemistry |
| WASM Node module | `npm run build:wasm:test` | direct Node/WASM tests |
| Playground | `npm run build:playground` | static site under `electron/site` |
| packaged desktop app | `npm run package` | Electron Forge package, unsigned locally |

The package command is not a signed release. Signing, notarization, hosted CI,
and publication require external credentials and evidence; see
[Release Readiness](RELEASE_READINESS.md).

## Common failures

- **`wasm-pack` missing:** install it with `cargo install wasm-pack`.
- **Apple Silicon reports `Bad CPU type`:** put Cargo's native binary first,
  for example `PATH="$HOME/.cargo/bin:$PATH" npm run build:wasm`.
- **WASM import missing:** rerun `npm run build:wasm` (or `build:wasm:test` for
  Node-oriented tests).
- **Electron smoke opens DevTools or fails its title check:** rerun
  `npm run package` before the smoke command.
- **Package cannot download Electron:** restore network access, then rerun the
  same package command; do not replace the downloaded binary manually.

For runtime and platform diagnostics, see [Troubleshooting](TROUBLESHOOTING.md).
