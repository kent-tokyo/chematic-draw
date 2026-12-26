# `@chematic/web`

`@chematic/web` is the Electron-free Web Component boundary for embedding a
validated `Molecule` contract in an HTML page. It depends only on the separate
`@chematic/contract` package and does not load Electron APIs or perform network
requests.

```html
<script type="module" src="./schematic-web.js"></script>
<chematic-molecule aria-label="Caffeine"></chematic-molecule>
<script type="module">
  const view = document.querySelector('chematic-molecule');
  view.molecule = { atoms: [], bonds: [] };
</script>
```

`<chematic-molecule>` is deliberately read-only. It validates IDs, references,
bond orders, and stereo values, then renders accessible SVG. Parsing and
chemistry analysis remain host responsibilities.

The `@chematic/web/worker` entrypoint exposes the same validation, rendering,
serialization, and immutable validated edits without DOM or Electron globals:

```ts
import { handleMoleculeWorkerRequest } from '@chematic/web/worker';
const response = handleMoleculeWorkerRequest({ type: 'validate', molecule });
const summary = handleMoleculeWorkerRequest({ type: 'summarize', molecule });
const edited = handleMoleculeWorkerRequest({
  type: 'edit', molecule,
  edit: { type: 'update-atom', atomId: 1, updates: { charge: 1 } },
});
const editedBatch = handleMoleculeWorkerRequest({
  type: 'edit-batch', molecule,
  edits: [
    { type: 'update-atom', atomId: 1, updates: { charge: 1 } },
    { type: 'update-atom', atomId: 1, updates: { display_label: 'N+' } },
  ],
});
```

`edit-batch` applies at most 256 validated edits atomically. `summarize`
returns formula, counts, charge, connected components, and approximate weight.

For bounded editing, use `@chematic/web/editor` or the opt-in
`<chematic-molecule-editor>`. Hosts can call `applyEdit`/`applyEdits`, or turn
on pointer drawing with `interaction="draw"`. Accepted edits emit
`molecule-change`; invalid or read-only edits emit `schematic-error`.

## Embed the whole editor

`@chematic/web/embed` drives the editor itself, loaded in an iframe with
`?embed` (no welcome screen, file buttons or recovery storage):

```ts
import { connectChematic } from '@chematic/web/embed';
const editor = await connectChematic(document.querySelector('iframe'));
await editor.setMolecule('c1ccccc1O');
editor.onChange(async () => console.log(await editor.getSmiles()));
const molfile = await editor.getMolfile('v3000');
const svg = await editor.getSvg('acs');
// Edit with the canvas tools' own operations, as one undo step.
const { atoms } = await editor.applyEdits([{ type: 'grow', atomId: 0, element: 'O' }]);
await editor.undo();
```

The edits are listed in [API: Edits](../../docs/API.md#edits). All of a list is
applied or none.

Add `&origin=https://your.site` to the iframe's address to answer that origin
only. The page that embeds the editor needs `frame-src` to allow it.

`@chematic/web/worker-entry` installs the browser Worker protocol,
`worker-client` handles IDs/timeouts/abort/disposal, and `@chematic/web/react`
is a runtime-free props adapter. These packages do not parse chemistry, load
Electron APIs, or make network requests.
