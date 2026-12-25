/**
 * The offline IUPAC namer can name a stereoisomer without its descriptors.
 * Such a name is right but covers every isomer, so the panel says so.
 */
export function nameOmitsStereo(name: string, inchi: string): boolean {
  if (!name || name === '(unavailable)') return false;
  // InChI /b and /t layers: the structure states double-bond or centre stereo.
  if (!/\/[bt]\d/.test(inchi)) return false;
  // (2S), (2R,3S), (E), (1r,4r), cis/trans
  return !/[(,]\d*[a-z]?'*[RSEZrs][,)]|\b(cis|trans|rel|rac)-/.test(name);
}
