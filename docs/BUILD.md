# Build and test

The browser application is built from `web/`. It uses the Rust chemistry
bridge in `crates/chem-wasm` and shared contracts in `packages/`.

## Prerequisites

- Node.js 24 or newer
- Stable Rust with the `wasm32-unknown-unknown` target
- `wasm-pack` and Git
- clang with the WebAssembly target (builds the IUPAC InChI library; Apple's
  bundled clang lacks it, so use LLVM from Homebrew on macOS)

```bash
git clone https://github.com/kent-tokyo/chematic-draw.git
cd chematic-draw/web
npm ci
rustup target add wasm32-unknown-unknown
cargo install wasm-pack # once
npm run build:wasm
npm run build
```

The WASM module is generated in `web/src/wasm/pkg/`; the static application is
written to `web/dist/`. Rebuild WASM after changes to `crates/chem-wasm`.

To open the built application locally, run `npm run preview` in `web/` and
visit `http://127.0.0.1:4174/chematic-draw/`. Press Ctrl+C to stop the server.

## Browser verification

```bash
cd web
npm run check:ci-config
npx playwright install chromium firefox webkit
npm run lint
npm run typecheck
npm run build
npm run test:e2e
```

The browser suite checks the built application in Chromium, Firefox and
WebKit. It also exercises touch workflows using iPhone and Pixel emulation.

## Unit tests

Build the Node-target WASM and run the browser application's Jest suite:

```bash
cd web
npm run build:wasm:test
npm run typecheck
npm run test:coverage -- --runInBand
npm run test:perf -- --runInBand
```

The Node-target WASM is generated under `web/src/renderer/wasm/pkg-node/` for
these tests. The remaining desktop-specific tests are retained in `electron/`
for the legacy 1.x code. See [CI/CD](CI_CD.md) for release checks.

## Common failures

- Install a missing `wasm-pack` with `cargo install wasm-pack`.
- On Apple Silicon, if `wasm-pack` reports `Bad CPU type`, put the native Cargo
  binary first in `PATH` and rerun the build.
- If a WASM import is missing, rerun `npm run build:wasm` in `web/`, or
  `npm run build:wasm:test` in `web/` for the Node-oriented tests.

See [Troubleshooting](TROUBLESHOOTING.md) for runtime diagnostics.
