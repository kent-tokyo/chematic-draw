import { parseJcamp, reversedAxis, thinSpectrum } from '../renderer/lib/jcamp';

const ir = (data: string, points: number) => `##TITLE= test $$ comment
##JCAMP-DX= 4.24
##DATA TYPE= INFRARED SPECTRUM
##XUNITS= 1/CM
##YUNITS= ABSORBANCE
##XFACTOR= 1.0
##YFACTOR= 0.5
##FIRSTX= 400
##LASTX= ${400 + points - 1}
##NPOINTS= ${points}
##XYDATA= (X++(Y..Y))
${data}
##END=`;

// The same Y values, 1 2 3 3 3 2 1 0 -1 -2, in each form of the standard.
const Y = [1, 2, 3, 3, 3, 2, 1, 0, -1, -2];

describe('JCAMP-DX', () => {
  it.each([
    ['AFFN', '400 1 2 3 3 3 2 1 0 -1 -2'],
    ['PAC', '400+1+2+3+3+3+2+1+0-1-2'],
    ['SQZ', '400ABCCCBA@ab'],
    ['DIF', '400AJJ%%jjjjj'],
    ['DIFDUP', '400AJT%TjW'],
    ['DIF over two lines with a check value', '400AJJ%\n403C%jj\n406Ajjj'],
    ['DUP of a value', '400ABCUBA@ab'],
  ])('reads %s', (_name, data) => {
    const spectrum = parseJcamp(ir(data, 10));
    expect(spectrum.y).toEqual(Y.map((value) => value * 0.5));
    expect(spectrum.x).toEqual(Y.map((_value, i) => 400 + i));
    expect(spectrum.title).toBe('test');
    expect(reversedAxis(spectrum)).toBe(true);
  });

  it('refuses a wrong check value and a wrong count', () => {
    expect(() => parseJcamp(ir('400AJJ%\n403A%jj', 7))).toThrow('check');
    expect(() => parseJcamp(ir('400 1 2 3', 10))).toThrow('declares 10');
  });

  it('reads multi-digit values', () => {
    expect(parseJcamp(ir('400A23J5k0', 3)).y).toEqual([123, 138, 118].map((v) => v * 0.5));
  });

  it('does not take the compressed digit E for an exponent', () => {
    expect(parseJcamp(ir('400E5E', 2)).y).toEqual([55, 5].map((v) => v * 0.5));
    expect(parseJcamp(ir('400 1.5E+2', 1)).y).toEqual([75]);
  });

  it('reads a peak table and NMR in Hz as ppm', () => {
    const mass = parseJcamp('##TITLE= m\n##DATA TYPE= MASS SPECTRUM\n##XUNITS= M/Z\n##PEAK TABLE= (XY..XY)\n15,4; 29,100\n43,55\n##END=');
    expect([mass.peaks, mass.x, mass.y]).toEqual([true, [15, 29, 43], [4, 100, 55]]);
    const nmr = parseJcamp('##XUNITS= HZ\n##.OBSERVE FREQUENCY= 400\n##XYPOINTS= (XY..XY)\n400, 1\n800, 2\n##END=');
    expect([nmr.xUnits, nmr.x]).toEqual(['PPM', [1, 2]]);
  });

  it('says why raw NMR data and other files are not read', () => {
    expect(() => parseJcamp('##NTUPLES= NMR FID\n##END=')).toThrow('NTUPLES');
    expect(() => parseJcamp('hello')).toThrow('No JCAMP-DX');
  });

  it('keeps the highest and lowest point when thinning', () => {
    const y = Array.from({ length: 10_000 }, (_, i) => (i === 1234 ? 99 : i === 4321 ? -99 : 0));
    const thin = thinSpectrum({ title: '', dataType: '', xUnits: '', yUnits: '', x: y.map((_v, i) => i), y, peaks: false }, 100);
    expect(thin.length).toBeLessThanOrEqual(200);
    expect(thin.map((point) => point.y)).toEqual(expect.arrayContaining([99, -99]));
  });
});
