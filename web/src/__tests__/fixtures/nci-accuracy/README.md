# NCI accuracy set

Structures from the NCI Open Database (public domain), taken from RDKit's
`Data/NCI/first_5K.smi`. Each entry is `[SMILES, InChI, formula]`; the InChI
and formula come from RDKit 2026.09.3, not from chematic.

`molfiles.json.gz` holds RDKit 2026.09.3 MOL blocks (2D) with the standard InChI
RDKit reads from each block: `nci`, 4,990 molecules of RDKit's
`Data/NCI/first_5K.smi`, and `cage`, all 128 configurations of one caged
diacetate (`CC1C(OC(=O)C)OC2OC(OC(=O)C)C3CCC1C23`).
