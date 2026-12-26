# Quick start

Open the [browser application](https://kent-tokyo.github.io/chematic-draw/).
Enter SMILES or choose a MOL, SDF, or CML file to display a structure. Use **Edit
structure** to continue in the editor. **Open editor** opens the workspace
directly.

For existing 1.x desktop work, see the [migration guide](MIGRATION.md#from-chematic-draw-1x-desktop).

## Build from source

Install Node.js 24+, a current Rust toolchain, the `wasm32-unknown-unknown`
target, and `wasm-pack`. Then run:

```bash
git clone https://github.com/kent-tokyo/chematic-draw.git
cd chematic-draw/web
npm ci
rustup target add wasm32-unknown-unknown
cargo install wasm-pack # once
npm run build:wasm
npm run build
```

The browser build is written to `web/dist`. Run `npm run preview` in `web/`
and open `http://127.0.0.1:4174/chematic-draw/` to use it locally. See
[Build](BUILD.md) for testing.

## First five minutes

1. Open the editor and use **Open** to import a structure file or session.
   The **SMILES** control accepts a pasted structure.
2. Use **Main Tools** to select, draw atoms and bonds, insert a ring, or open
   Templates. `Esc` returns to selection; `C`, `N`, `O`, `S`, and `P` select
   atom tools; `1` through `4` select bond tools.
3. Open the right sidebar for properties, query/stereo tools, reactions,
   analysis, 3D, NMR, and database functions.
4. Use **Save** to download an editable session, then use **Export** for SVG, PNG, PDF,
   MOL V2000, MOL V3000, SDF, CML, or SMILES. Use the Reactions panel for reaction JSON
   or RXN, and the 3D panel for XYZ.

The browser keeps a recovery copy of unsaved edits when local storage is
available. Use **Save** for a session file you can keep and reopen; browser
storage may be cleared or unavailable. Each tab keeps its own copy; after a
tab closes with unsaved changes, the next tab you open or reload offers it.

## Common tasks

| Goal | Start here | Important boundary |
|---|---|---|
| Draw a molecule | Main Tools and Templates | Use the Inspector to adjust atom or bond details. |
| Check a structure | Props, Lipinski, Stereo, or MCS | Results are local calculations, not experimental evidence. |
| Prepare a reaction | Reactions and Mech | Diagnostics check authored structure facts, not a mechanism or product prediction. |
| Move a file from another editor | Open | Prefer SMILES, MOL, SDF, or CML for ordinary structures; review CDXML/RXN loss warnings. |
| Look up a compound | Database | PubChem needs network access. |

## Essential shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl/Cmd+S` | Download a browser session |
| `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z` | Undo, redo |
| `C`, `N`, `O`, `S`, `P` | Atom tools |
| `1`, `2`, `3`, `4` | Single, double, triple, aromatic bond |
| `Delete` / `Backspace` | Delete selection |
| `Ctrl/Cmd+A` | Select all |
| `+`, `-`, `0` | Zoom in, out, reset |

Continue with the [User Tutorial](TUTORIAL.md) for the supported workflow,
[Migration](MIGRATION.md) for moving from another editor, and
[Interop](INTEROP.md) before round-tripping production documents.
