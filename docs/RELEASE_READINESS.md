# Browser release readiness

This matrix records what has been checked for the browser-first development
line. Local checks do not establish that GitHub Actions, a release, or a Pages
deployment has succeeded.

| Area | Evidence | Remaining work |
|---|---|---|
| Browser viewer and editor | Playwright covers structure import, display, editing, export, and save/reopen on Chromium, Firefox, WebKit, and mobile emulation. | Check the deployed build and representative physical mobile devices. |
| Existing documents | Tests cover legacy session bundles, a desktop autosave snapshot, and recovery after reload. | Validate additional real user documents when available. |
| Chemical formats | Unit and real-WASM tests cover supported conversions, format-loss warnings, coordinates, and stereochemistry on fixed fixtures. | These fixtures do not prove preservation for every molecule or file. |
| Security and privacy | The browser runtime dependency audit is a release gate. Tests check that selected local operations make no external requests. | Review the full development dependency audit and verify any explicit external lookup separately. |
| Browser release | The workflow checks the version, builds WASM, runs unit, performance, and browser tests, and creates a release record. Pages has its own build and deployment workflow. | Verify the actual GitHub Actions runs and deployed commit. No desktop installer is produced by the browser release workflow. |

The legacy 1.x desktop workflow remains in the repository for its historical
release path. Signing and packaged-app checks belong to that path, not the
browser release.
