# Formal verification

Checks of the editor's own logic. The chemistry engine is verified upstream in
[chematic](https://github.com/kent-tokyo/chematic/tree/main/formal). Nothing
here is part of a build or a shipped package.

## TLA+ (`tla/`)

Models of steps that can fail part way or run at the same time.
[TLC](https://github.com/tlaplus/tlaplus) checks every reachable state of a
small instance.

| Model | Code | Properties |
| --- | --- | --- |
| [`Recovery.tla`](tla/Recovery.tla) | `web/src/lib/documentHost.ts`, `web/src/components/useBrowserRecovery.ts` | Backed-up work stays in storage until the user saves or discards it, across tabs, reloads and crashes |
| [`WorkerPool.tla`](tla/WorkerPool.tla) | `web/src/renderer/lib/workerPool.ts` and its two clients | One request per worker, no queueing behind an abandoned request, a bounded pool, every request settles |

Run with `formal/tla/run.sh` (Java; the TLC jar is downloaded and checksum
verified). `.github/workflows/formal.yml` runs it when a model or the code it
describes changes.

Each model has a second configuration that must still fail, so that a model
which stops finding anything is noticed:

- `Recovery.shared-slot.cfg`: versions up to 2.31 kept one copy for all tabs,
  so a second tab without changes removed another tab's unsaved work.
- `WorkerPool.reuse-after-timeout.cfg`: a change that returns a timed-out
  worker to the pool.

## Lean 4 (`lean/`)

Proofs about a model of the editing operations (`packages/chematic-contract/src/edits.ts` and `history.ts`,
`web/src/renderer/lib/selectionTransforms.ts`):

| File | Proved |
| --- | --- |
| [`Edits.lean`](lean/Editor/Edits.lean) | Adding and removing atoms and bonds, rotating and flipping keep ids distinct, every bond between two existing atoms and no two bonds on one pair |
| [`History.lean`](lean/Editor/History.lean) | Undo restores the molecule from before an edit, redo reverses undo, the stack holds at most 64 entries, and only well-formed molecules are reachable through it |
| [`Stereo.lean`](lean/Editor/Stereo.lean) | With the atoms involved selected, rotating and flipping (with wedge and hash swapped) keep the handedness of a centre and E/Z |

`lean/run.sh` builds the proofs, fails on `sorry` or any axiom beyond Lean's
standard three, and compares the model with the cases in
`web/src/__tests__/fixtures/editorModel.json`. `editorModel.test.ts` runs those
cases through the TypeScript, so a change in behaviour fails the unit tests.

Limits: atoms carry only id, position and selection, coordinates are whole
numbers, and the hydrogen bookkeeping of edits is not modelled. `addBond_wf`
assumes what the canvas guarantees: two different atoms that exist.

## What a passing TLA+ run means

The models are written by hand from the code. TLC shows that the properties
hold in the model, for the few tabs, requests and workers in the `.cfg` file.
It does not check the code against the model, so a change to the described code
needs a matching change here.
