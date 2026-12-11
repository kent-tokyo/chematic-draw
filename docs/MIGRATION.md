# Migration guide for chematic-draw

This guide covers the move from the chematic-draw 1.x desktop application to
the browser and transfers from other chemical editors.

## From chematic-draw 1.x desktop

1. Open the molecule in the desktop application. Select **File → Export →
   Export session bundle (JSON)** and save the file. A session bundle retains
   the molecule and its drawing annotations.
2. If you have a reaction scheme, open the Reactions panel and export it as
   reaction JSON as well. The 1.x molecule session does not contain the scheme.
3. Open the browser application, choose **Open editor**, and use **Open** to
   select the molecule session. In the Reactions panel, use **Import JSON or
   RXN** to import the reaction file.
4. Check the structure and reaction steps, then use **Save** to download a
   browser session containing both. Keep the original files as a backup.

After an unclean desktop shutdown, select **Restore** when 1.x offers recovery,
then export a session before closing it. If a copy of its `autosave.json` is
already available, the browser editor can open that file directly and save it
as a browser session. Desktop autosave contains the molecule, so export any
reaction scheme separately. The browser validates the recovery data and does
not use its original file path.

## The short version

1. Choose **SMILES**, **MOL V2000/V3000**, or **SDF** when the chemical graph
   is the important payload.
2. Use **CDXML** only after checking its supported subset in
   [Format Interoperability](INTEROP.md).
3. Review a small round trip and every loss warning before a bulk migration.
4. Keep the source file when presentation or query semantics matter.

## Choose an interchange format

| Workflow | Recommended first choice | Boundary |
|---|---|---|
| A single molecule or searchable structure | SMILES | Coordinates and drawing presentation are not part of SMILES. |
| A molecule with coordinates | MOL V3000 or SDF | Review wildcard, isotope, and advanced-query loss warnings. |
| A ChemDraw-style document | CDXML | Advanced presentation attributes are outside the supported subset. |
| A reaction scheme with agents or coefficients | Reaction-document JSON v2 | RXN V2000 export is limited to one step. |
| A 3D viewer input | XYZ or PDB | Import only; connectivity is not inferred. |

## From ChemDraw

For molecules, export MOL V3000 or SDF. Try CDXML for pages, text, arrows, or
labels, then inspect its warning before saving. Keep reaction JSON v2 when
agents, coefficients, or multiple authored steps matter; RXN V2000 is only a
one-step boundary.

Choose **Settings → Workspace → ChemDraw familiar** for the migration layout.
**Reset Workspace** restores it, including the tool palette, optional Templates
drawer, Properties panel, and default widths. Compact keeps the same command
ownership with smaller controls.

| Familiar location | chematic-draw location | Available behavior |
|---|---|---|
| Main Tools | Left palette | Selection, bonds/rings, atoms, templates, annotations, erase |
| General toolbar | Top toolbar | File, history, clean up, transforms, zoom, theme, workspace |
| Templates | Left drawer | Click inserts at center; drag places it; both are undoable |
| Object / Structure / Search / Window | Native menu and right panels | Transforms, structure/search commands, Properties, Query, and Stereo |

Inactive Curves, Colors, Group, and Add-ins lookalikes are not displayed.
Text, brackets, reaction arrows, and presentation remain bounded by the
document contracts in [Format Interoperability](INTEROP.md). See [Quick
Start](QUICK_START.md) for the shared keyboard shortcuts.

## From another editor

Use SMILES for structure-only transfer and MOL V3000/SDF when coordinates or
file metadata matter. Treat CDXML as a bounded document transfer, not a
guarantee that every visual style survives. From browser editors, export a
standard interchange format rather than product-specific editor JSON. Keep
query documents and SMARTS separately when they contain Markush, R-group,
polymer, or opaque semantics.

## What changes in the workflow

Core editing, parsing, validation, SMARTS matching, layout, and most exports
run locally. PubChem exact lookup and the optional Electron-host ChemSpider
name lookup are network-dependent. Plan format-first where source-specific
semantics matter; use [Known Limitations](KNOWN_LIMITATIONS.md) as the
acceptance checklist.

## Migration checklist

- [ ] Keep the source file unchanged as an archival copy.
- [ ] Select a target format from the table above.
- [ ] Verify atom count, bond order, charge, isotope, stereo hints, and
      coordinates where applicable.
- [ ] Review every loss warning.
- [ ] Run a small round-trip sample before converting a larger corpus.
- [ ] Keep reaction-document JSON v2 for multi-step or provenance-sensitive
      reaction work.

See [Quick Start](QUICK_START.md) for installation and
[Format Interoperability](INTEROP.md) for the complete support matrix.
