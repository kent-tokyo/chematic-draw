import { nameOmitsStereo } from '../renderer/lib/nameStereo';

const chiral = 'InChI=1S/C4H10O/c1-3-4(2)5/h4-5H,3H2,1-2H3/t4-/m0/s1';
const flat = 'InChI=1S/C4H10O/c1-3-4(2)5/h4-5H,3H2,1-2H3';

describe('nameOmitsStereo', () => {
  it('flags a plain name for a structure with stated stereo', () => {
    expect(nameOmitsStereo('butan-2-ol', chiral)).toBe(true);
  });
  it('accepts a name that carries descriptors', () => {
    expect(nameOmitsStereo('(2S)-butan-2-ol', chiral)).toBe(false);
    expect(nameOmitsStereo('(2R,3S)-butane-2,3-diol', chiral)).toBe(false);
    expect(nameOmitsStereo('(E)-but-2-ene', chiral)).toBe(false);
  });
  it('says nothing for a structure without stereo', () => {
    expect(nameOmitsStereo('butan-2-ol', flat)).toBe(false);
    expect(nameOmitsStereo('', chiral)).toBe(false);
    expect(nameOmitsStereo('(unavailable)', chiral)).toBe(false);
  });
});
