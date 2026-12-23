# CI and release automation

GitHub Actions is the publication authority; a successful local command is not
evidence that a GitHub release, Pages deployment, or signed artifact exists.

## Workflows

| Workflow | Trigger | What it proves |
|---|---|---|
| `test.yml` | push and pull request | two jobs: configuration, lint, typecheck, unit/coverage and performance checks; browser E2E |
| `build.yml` | `v1.*` tag or dispatch | legacy 1.x desktop release path |
| `web-release.yml` | `v*` tag after 1.x | version check, browser build, typecheck, runtime audit, unit and performance tests, browser tests, and release record |
| `playground-pages.yml` | Playground-relevant push or dispatch | built static Playground deployment |
| `nightly.yml` | scheduled or dispatch | build, runtime/development audits, dependency report, SBOM, and license artifacts |

All workflows force JavaScript actions onto Node 24. `npm run check:ci-config`
checks workflow/version invariants locally before the wider candidate gate.

## Local sequence

```bash
cd web
npm ci
npm run check:ci-config
npm run build:wasm
npm run lint
npm run typecheck
npm run build
npm run test:e2e
```

## Release sequence

1. Update versioned manifests and `CHANGELOG.md`.
2. Run the local candidate gate and review `git diff --check`.
3. Commit the release snapshot and create its matching `vX.Y.Z` tag.
4. Push commit and tag, then inspect the exact GitHub Actions run.
5. Confirm the release record and the deployed browser application commit.

The `v1.*` workflow retains its legacy desktop packaging path. Later release
tags use the browser workflow and do not produce desktop installers.

## Failure handling

Read the first failed job and its artifact before retrying. A dependency/network
failure is not a source regression. Do not bypass a failing release gate by
publishing a locally built artifact. See [Release Readiness](RELEASE_READINESS.md)
for the evidence that remains external.
