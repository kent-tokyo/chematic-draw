"""Judge each tool's open and save with RDKit, by the same criteria.

usage: judge.py FIXTURES OUT1 [OUT2 ...]   (details per file: cdxml-comparison.json)
"""
import sys, pathlib, json, zlib
from collections import Counter
from rdkit import Chem, RDLogger
RDLogger.DisableLog('rdApp.*')
fx=pathlib.Path(sys.argv[1])
def component(m,rewedge):
    m=Chem.RWMol(m)
    lists={a.GetIdx():a.DescribeQuery() for a in m.GetAtoms() if a.HasQuery() and a.GetAtomicNum() and ("AtomOr" in a.DescribeQuery() or "!= val" in a.DescribeQuery())}
    for i in lists: m.ReplaceAtom(i,Chem.Atom(0))   # element list: not the one element RDKit shows for it
    for a in m.GetAtoms():
        if a.GetIdx() in lists: a.SetIsotope(zlib.crc32(lists[a.GetIdx()].encode())%999+1); continue
        a.SetAtomMapNum(0)                          # RDKit turns reaction maps and R numbers into maps
        if a.GetAtomicNum()==0: a.SetIsotope(0)
        # "No hydrogens stated" is read as a radical or as an implicit-H atom depending on the reader: same atom here.
        if a.GetNoImplicit() and a.GetNumExplicitHs()==0: a.SetNoImplicit(False)
        a.SetNumRadicalElectrons(0)
    # One odd valence must not hide the rest of the page, so each component is judged alone.
    try:
        t=Chem.Mol(m); Chem.SanitizeMol(t); m=t; ok=True
    except Exception: m=Chem.Mol(m); m.UpdatePropertyCache(strict=False); Chem.FastFindRings(m); ok=False
    # Stereo from the drawn wedges, the same way for every file.
    if rewedge and m.GetNumConformers():
        Chem.ReapplyMolBlockWedging(m)
        Chem.AssignChiralTypesFromBondDirs(m,replaceExistingTags=True)
        Chem.DetectBondStereochemistry(m)
    if ok: m=Chem.RemoveHs(m)
    Chem.AssignStereochemistry(m,cleanIt=True,force=True)
    return Chem.MolToSmiles(m)
def flat(smi):
    m=Chem.MolFromSmiles(smi,sanitize=False); Chem.RemoveStereochemistry(m); return Chem.MolToSmiles(m)
def comps(mols): return [f for m in mols if m for f in Chem.GetMolFrags(m,asMols=True,sanitizeFrags=False)]
def key(read):
    """Sanitized components, plus the ones RDKit could only read unsanitized."""
    try: good=[component(c,False) for c in comps(read(True))]
    except Exception: good=[]
    raw=[component(c,True) for c in comps(read(False))]
    left=Counter(flat(x) for x in good)
    for x in raw:
        if left[flat(x)]: left[flat(x)]-=1
        else: good.append(x)
    good=[x for x in good if x!='*'] or good    # RDKit adds a lone * for an unattached group
    return ' . '.join(sorted(good)) or None
def cdxml(p):
    t=p.read_text(errors='replace')
    try: return key(lambda s: Chem.MolsFromCDXML(t,sanitize=s,removeHs=s))
    except Exception: return None
def mol(p):
    if not p.exists(): return None
    try: return key(lambda s: [Chem.MolFromMolBlock(p.read_text(),sanitize=s,removeHs=s)])
    except Exception: return None
if __name__=='__main__':
    res={}
    for o in sys.argv[2:]:
        o=pathlib.Path(o); r={}
        for f in sorted(fx.glob('*.cdxml')):
            n=f.stem; op=(o/f'{n}.open').exists(); a,b=mol(o/f'{n}.mol1'),mol(o/f'{n}.mol2')
            s=o/f'{n}.saved.cdxml'; ro=cdxml(f); rs=cdxml(s) if s.exists() else None
            r[n]=dict(open=op,self=op and a is not None and a==b,ext=op and ro is not None and ro==rs,a=a,b=b,ro=ro,rs=rs)
        res[o.name]=r
        print(o.name, *(f'{k} {sum(x[k] for x in r.values())}/{len(r)}' for k in ('open','self','ext')))
    json.dump(res,open('cdxml-comparison.json','w'),indent=1)
