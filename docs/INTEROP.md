# Format Interoperability

This is the supported read/write boundary, verified against the WASM bridge and
its focused adapter tests. “Round-trip” means an equivalent chemical graph,
not byte-identical text: formatting, atom order, and some coordinates may
change.

| Format | Read | Write | Round-trip verified | Notes |
|---|---|---|---|---|
| SMILES | ✅ | ✅ (`toSmiles`, `toCanonicalSmiles`) | ✅ | Canonical form is deterministic. |
| MOL V2000 | ✅ | ✅ | ✅ | Use V3000 for more than 999 atoms/bonds. |
| MOL V3000 | ✅ | ✅ | ✅ | |
| SDF | ✅ | ✅ | ✅ | `parseMolecule` and `parseAny` read the first record only. The browser file picker lets users choose one record. Its data fields (`> <NAME>`) are kept, saved back to SDF and session bundles, and reported as a loss by other formats. |
| CML | ✅ | ✅ | ✅ | |
| CDXML | ✅ supported subset | ✅ supported subset | ✅ single-fragment corpus; 69 of 75 ChemDraw-saved files round-trip ([corpus](COMPARISON.md#measured-opening-chemdraw-files)) | Pages, text, arrows, basic graphics, documented transforms, and molecule data are covered. Advanced presentation semantics are not. |
| KET | ✅ molecules, arrows, text | ✅ same | ✅ checked against Indigo 1.49 | Atom lists, R-groups and query bonds are rejected; SRU, SUP and DAT S-groups are read and written; other S-groups are kept for saving as KET again. |
| RXN V2000 | ✅ one step | ✅ one step | ✅ | Use RXN V3000 for agents, and reaction JSON v2 for coefficients or multiple steps. |
| InChI | ✅ | ✅ (also saved as a file) | ✅ 4,985 of 4,990 NCI InChIs | Standard InChI and InChIKey (IUPAC library). A double bond with no stated geometry is read as drawn. A read structure is laid out anew. |
| CXSMILES | ✅ labels and coordinates | ✅ labels and coordinates | ✅ 5,118 molecules | Stereo groups are not kept. |
| CDX (ChemDraw binary) | ✅ | ✅ structures and text | ✅ 5,118 molecules | Arrows, shapes, brackets, colours and line styles are not written, and the export is confirmed first. Not tried in ChemDraw itself. |
| MRV (Marvin) | ✅ | ✅ | ✅ 5,118 molecules | RDKit reads all 5,118 written files. |
| MOL2 | ✅ first record | ✅ | ✅ 5,103 of 5,118, ignoring charges and open double bonds | MOL2 has no formal charges, mass numbers or "either" double bonds. Molecules with stereocentres are written with 3D positions. |
| ChemDoodle JSON, PubChem JSON | ✅ first molecule | ❌ | N/A | |
| RXN V3000 | ✅ | ✅ one step, with agents | ✅ | Coefficients are not kept. |
| Reaction SMILES | ✅ | ✅ one step, with agents | ✅ | A dot separates molecules, so salts are read as separate ions. |
| RDF | ✅ first molecule, or one chosen reaction | ✅ one record per reaction step | ✅ | |
| XYZ / PDB / mmCIF / CIF | ✅ coordinates | ❌ | N/A | **Open** draws them as a structure (up to 300 atoms); the files state no bonds or charges, so these are judged from distances. |
| JSON session bundle | ✅ | ✅ | ✅ | Local review bundle, not general chemical interchange. |
| JSON reaction document | ✅ v2; v1 migration | ✅ v2 | ✅ | Unknown future schemas are rejected. |
| SVG | ❌ | ✅ (`to_svg`) | N/A | Rendering target, not chemical interchange. |

The browser's CML writer keeps tetrahedral and double-bond stereo and atom map
numbers. A molecule with wildcard atoms is written without them: CML turns
wildcards into carbon, and the export is confirmed first.

Highlight colours and bold, dashed, wavy and dative bonds are read from and
written to CDXML, and kept in session bundles. Other formats drop them, and the
export is confirmed first.

Query bonds (any, single or double, single or aromatic, double or aromatic) are
read from CDXML and written to CDXML, MOL and SDF. They show a caption (Any,
S/D, S/A, D/A) beside the bond. Other formats get the order that is drawn, and
the export is confirmed first.

Browser CDXML import flattens the molecular fragments into the editor. It
keeps page text with its bold, italic, underline, subscript, superscript, size
and colour, arrows, square-bracket pairs, lines, rectangles, ellipses, arcs and
orbitals, which CDXML export writes back. Fonts, text alignment, curves,
symbols, label styling and page settings are not kept, and the import asks for
confirmation first.

Browser session downloads use a separate `chematic-draw/browser-session` envelope
that contains the molecule session and the current reaction document. The browser
also reads the earlier molecule-only session bundles. Desktop 1.x does not read
the browser envelope; export the molecule and reaction document separately when
moving work back to 1.x.

## Figures that open again

A PNG (iTXt chunk), SVG (`<metadata>`) or PDF (comment) saved or copied by the
editor holds the structure, text, arrows and groups as a session bundle. SDF
data fields and KET extras are left out. Opening the figure, or a Word,
PowerPoint or Excel file that contains it, brings the drawing back. A program
that redraws or compresses the picture removes the data.

## Sequences (FASTA and HELM)

Pasted or opened text is drawn as a structure when it is one FASTA record or
one linear HELM chain, up to 100 residues. A FASTA record is a peptide unless
its header says `DNA` or `RNA`. HELM covers natural monomers and D-amino acids
in `PEPTIDE1{A.G}$$$$` and `RNA1{R(A)P.R(G)}$$$$`; other monomers and
connections are refused. A drawing that is a single linear chain of the same
monomers can be copied as HELM (**Copy as HELM** in Selection properties, or
`convert --to helm`); anything else is refused. Nothing is written as FASTA.

## S-groups

Repeating units (SRU), superatoms (SUP) and data fields (DAT) are read, shown,
edited and written in MOL V2000, MOL V3000, SDF and KET. Other formats drop
them after a confirmation, and other S-group kinds are not read from MOL.

A KET file that uses monomers opens with every monomer written out as atoms and
named by a superatom. Hydrogen-bond connections, monomer groups and ambiguous
monomers are refused. Saving it as KET writes atoms, not monomers.

## External providers

PubChem is an explicit structure lookup. ChemSpider is a separate Electron-only,
opt-in name lookup: the host reads `CHEMSPIDER_API_KEY` and
`CHEMSPIDER_ATTRIBUTION_ACCEPTED=true`, keeps the key in the main process, and
never persists or exposes it to the renderer. Browser and Playground builds do
not provide ChemSpider. Live availability depends on an approved RSC account,
terms, network access, and current provider limits.

## Query and reaction boundary

The versioned query document supports editable element lists, wildcards,
charge/isotope, aromaticity, valence, hydrogen, ring, and query-bond orders.
The SMARTS writer covers connected linear queries. Markush, R-groups, and
polymers remain typed data; unsupported constructs are rejected by
concrete-molecule export, not converted to carbon or a wildcard.

RXN V2000 import/export covers one authored reactant/product step. Keep
agents, coefficients, and multi-step schemes in reaction-document JSON v2.
Known RXN loss needs explicit confirmation, and multi-step RXN export is
blocked rather than flattening step boundaries.

## Known lossy conversions

Before a molecule save or explicit MOL/SMILES export, the renderer explains a
known loss and asks whether to continue. Important non-lossless cases are:

- **CDXML:** advanced presentation attributes are not synthesized.
- **3D conformers:** exporting through SMILES drops them; the session model
  does not retain the viewer conformer to infer a warning later.
- **Wildcards:** `[*]CC` round-trips through MOL V2000, V3000 and SDF in the
  current test corpus. CML turns its wildcard into carbon.
- **Isotopes:** `[13CH4]` round-trips through MOL V2000 and SDF in the
  current test corpus. The browser checks the current molecule before suppressing
  an isotope or wildcard loss warning for MOL export.
- **Depiction labels:** display labels are regenerated cosmetics, not file
  data, and therefore are never serialized.

## See also

- [API Reference](API.md) — operation groups and source pointers
- `web/src/__tests__/parseAnyContract.test.ts` — round-trip regressions
