import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const json = (path) => JSON.parse(read(path));
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };

const app = json('web/package.json');
const lock = json('web/package-lock.json');
const contract = json('packages/chematic-contract/package.json');
const embedded = json('packages/chematic-web/package.json');
check(app.version === lock.version && app.version === lock.packages?.['']?.version,
  'Browser package and lockfile versions must match.');
check(embedded.version === contract.version && embedded.dependencies?.['@chematic/contract'] === contract.version,
  'Embedding and contract package versions must match.');
const tag = process.env.GITHUB_REF?.match(/^refs\/tags\/v(.+)$/)?.[1];
if (tag && !tag.startsWith('1.')) check(tag === app.version, `Tag v${tag} must match browser version ${app.version}.`);

const paths = [
  '.github/workflows/test.yml',
  '.github/workflows/build.yml',
  '.github/workflows/nightly.yml',
  '.github/workflows/playground-pages.yml',
  '.github/workflows/web-release.yml',
  '.github/workflows/formal.yml',
];
for (const path of paths) {
  const workflow = read(path);
  check(workflow.includes("FORCE_JAVASCRIPT_ACTIONS_TO_NODE24: 'true'"), `${path} must use Node 24 actions.`);
  check(!/cargo install wasm-pack(?! --version 0\.13\.1 --locked)/.test(workflow), `${path} must pin wasm-pack.`);
  check(!/(?:actions\/(?:checkout|setup-node)|codecov\/codecov-action)@v[1-6]\b/.test(workflow), `${path} uses an old action runtime.`);
  check(!/actions\/upload-artifact@v[1-6]\b/.test(workflow), `${path} must use upload-artifact v7 or later.`);
  check(!/actions\/download-artifact@v[1-7]\b/.test(workflow), `${path} must use download-artifact v8 or later.`);
  check(!/softprops\/action-gh-release@v[1-2]\b/.test(workflow), `${path} must use the maintained release action.`);
}
// A tag can be moved to other code; a commit cannot.
const actionPaths = readdirSync(new URL('.github/actions/', root)).map((name) => `.github/actions/${name}/action.yml`);
for (const path of [...paths, ...actionPaths]) {
  const workflow = read(path);
  for (const [, action] of workflow.matchAll(/^\s*(?:- )?uses:\s*(\S+)/gm)) {
    check(/^\.\/|@[0-9a-f]{40}$|^docker:\/\/.+@sha256:[0-9a-f]{64}$/.test(action), `${path} must pin ${action} to a commit.`);
  }
  if (path.includes('/workflows/')) check(/^permissions:/m.test(workflow), `${path} must limit its token permissions.`);
}
const pages = read('.github/workflows/playground-pages.yml');
check(pages.includes('actions/configure-pages@45bfe0192ca1faeb007ade9deae92b16b8254a0d'), 'Pages must use the Node 24-compatible configure-pages revision.');
check(pages.includes("- 'index.html'") && pages.includes('path: web/dist'), 'Pages must deploy the browser root entry.');
const nightly = read('.github/workflows/nightly.yml');
check(/working-directory:\s*web\s*\n\s*run:\s*npm audit --omit=dev --audit-level=moderate/.test(nightly), 'Nightly must audit browser runtime dependencies.');
check(/working-directory:\s*web\s*\n\s*continue-on-error:\s*true\s*\n\s*run:\s*npm audit --audit-level=moderate/.test(nightly), 'Nightly must report development dependency advisories.');
check(/working-directory:\s*web\s*\n\s*run:\s*\|\s*\n\s*npm run lint\s*\n\s*npm run typecheck\s*\n\s*npm run build/.test(nightly), 'Nightly must lint, type-check, and build the browser application.');
const browserRelease = read('.github/workflows/web-release.yml');
for (const command of ['npm run build:wasm', 'npm run build:wasm:test', 'npm run lint', 'npm run typecheck', 'npm audit --omit=dev --audit-level=moderate', 'npm run test:coverage', 'npm run test:perf', 'npm run test:e2e']) {
  check(browserRelease.includes(command), `Browser release must run ${command}.`);
}
check(browserRelease.includes("!startsWith(github.ref, 'refs/tags/v1.')"), 'Browser releases must not replace the legacy 1.x path.');
// A cache is only shared between workflows when key and paths match exactly.
const wasmCaches = (path) => [...read(path).matchAll(/path: (\|(?:\n {12}\S+)+|\S+)\n\s+key: (wasm-(?:web|node)-.+)/g)].map(([, paths, key]) => `${key} ${paths}`);
const testCaches = new Set(wasmCaches('.github/workflows/test.yml'));
for (const path of ['.github/workflows/web-release.yml', '.github/workflows/playground-pages.yml']) {
  const caches = wasmCaches(path);
  check(caches.length > 0 && caches.every((cache) => testCaches.has(cache)), `${path} must restore the WASM caches that test.yml saves.`);
}
const desktopRelease = read('.github/workflows/build.yml');
check(/tags:\s*\n\s*- 'v1\.\*'/.test(desktopRelease)
  && /release-gate:\s*\n\s+name:\s*Release Candidate Gate\s*\n\s+if:\s*startsWith\(github\.ref, 'refs\/tags\/v1\.'\)/.test(desktopRelease),
  'The desktop release gate must run only for 1.x tags.');
check(/build:\s*\n\s+name:\s*Build\s*\n\s+needs:\s*release-gate\s*\n\s+if:\s*startsWith\(github\.ref, 'refs\/tags\/v1\.'\)/.test(desktopRelease), 'Desktop builds must run only for 1.x tags.');

if (failures.length) {
  for (const failure of failures) console.error(`[ci-config] ${failure}`);
  process.exit(1);
}
console.log('[ci-config] browser version, workflows, audit and release invariants passed');
