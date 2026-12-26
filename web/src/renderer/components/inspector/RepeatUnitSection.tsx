import { useState } from 'react';
import { addSru, removeSru } from '../../../../../packages/chematic-contract/src/index';
import { useMoleculeStore } from '../../store/moleculeStore';

/** Puts polymer brackets around the selected atoms, and lists the units. */
export function RepeatUnitSection({ language, textColor, labelColor }: { language: string; textColor: string; labelColor: string }) {
  const molecule = useMoleculeStore((state) => state.molecule);
  const edit = useMoleculeStore((state) => state.edit);
  const [label, setLabel] = useState('n');
  const ja = language === 'ja';
  const selected = molecule.atoms.filter((atom) => atom.selected).map((atom) => atom.id);
  const units = molecule.sru ?? [];
  if (selected.length === 0 && units.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '11px', color: textColor }}>
      <span style={{ color: labelColor }}>{ja ? '繰り返し単位' : 'Repeating units'}</span>
      {selected.length > 0 && (
        <div style={{ display: 'flex', gap: '4px' }}>
          <input aria-label={ja ? '繰り返し数の表記' : 'Repeat label'} value={label} maxLength={64} onChange={(event) => setLabel(event.target.value)} style={{ width: '64px' }} />
          <button type="button" onClick={() => edit((current) => addSru(current, selected, label.trim() || 'n'))}>
            {ja ? '選択した原子を括弧で囲む' : 'Bracket selected atoms'}
          </button>
        </div>
      )}
      {units.map((unit) => (
        <div key={unit.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{`[${unit.atoms.length} ${ja ? '原子' : 'atoms'}] ${unit.label}`}</span>
          <button type="button" aria-label={`${ja ? '括弧を削除' : 'Remove brackets'} ${unit.label}`} onClick={() => edit((current) => removeSru(current, unit.id))}>×</button>
        </div>
      ))}
    </div>
  );
}
