# API reference

The app-facing surface is [`wasmBridge.ts`](../web/src/renderer/wasm/wasmBridge.ts)
and the modules in `crates/chem-wasm/src/`. This page names stable contracts; source and
focused tests are authoritative for individual arguments and return values.

## Molecule contract

```ts
interface MoleculeDto {
  atoms: Array<{
    id: number; element: string; x: number; y: number; charge: number;
    atom_map: number; isotope?: number; hydrogen_count?: number;
    wildcard?: boolean; display_label?: string | null;
  }>;
  bonds: Array<{ id: number; from: number; to: number; order: 1 | 2 | 3 | 4; stereo: number }>;
}
```

Atom and bond IDs must be unique; bond endpoints must exist. Coordinates are
2D renderer coordinates. Selection flags are UI state, not chemistry input.
Validate untrusted data before using it; the Electron-free shared equivalents
live in [`@chematic/contract`](../packages/chematic-contract/README.md).

## WASM operation groups

| Group | Representative operations | Notes |
|---|---|---|
| parsing/writing | `parseMolecule`, `parseAny`, `toSmiles`, `toMol`, `toSvg` | Format support and loss behavior are in [Interop](INTEROP.md). |
| validation/properties | `validateMolecule`, `getProperties`, extended properties | Results describe the input, not experimental truth. |
| identifiers/search | canonical SMILES, InChI helpers, fingerprint, Tanimoto/Dice, MCS | MCS is bounded; InChI and InChIKey are standard (IUPAC library). |
| stereo | CIP assignment and stereoisomer enumeration | Ambiguous/underspecified data is omitted or bounded, never guessed. |
| reaction | SMIRKS execution, reaction document/RXN adapters | Structural diagnostics do not prove chemistry or predict products. |
| 3D | coordinate generation, minimization, XYZ/PDB parsing | A viewer/export workflow, not a persistent conformer model. |

Errors cross the WASM boundary as ordinary JavaScript errors. Catch them at UI
or host boundaries and preserve the last valid document instead of converting a
failure into an empty result.

## Upstream engine boundary

The bridge pins `chematic` v1.3.14 plus later main (769df681) but does not automatically expose every
upstream API. The completed upstream WASM work in
[chematic#784](https://github.com/kent-tokyo/chematic/issues/784) and
[chematic#829](https://github.com/kent-tokyo/chematic/issues/829), including
RDKit interoperability and label-stable R-group decomposition, is not yet part
of chematic-draw's stable bridge surface. Add an app feature only with a typed
adapter, bounded input, and a focused contract test.

## Versioned documents

- **Session bundle v2:** stores one molecule, source metadata, and structure
  provenance. v1 is migrated in memory; unknown future versions are rejected.
- **Reaction document JSON v2:** preserves authored steps, agents,
  coefficients, IDs, maps, conditions, and provenance. Use this rather than
  RXN V2000 for rich schemes.
- **Query and NMR documents:** use the types and validators in
  `packages/chematic-contract/src/index.ts`.

## Command line and AI assistants

```sh
cd web && npm ci && npm run build:cli      # needs Rust and wasm-pack
node dist-cli/chematic-draw.cjs convert library.sdf --to smi -o library.smi
node dist-cli/chematic-draw.cjs convert list.smi --to tsv   # formula, MW, logP, …
node dist-cli/chematic-draw.cjs validate library.sdf       # unreadable records, valences
node dist-cli/chematic-draw.cjs name list.smi               # systematic English names
node dist-cli/chematic-draw.cjs resolve アスピリン          # name to SMILES, offline
node dist-cli/chematic-draw.cjs compare a.mol b.cdxml       # InChI, similarity, common part
node dist-cli/chematic-draw.cjs search '[OH]' library.sdf   # SMARTS
node dist-cli/chematic-draw.cjs roundtrip library.sdf       # save, read back, compare InChI
node dist-cli/chematic-draw.cjs mcp        # Model Context Protocol server (stdio)
```

`convert` reads SMILES lists (`.smi`), SDF, MOL, CML, CDXML, CDX and InChI and
writes `smi`, `mol`, `mol3000`, `sdf`, `cml`, `svg`, `tsv` or `helm`. Records that fail
are reported on stderr and the exit status is 1. For an MCP client, the command
is `node` with the arguments `/path/to/dist-cli/chematic-draw.cjs mcp`; its
tools are `convert_structure`, `convert_sdf`, `describe_structure`,
`validate_structure`, `name_structure`, `resolve_name`, `compare_structures`,
`search_substructure` and `check_roundtrip`. The commands other than `convert`
exit with 1 when the answer is no (invalid, unnamed, not found, different).

## Host APIs

Desktop-only operations are exposed through the narrow typed
[`electronApi.ts`](../web/src/renderer/electronApi.ts) contract. Browser
builds must tolerate its absence. The `@chematic/web` viewer/editor/worker
package offers a separate dependency-free embedding surface; it does not parse
chemistry, access files, or perform network requests.

For examples, use focused tests under `web/src/__tests__/` rather than
copying a stale API table.
