# Changelog

Notable user-visible changes. Dates use ISO 8601. The complete historical
record remains available through the Git log and release tags.

## 3.8.0 — 2027-01-01

### Added

- Query bonds from ChemDraw files (any, single or double, single or aromatic, double or aromatic) are kept, shown with a caption, and written to CDXML, MOL and SDF. They used to become plain bonds.

### Fixed

- CDXML export states the bond length, so other programs scale the drawing correctly.
- Bold bonds without a wedge direction are read from CDXML as bold bonds.
- Changing a colour or line style in an opened CDXML file is no longer lost on save.
- A click or tap on the empty canvas no longer selects an unrelated atom.

Measured on the 75 ChemDraw test files: save and reopen keeps 69 (was 67; one of the two was a gap in the test, not in the editor), and RDKit reads 61 saved files as the same molecules (was 57).

## 3.7.0 — 2026-12-27

### Added

- Export CDX (ChemDraw), MRV (Marvin), MOL2, CXSMILES and InChI files. CDX holds structures and text; arrows, shapes and colours are confirmed as lost first.
- Open MRV, MOL2, ChemDoodle JSON and PubChem JSON files, and draw XYZ, PDB and CIF files from **Open**.
- Reactions: read and write RXN V3000 (with agents), reaction SMILES and RDF (one record per step, and a choice of record when opening).
- The command line and MCP tools convert to MRV, MOL2, CXSMILES and InChI.

Measured over 4,990 NCI molecules and 128 cage compounds: CDX, MRV and CXSMILES each read back as the same InChI for all 5,118, and RDKit reads the MRV and CXSMILES files as the same molecules. MOL2 keeps the skeleton and stereocentres of 5,103; it has no formal charges or open double bonds.

## 3.6.0 — 2026-12-26

### Added

- pKa estimates for each ionizable group, in the Properties panel. They are a table value per functional group: over 30 compounds with textbook values the mean error is 0.80 units, and 22 are within 1 unit. Substituent effects are mostly not seen.
- Measured spectra from JCAMP-DX files (IR, UV/Vis, mass and processed 1D NMR), shown in the NMR panel. Raw NMR (NTUPLES) data is not read.
- "Find conformers" in the 3D view: distinct low-energy shapes with their MMFF94 energies, for molecules of up to 80 atoms.
- HELM with rings and branches: peptides with head-to-tail and side-chain amide bonds and disulfides are read and written. Nucleic acids are still a single chain.

## 3.5.0 — 2026-12-26

### Added

- "Compounds" opens a table of an SDF, CSV, TSV or SMILES file: structure pictures, the file's data items, formula, molecular weight, LogP, TPSA and hydrogen bond donors and acceptors.
- Sort by any column, filter by substructure (SMARTS or SMILES), put a compound on the page, and export the shown rows as SDF, CSV or SMILES. SDF records are written back exactly as they were read.

Measured with 10,000 records in Chromium: rows and pictures appear in 0.4 s, all properties are computed in 3.3 s while the table stays usable, and the longest frame while scrolling is 23 ms.

## 3.4.0 — 2026-12-26

### Added

- Point at an atom and press one key to put a group on it: M methyl, E ethyl, T tert-butyl, R phenyl, A acetyl, Y methoxy, K Boc, X CF3, U nitro, Q cyano, D carboxyl, Z benzyl.
- Chair and boat cyclohexane templates.
- Save the selection as your own template; it is kept in this browser.
- A dragged atom lines up with the others, with guide lines.
- "Number compounds" puts bold numbers under each structure in reading order, and renumbers when run again.

Counted by hand over 10 structures (substituted benzenes, chair, boat and plain rings), drawing takes 26 actions against 58 in 3.0.0. This is a count of clicks and keys, not a timed test with users.

## 3.3.0 — 2026-12-26

### Added

- Lines, rectangles, ellipses, arcs and orbitals: draw them by dragging, and set their line style, fill, shadow and colour in the Properties panel. They appear in SVG, PNG and PDF figures and are read from and written to CDXML.
- Page text takes bold, italic, underline, subscript, superscript, size and colour, for the whole text or the selected characters.
- ChemDraw files keep their lines, rectangles, orbitals and text formatting when opened and saved again: unchanged in the 8, 8, 5 and 16 sample files that hold them.

### Fixed

- A line in a ChemDraw file no longer opens as a reaction arrow.
- Clicking page text while the canvas is not focused selects it, not the first atom.

## 3.2.0 — 2026-12-26

### Added

- Mistakes are marked on the canvas while drawing: an impossible valence, atoms drawn on top of each other, and a wedge that says nothing. On 4,990 NCI molecules opened from SMILES, 30 (0.6%) are marked, all for overlapping atoms in the generated layout. Turn it off in Settings.
- Atoms and bonds take a highlight colour, and single bonds a line style: bold, dashed, wavy or dative. Both show in figures and are read from and written to CDXML.

### Fixed

- A dashed bond in a ChemDraw file opens as a dashed line, not as a hashed wedge.
- PDF figures keep hydrogen bonds dashed.

## 3.1.0 — 2026-12-26

### Added

- Saved PNG, SVG and PDF figures carry the drawing. Open one, or a Word, PowerPoint or Excel file that holds one, to edit it again. In a test on 69 ChemDraw files, atoms, bonds and coordinates came back unchanged from all three formats. Turn it off in Settings if a figure should hold the picture only.
- InChI, CXSMILES (atom labels and coordinates) and RDF files open. An InChI of 4,985 of 4,990 NCI molecules is written back unchanged, and 128 of 128 configurations of a caged diacetate.
- The reaction panel imports the first reaction of an RDF file.

## 3.0.0 — 2026-12-26

### Added

- The canvas, command line, MCP server, embedding API and web component now edit a structure with the same functions. 19 kinds of edit can be sent as JSON (atoms, bonds, rings, groups, repeating units, S-groups, text, arrows and more), all or none; see [Edits](docs/API.md#edits).
- Command line: `edit` applies a list of edits, and `convert --to json` writes the document with the ids they use.
- MCP server: `edit_structure`, the tenth tool.
- Embedding API: `applyEdits`, `undo` and `redo`.

### Fixed

- An edit that fails or changes nothing no longer leaves an empty undo step or clears redo.
- The web component updates hydrogen counts after an edit, keeps text, arrows and repeating units, and accepts resonance, failed and fishhook arrows.
- A deleted atom also leaves the S-groups kept from a KET file, so a new atom with the same id does not join them.

## 2.36.0 — 2026-12-26

### Added

- Superatom (SUP) and data (DAT) S-groups are read, drawn, added from Selection properties and written in MOL V2000/V3000, SDF and KET.
- KET files that use monomers (amino acids, nucleotides and their templates) open as atoms, with each monomer named by a superatom. Large layouts may need **Clean layout**.
- A linear peptide or nucleic acid of natural monomers (and D-amino acids) can be copied as HELM, and `convert --to helm` writes it.

## 2.35.1 — 2026-12-26

### Fixed

- Structures without bonds (such as separate ions) drawn more than about 267 px apart keep their spacing when saved as MOL, SDF or CML and opened again.

## 2.35.0 — 2026-12-26

### Added

- Command line: `validate`, `name`, `resolve`, `compare`, `search` (SMARTS) and `roundtrip`.
- MCP server: seven more tools (2 to 9): `convert_sdf`, `validate_structure`, `name_structure`, `resolve_name`, `compare_structures`, `search_substructure` and `check_roundtrip`. Names are looked up offline.

## 2.34.0 — 2026-12-26

### Added

- **Draw in 2D** in the 3D view turns an opened PDB, mmCIF, CIF or XYZ file into an editable drawing. Bonds and their orders come from the distances, R/S and E/Z from the positions. A click selects the same atom in both views. With more than 300 atoms (a protein), pick an atom of the small molecule first.
- In a test on 97 neutral, single-fragment NCI molecules with hydrogens (generated 3D shapes), all came back with the same InChI apart from stereo layers. Files state no charges, so check charged groups; without hydrogens the bond orders are guesses.

## 2.33.0 — 2026-12-26

### Added

- **Map atoms** in a reaction step numbers the atoms that correspond across the arrow, and the bond changes are listed from the numbers. It favours few bond changes, which is not always the mechanism (check Diels-Alder and other cycloadditions).
- The reagent table takes purity and solution concentration.
- A FASTA record or a linear HELM chain (natural monomers, up to 100 residues) pasted or opened is drawn as its structure.

## 2.32.0 — 2026-12-26

### Fixed

- MOL, SDF and CML files with the usual bond length (about 1.5) opened with every atom on one spot. They are now drawn at the canvas bond length.
- MOL, SDF and CML files are written with a bond length of 1.5 instead of the canvas units (40) that other programs did not expect.

### Added

- Batch SDF conversion reads the file in pieces, shows progress, can be cancelled and keeps repeating units (SRU). 100,000 records convert in about 5 s in Node.

### Changed

- The command line and the MCP server convert MOL, SDF and SMILES with the direct converter.

## 2.31.1 — 2026-12-26

### Fixed

- With the editor open in two tabs, saving, starting a new document or just selecting something in one tab could remove the recovery copy of unsaved work in the other. Each tab now keeps its own copy, and a copy is offered only after its tab is closed or reloaded.
- A V3000 record with data items (an ID, assay values…) can be opened and converted. Before, batch conversion and the command line reported it as unreadable.
- Batch conversion now warns when a V3000 record has S-groups that are not carried over, as it did for V2000.
- Record numbers in batch conversion errors count empty records, so they match the file.

### Added

- Batch conversion saves a list of the records it could not convert or warned about.

## 2.31.0 — 2026-12-26

### Changed

- MOL and SDF conversion is faster: opening and saving again takes about half the time (200 to 94 µs a molecule in our measurement), and `convert_text`, which does not go through the editor, about a fifth (37 µs). The files written are unchanged.
- **Batch SDF → SMILES / SDF** in the export menu converts every record of an SDF file at once, keeping names and data items, and reports the records it cannot read.
- A SMILES double bond at a ring with branches (an oxime or imine beside stereocentres, a porphyrin meso carbon) no longer gets a configuration from the layout.

### Fixed

- The 3D panel and the arrow type dialog now follow the language setting.

## 2.30.0 — 2026-12-25

### Added

- The 3D view opens PDB, mmCIF, crystal CIF and XYZ files (up to 5,000 atoms),
  with the unit cell of a crystal, and measures distances and angles in them.

### Changed

- The 3D view works out bonds once per structure, not on every rotation.

## 2.29.0 — 2026-12-25

### Added

- A command line converter (`npm run build:cli`): SMILES lists, SDF, MOL, CML,
  CDXML and CDX in; SMILES, MOL, SDF, CML, SVG or a property table out.
- The same converter as a Model Context Protocol server for AI assistants.

## 2.28.0 — 2026-12-25

### Added

- The editor can be embedded in another page: `?embed` in an iframe, driven
  with `@chematic/web/embed` (load a structure; read SMILES, molfile, SVG or the
  document; hear changes).
- A web app manifest and icon, so the site can be installed as an app.

## 2.27.0 — 2026-12-25

### Added

- A Royal Society of Chemistry figure style (0.43 cm bonds, 0.5 pt lines, 7 pt
  labels, as in the society's author guidelines).
- 62 more templates, 117 in all: the 20 amino acids in their L forms, sugars and
  nucleobases, solvents, ligands and lipids.

## 2.26.0 — 2026-12-25

### Added

- Resonance, failed-reaction and fishhook arrows; double-click an arrow to go
  through the kinds. Alt and double-click bends a reaction or fishhook arrow.
- Counts in formulas in page text are set low (H₂SO₄, Pd(PPh₃)₄) on screen and
  in figures. The text itself is saved as typed.

### Fixed

- ChemDraw files: curved arrows open curved (16 of 160 arrows in the test files
  were straight), and resonance arrows are no longer read as equilibrium (11).

## 2.25.0 — 2026-12-25

### Added

- The 3D viewer and the drawing share the selection: click an atom in 3D to
  select it in the drawing (Shift adds), and what is selected in the drawing is
  marked in 3D.
- Two selected atoms show their distance, a chain of three its angle, and a
  chain of four its dihedral angle.
- Once a 3D shape has been made, editing the structure (up to 100 atoms)
  rebuilds it.

## 2.24.0 — 2026-12-25

### Added

- Text, reaction arrows and brackets on the page are objects like atoms: click
  or box-select them, drag, nudge, rotate, delete, copy, paste and duplicate
  them. Double-click a text to rewrite it, or an arrow to change between
  reaction, equilibrium and retrosynthetic.

### Changed

- The first compound-name lookup downloads less: the Japanese/Chinese/Korean
  table, the English table and the naming rules are separate, and the table
  starts loading when the name menu is opened.
- The Research panel shows properties and identifiers without waiting for the
  name.
- CI optimises the chemistry WASM faster, and runs the browser tests on main
  once, in the deploy.

### Fixed

- SVG, PNG, PDF and copied figures now include the page's text, arrows and
  brackets. Before, none of them did, so a reaction scheme read from ChemDraw
  lost all of its arrows and reagent text in the figure.
- Equilibrium and retrosynthetic arrows are drawn as such, not as plain arrows.
- Reactions keep hydrogens in step with the bonds they change; reducing a double
  bond no longer leaves radicals. The built-in templates hydrolyse esters into
  whole molecules, oxidize aldehydes, and reduce ketones only.
- Standardize perceives rings first, so a drawn benzene is not broken apart, and
  leaves metal complexes as drawn.
- Substructure search honours chirality and reads aromaticity as RDKit does; all
  19,800 test searches now agree (64 differed).
- The TBDMS ether template inserts TBDMS (it inserted TMS).
- Substructure search, reactions, similarity and fingerprints treat a benzene
  ring drawn with single and double bonds as aromatic; `c1ccccc1` found none of
  649 such molecules before. Search results select the right atoms after edits.
- Clean Layout keeps the configuration (840 of 1,500 molecules changed before).
- The 3D viewer builds shapes with ETKDG and MMFF94; of 887 stereocentres, 453
  pointed the wrong way before, none do now.
- Standardize keeps salts charge-balanced and leaves nitro groups alone.
- Flipping a selection keeps its stereochemistry (wedge and hash swap).
- An English name is looked up in the English table first, so that `propofol`
  no longer gives the structure of propranolol.

## 2.23.0 — 2026-12-25

### Fixed

- Fused and caged structures keep every stereocentre: a wedge is now read at its
  narrow end, as in a MOL file, and at the wide end only when it was drawn
  backwards. Of 9,891 drug-like molecules, 5 opened from SMILES lost or changed
  a centre before; none do now. ChemDraw files open with more of their centres
  stated.

### Changed

- chematic main 2cdc7366.

## 2.22.0 — 2026-12-25

### Added

- Generated IUPAC names state R/S and E/Z. A structure with a stereocentre left
  open is still named without them, and the panel says so.

### Fixed

- A wedge drawn on an atom with two identical end atoms (an isopropyl CH, say)
  no longer invents a stereocentre.

### Security

- The reagent table no longer starts one engine per drawn piece; a drawing with
  more than 50 pieces could use up the browser's memory.
- A copied structure is kept in the browser for one day and checked before it
  is pasted back.
- Only the deploy step of the public page can publish.

### Changed

- The first load is faster on a slow connection: the chemistry WASM is smaller
  and is downloaded while the app's script is still loading.
- CI installs the released wasm-pack binary, and the unit test job no longer
  runs the size optimiser on a build that it does not ship.
- chematic main b8c3881b reads many more English names (OPSIN's rules):
  unread names fall from 83 to 23 of 635 systematic names, and more structures
  get a name (1,434 of 4,000, from 1,361).
- Naming and name reading moved out of the chemistry WASM into the file loaded
  only when a name is asked for, so the first load does not grow. Offline, names
  work once that file has been loaded.
- Copy, cut and paste from the application menu now behave like the keyboard
  shortcuts: copying puts both the picture and SMILES on the clipboard, and
  pasting back restores the structure as it was and fits it in view. Keyboard
  messages for these commands follow the Japanese language setting.

## 2.21.0 — 2026-12-25

### Added

- English compound names, trivial names included (`aspirin`, `caffeine`), are
  read offline from Wikidata labels. The name table loaded on first lookup is
  about 1.8 MB larger.
- The structure panel says when a generated name omits the stereochemistry
  (R/S, E/Z) of the structure.

### Changed

- chematic main 53e110dd: structure-to-name covers 1,361 of 4,000 drug-like
  molecules, up from 309.

## 2.20.0 — 2026-12-24

### Added

- 1H NMR estimates show the splitting of each signal and typical J ranges
  (`t, J 6-8 Hz`), and the line to copy includes it (`1.20 (t, 3H)`). The rules
  are first-order; a signal they cannot call is `m`.
- English names of heteroaromatic, fused and substituted heterocycles are read
  offline (`2-chloropyridine`, `1H-indole`, `quinoline`). A name that fits more
  than one tautomer is refused.
- Hydrogen bonds: drawn dashed, chosen in the bond inspector, and kept in CDXML
  and KET.

### Fixed

- ChemDraw files with element lists (`[C,N,O]`, `[!C,N,O]`), the `G` label or
  hydrogen bonds open and are saved back; they were refused. Of 75 ChemDraw
  files, 69 open (was 65) and 65 survive a save and reopen (was 61); the other
  6 are malformed on purpose.
- SVG, PNG and PDF figures show R-group and generic query labels (`R1`, `X`).
  They were left out, so the atom looked like a carbon: check figures with such
  labels exported with 2.19.0 or earlier.
- An atom list in a KET file shows its elements instead of `A`, and a hydrogen
  bond in KET is no longer treated as a single bond.
- Saving as MOL or SDF warns when an element list or `G` becomes a plain
  wildcard.

### Changed

- The chemistry engine is chematic main 769df681, after v1.3.14. The InChIKey
  and canonical SMILES of some charge-separated sulfoxides change; they now
  match RDKit.

## 2.19.0 — 2026-12-24

### Fixed

- A double bond you draw has its E/Z in SMILES, the E/Z labels and KET files.
  It was only in InChI and MOL: saving as KET and opening again lost the
  geometry of 264 of 4,000 drug-like molecules; now 4.
- The formula of an ion shows its charge (`C2H3O2-`).
- The molecular weight counts isotopes: `[123I]` weighed as natural iodine.
- The m/z of a charged compound allows for the electron.

## 2.18.0 — 2026-12-24

### Fixed

- Opening a structure no longer states stereo that it did not have. A stated
  stereocentre next to an open one gave the open one a configuration too: of
  4,000 drug-like molecules, 61 opened as a different stereoisomer from SMILES
  and 51 from a MOL file (RDKit as the reference); now 3 each.
- InChI and InChIKey leave a double bond open when SMILES or the file did.
  It used to take the geometry of the layout: InChI differed from RDKit for
  163 of the 4,000 molecules; now 7.
- A double bond next to a stereocentre keeps E/Z when the wedge was on the
  bond between them: the wedge moves to another bond of that centre.

### Performance

- 3D generation and Standardize no longer freeze the page. 3D used to block it
  for about 4 s on a 62-atom molecule and about 100 s on a 198-atom one. The
  first shape now appears at once, optimisation can be stopped, and it gives up
  after 30 s.

## 2.17.0 — 2026-12-24

### Added

- R/S and E/Z labels and atom numbers, turned on in Settings, on the canvas and
  in exported and copied figures.
- Alt-drag on empty canvas draws a lasso selection (with Shift it adds).
- A grip above a selection turns it to any angle; Shift snaps to 15°.

### Changed

- Stereodescriptors use chematic's accurate CIP rules: a centre they cannot
  order gets no label.

## 2.16.0 — 2026-12-24

### Fixed

- SVG, PNG, PDF and copied figures, reaction scheme figures and the viewer's
  picture were upside down compared with the canvas. With wedge bonds that shows
  the other enantiomer: check figures with stereochemistry exported with 2.15.0
  or earlier.

### Added

- A reagent table in the reaction panel, made from the reaction on the canvas:
  structures before the arrow are reactants, above or below it reagents, past it
  products. Enter the amount of one reactant (mg or mmol) and the equivalents to
  get mmol, mg, µL (with a density), theoretical yield and percent yield. Copy
  the table as tab-separated text into a spreadsheet.

## 2.15.0 — 2026-12-24

### Added

- 1H and 13C NMR shift estimates from the drawing, in the NMR panel, with an
  uncertainty per signal and a line to copy. Click a value to select its atoms.
  The model is fitted to NMRexp (CC BY 4.0); it gives no splitting.
- English systematic names are read into structures offline (chains, simple
  rings, benzene derivatives, common functional groups). It never guesses:
  other names can still be searched on PubChem.

### Changed

- The chemistry engine is chematic main 693cc85e, after v1.3.13. It is faster
  on drawings with many separate molecules and keeps stereo, hydrogens and bond
  types through more file round trips.

## 2.14.0 — 2026-12-24

### Added

- Copy puts a picture (300 dpi PNG) on the clipboard along with the SMILES, so
  a structure can be pasted into a document. The picture holds the structures;
  text, arrows and brackets are not in it yet.
- Copy CDXML in the export menu, for ChemDraw's Paste Special.

### Fixed

- Pasting a structure copied in the editor keeps its coordinates, text, arrows
  and brackets. It used to be laid out again from SMILES.
- Copying after Select All no longer drops text and arrows.

## 2.13.0 — 2026-12-24

### Added

- Mass and composition in the Property prediction panel: exact mass, the
  elemental analysis and HRMS lines ([M+H]+, [M+Na]+, [M-H]-) written as a
  paper reports them, each with a copy button, and the isotope pattern. They
  cover everything on the canvas.

### Fixed

- The functional group list showed internal debug text.

## 2.12.0 — 2026-12-24

### Added

- Name to structure: type a compound name and its structure is added to the
  drawing. Japanese, Chinese and Korean names are found offline (48 of 50
  common Japanese names in our check; the table is from Wikidata, about
  1.3 MB, loaded on first use). Other names can be searched on PubChem, which
  sends the name there only when you press that button.

## 2.11.0 — 2026-12-24

### Added

- Group abbreviations: with the element tool, or Enter while pointing at an
  atom, type Ph, Me, OMe, CO2Et, Boc, Ts and similar. The group is drawn as
  real atoms, so exports, names and properties see the whole structure.

### Performance

Measured on production builds in Chromium (4 cores), before and after.

| Operation | Before | After |
| --- | --- | --- |
| PNG export, about 1,000 atoms (main thread) | 370-510 ms | about 200 ms |
| Drag one atom, about 1,000 atoms (main thread, 40 moves) | 374-393 ms | 329-341 ms |

- Only the atoms that moved are serialized again while dragging.
- PNG export no longer passes the image through base64.

## 2.10.0 — 2026-12-24

### Added

- A bond tool click on an atom adds a bond at the chain angle, a drag draws a
  bond to a new or existing atom, and a click on empty canvas starts a chain.
- A click on a bond changes it: the single bond tool cycles single, double and
  triple, and a second wedge or hash click turns it around.
- A ring tool click on a bond fuses the ring to it, and on an atom builds the
  ring from that atom.
- Typing an element over an atom changes it; 1, 2 and 3 add a bond or set a
  bond order; 6 adds a six-membered ring.

### Changed

- Drawn carbons are shown as bare corners and other atoms with their hydrogens,
  as in opened structures. Labels follow edits.
- Pasting adds the structure beside the drawing instead of replacing it.

## 2.9.0 — 2026-12-23

### Performance

Measured on production builds of 2.8.0 and 2.9.0 in Chromium (4 cores),
on generated chains of aryl ether units.

| Operation | 2.8.0 | 2.9.0 |
| --- | --- | --- |
| Analysis worker request, 200 atoms | about 47 ms | about 12 ms |
| Drag all atoms, 1,000 atoms (main thread per frame) | 18 ms | 7 ms |
| Pan, 5,000 atoms (main thread per frame) | 9 ms | 5 ms |

- Analysis and query workers are kept for the next request, so the chemistry
  engine is no longer loaded again for each one.
- Dragging a selection updates the structure once per pointer move instead of
  once per atom.
- Only the atoms and bonds in view are drawn.
- Property prediction of large structures is far faster: matching the PAINS
  alerts took seconds on a few hundred atoms, and is now well under a second
  at 400 atoms (chematic 1.3.12).

### Changed

- Chemistry engine updated to chematic v1.3.12 (from v1.3.11). It writes
  different InChIKeys and canonical SMILES for some ring stereocentres on S,
  Se, P, As or N, and fixes stereo lost when writing MOL, SDF or CDXML. The
  chemistry engine download grows by about 4%.

## 2.8.0 — 2026-12-23

### Added

- Polymer repeating units: select atoms and bracket them with a label such
  as n. The brackets follow the structure, appear in SVG, PNG and PDF
  figures, and are saved in MOL, SDF, CDXML, KET and sessions. SMILES and
  CML drop them, with a warning.

### Fixed

- SRU brackets of opened CDXML and MOL files are no longer lost (the four
  repeating units in the test ChemDraw files: 0 kept before, 4 now).

### Security

- Imported reaction documents in the older layout are checked like current ones,
  and coefficients are escaped in exported SVG.
- The browser pages set a Content Security Policy.
- Files over 50 MB are refused, and damaged CDXML files no longer stall the tab.
- KET files with invalid values are refused.
- Legacy desktop 1.x: Electron, Vite and Electron Forge are updated, the PDF
  export window runs no script, and the app window stays on its own page.
- Release and test workflows use actions pinned to a commit.

## 2.7.0 — 2026-12-23

### Added

- The app starts without a network after the first visit. PDF export works
  offline once it has been used online.

### Changed

- Zooming and panning large documents is faster: with 5,000 atoms the 95th
  percentile frame time went from 33 ms to 17 ms (headless Chromium).

## 2.6.0 — 2026-12-23

### Added

- A Nature figure style (0.381 cm bonds, 0.6 pt lines, 6 pt labels), from
  the Nature Research chemical structures guide.

### Fixed

- The journal reaction scheme drew molecules 20% larger than the ACS bond
  length and label size.

### Changed

- PDF exports embed their fonts, as journals ask: Arimo (the metrics of
  Arial), or M PLUS 1p for text with Japanese. The converter and fonts load
  only when a PDF is made.
- Figures write the hydrogens first on a label at the left end of a chain
  (HO, H₂N).

## 2.5.0 — 2026-12-23

### Changed

- The journal preset of the reaction export draws the scheme as printed in a
  paper: molecules at the ACS bond length with plus signs and coefficients, and
  reagents and conditions around the arrow. Previously it drew boxes with
  component counts.
- Reaction schemes can be exported as PDF in the browser.
- A reaction step lists the bonds formed, broken and changed between
  atom-mapped reactants and products.

## 2.4.0 — 2026-12-23

### Added

- Open ChemDraw binary (CDX) files. Structures and text are read; graphics and
  reaction arrows are not.

### Changed

- Exporting CDXML after editing an opened ChemDraw (CDXML or CDX) file keeps the original document (pages, colors, fonts, labels) instead of rebuilding it from the molecule. On 65 ChemDraw-saved files, moving the structure kept the document in 53 (previously 0); the rest hold abbreviations the editor expands. When edits cannot be written into the original, export lists what will be lost.

## 2.3.0 — 2026-12-23

### Changed

- Saving as KET keeps what the editor does not draw: separate molecules,
  enhanced stereo labels (ABS, AND, OR), S-groups, query atoms and bonds, and
  other objects such as plus signs and images.
- Saving as KET keeps text formatting and the exact reaction arrow style.

## 2.2.1 — 2026-12-23

### Fixed

- Clean Layout from the right-click menu or the keyboard shortcut, Standardize
  and Invert stereocenter keep CDXML text and arrows and SDF data fields. They
  used to drop them.
- Menu commands such as Undo and Cut leave multi-line text fields alone.
- A double bond typed without `/` or `\` stays unspecified when saved and
  reopened (MOL, SDF, CML, CDXML, KET). The layout used to become E or Z. An end
  with two identical groups gets no E/Z at all.
- Opening a KET file with enhanced stereo labels (ABS, AND, OR) or other bond
  stereo the editor does not keep now warns.
- PDF export writes ℃ and ℉.

## 2.2.0 — 2026-12-22

- SVG, PNG and PDF figures draw aromatic rings with alternating double bonds
  instead of dashed lines, and no longer put coloured discs behind atoms.
- A figure style in Settings draws with the ACS Document 1996 bond length,
  line width and label size, in black.
- PNG export offers 1200 dpi and a transparent background (in Settings).
- PDF export keeps the degree and micro signs, Greek letters, arrows and
  Japanese in labels. They used to be written as `?`.
- The editor no longer draws wedges on the single bonds next to a double
  bond. Typing `C/C=C/C` used to show two wedges on (E)-2-butene.
- Double-bond geometry (E/Z) survives saving to MOL, SDF, CML or CDXML and
  opening again. It used to be missing from the SMILES of the reopened file, and
  SMILES input with a stereocentre next to a double bond lost it too.
- Opening a CDXML file with several structures no longer gives two bonds the
  same internal number.
- Open and save KET, the format of Ketcher: structures with stereochemistry,
  isotopes, charges and atom maps, plus reaction arrows and plain text.

## 2.1.1 — 2026-12-22

- RXN export keeps atom positions and wedge bonds. Every atom used to be
  written at the origin, so other software showed the structures stacked on one
  point. RXN import keeps the positions too, and lays out older files that have
  none.
- SDF data fields (IDs, measured values and so on) are kept when a record is
  opened and saved as SDF again. They used to be dropped.
- Opening a CDXML file keeps its text and arrows, and saving to CDXML writes
  text, arrows and brackets.

## 2.1.0 — 2026-12-22

- The browser app can export CDXML.
- Saving to CDXML keeps radicals. Of 75 files saved by ChemDraw, 61 now keep
  the same structure after save and reopen, up from 53. One unpaired electron
  is written as a ChemDraw radical. A carbene keeps its open valence, but not
  whether it is a singlet or a triplet. Hydrogens on silicon, metals and
  aromatic N-H are kept too.
- Saved CDXML files open in other software. Object ids could repeat or be 0
  and the page was missing, so RDKit rejected or skipped the structure.
- Editing an opened structure updates its hydrogens. Deleting the oxygen of
  ethanol used to leave an ethyl radical, and changing a bond order kept the
  old hydrogen count; both reached SMILES and the other exports.
- Clicking in a crowded structure now picks the nearest atom or bond. It
  used to pick whichever came first in the file.
- Touch input has a larger pick target, which shrinks when zoomed out so
  bonds stay selectable. Atoms are also easier to hit when zoomed in.
- Finding the atom under the pointer is about 8 times faster on large
  structures.
- CML export and import keep stereochemistry and atom map numbers. On a
  51-molecule set, CML round trips went from 42 to 51.
- InChI and InChIKey are now the standard IUPAC values, so they match
  PubChem and other databases. They used to be approximations that matched
  none of a 51-molecule reference set; now all 51 match.

## 2.0.0 — 2026-12-22

- chematic-draw now runs in the browser without an installation. It
  combines a structure viewer and converter with the drawing workspace.
  Desktop app distribution ends with the 1.x line.
- The browser workspace can save and reopen its session, recover work after
  reload, and import supported session files from the desktop app.
- The Playground exports PDF. Bonds stay vector lines and atom labels stay
  searchable text, and the page has the same physical size as the SVG.
  Ctrl/Cmd+E now opens the Playground's Export group; it used to point to a
  File menu that only the desktop app has.
- Structure-to-name now names drawn and imported aromatic rings. Rings
  arrive as alternating single/double bonds, which the naming engine did
  not recognise, so benzene, pyridine and substituted arenes showed an
  empty IUPAC name. On a 30-molecule set, 13 are named, up from 7.
- Chemistry engine updated to chematic v1.3.11 (from v1.2.11).
- CDXML files now open with their radicals. Saving to CDXML does not keep
  them yet.
- CDXML files with an element-list query atom, or an abbreviation that has
  no structure of its own, now report an error. They used to open with a
  plain carbon in that place.
- The canvas draws structures the way they print. Skeletal carbons no
  longer sit on grey discs, and atom labels (OH, CH3, N) are drawn on the
  canvas background in a theme-aware colour; on the dark canvas they were
  black. Hashed bonds were hidden under a solid line, so cholesterol showed
  1 of its 8 stereo bonds; all 8 now show as wedges or hashes. Bond widths
  and double-bond spacing scale with zoom.
- Fit keeps edge labels on screen (caffeine's N-CH3 was cut off).
- The 3D viewer centres and scales the model to the panel. Cholesterol
  (about 17 Å long) was mostly outside the view; bonds now follow 3D
  distances instead of on-screen distance.
- PNG export has a resolution setting (96, 150, 300 or 600 dpi; default
  300, was a fixed 96) and records it in the file, so Word and journal
  systems place the image at the right size.
- The Playground's Open dialog no longer greys out .mol, .sdf and .cdxml
  files on macOS.

## 1.0.16 — 2026-12-06

- Stereochemistry now survives opening and exporting a structure without
  edits. A molecule opened from SMILES, or from a MOL/SDF file with 3D
  coordinates, reached the editor without wedge or hash bonds, so SMILES,
  MOL V2000 and MOL V3000 exports lost its stereocentres (paclitaxel 11 → 0,
  cholesterol 8 → 0) or, for cholesterol from 3D, wrote another
  stereoisomer. The editor now draws one wedge or hash per stereocentre when
  it opens such a file. Checked with RDKit: 30 of 30 load/export pairs
  return the same stereoisomer, up from 18 of 30.
- CDXML files no longer open upside down. ChemDraw page coordinates were
  flipped on the way in and out, so each stereocentre of an opened ChemDraw
  file read as its mirror image (13 stereo files of the ChemDraw corpus,
  checked against RDKit). Saving a structure opened from another format as
  CDXML no longer mirrors it either.
- The Windows installer is published unsigned until a valid code-signing
  certificate is configured, like the macOS build. Windows SmartScreen may
  ask for confirmation on first launch.

## 1.0.15 — 2026-12-01

- Improved the drawing workspace on narrow screens, with collapsible tools
  and side panels, touch drawing, and context menus for touch input.
- Saving CDXML now writes aromatic bonds as `Order="1.5"` and hashed wedges
  as `WedgedHashBegin`, so aromaticity and stereocentres survive a save and
  reopen. Before, they came back as other bond types.
- Added a 75-file ChemDraw CDXML corpus test. Any regression in opening or
  round-tripping these files fails CI.
- Updated the Rust/WASM chemistry engine to `chematic` v1.2.11. CDXML
  files with multiline tags now open with their structures.
- Preserved ChemDraw generic atom labels and R-group labels when opening,
  displaying, and saving CDXML.
- Documented the app bridge’s coverage of upstream RDKit-compatible APIs and
  label-stable R-group decomposition ([chematic#784](https://github.com/kent-tokyo/chematic/issues/784),
  [chematic#829](https://github.com/kent-tokyo/chematic/issues/829)).
- Consolidated the migration, interoperability, comparison, and embedding
  documentation around current support boundaries.

## 1.0.14 — 2026-10-03

- Released with the Rust/WASM chemistry engine dependency pinned to
  `chematic` v1.0.31.

## 1.0.13 — 2026-09-23

- Split renderer responsibilities behind typed Electron APIs without changing
  undo or serialized-document contracts.
- Added 55 categorized templates, deterministic wrapped reaction-scheme layout,
  and CDXML fallback warnings naming affected page/object paths.
- Added Bruker 1D peak-list NMR import with provenance, manual annotations,
  and JSON export.
- Added Electron-main-process-only, opt-in ChemSpider name lookup with bounded
  results, in-memory caching, and rate-limit errors. Keys are never persisted
  or returned to the renderer.
- Expanded the opt-in Web Component editor with atom, bond, and erase pointer
  tools.
- Reworded reaction results as structural consistency rather than chemical
  verification. Mechanism correctness, complete stoichiometry, and product
  prediction remain outside scope.
- Updated GitHub Actions to Node 24-compatible artifact and Pages actions.

## 1.0.12 — 2026-09-22

- Added the ChemDraw-familiar workspace: canonical menus, left drawing tools,
  templates, right Properties/Query/Stereo panels, familiar/compact profiles,
  and persisted workspace chrome.
- Added real Electron and browser document actions, object arrangement, and
  task-based migration guidance.
- Local validation at release time: Rust 30/30, Jest 465 passed (6 skipped),
  renderer E2E 114/114, Playground E2E 1/1, and Electron smoke 28/28.

## 1.0.11 — 2026-09-22

- Introduced the shared desktop/browser workspace and migration-oriented menu
  geography, drawing palette, Inspector, and profiles.
- Added session-bundle migration hardening, explicit document-format loss
  boundaries, and candidate/CI checks.

## 1.0.10 — 2026-09-10

- Stabilized the Electron, WASM, package, and test pipeline for the 1.0 line.

## Earlier releases

Versions 0.1.0–1.0.9 established the Electron/React/Rust-WASM editor,
format adapters, query/reaction/3D tools, tests, and release workflow. Use
`git log -- CHANGELOG.md`, repository tags, and GitHub Releases when a
historical release-level detail is required.
