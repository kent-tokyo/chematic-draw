import { useState } from 'react';
import { useMoleculeStore } from '../../store/moleculeStore';

/** Names the selected atoms (SUP) or gives them a data field (DAT), and lists both. */
export function SgroupSection({ language, textColor, labelColor }: { language: string; textColor: string; labelColor: string }) {
  const molecule = useMoleculeStore((state) => state.molecule);
  const addSgroup = useMoleculeStore((state) => state.addSgroup);
  const removeSgroup = useMoleculeStore((state) => state.removeSgroup);
  const pushUndo = useMoleculeStore((state) => state.pushUndo);
  const [name, setName] = useState('');
  const [field, setField] = useState('');
  const [value, setValue] = useState('');
  const ja = language === 'ja';
  const selected = molecule.atoms.filter((atom) => atom.selected).map((atom) => atom.id);
  const groups = molecule.sgroups ?? [];
  if (selected.length === 0 && groups.length === 0) return null;

  const input = (label: string, text: string, set: (next: string) => void) => (
    <input aria-label={label} placeholder={label} value={text} maxLength={64} onChange={(event) => set(event.target.value)} style={{ width: '64px' }} />
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '11px', color: textColor }}>
      <span style={{ color: labelColor }}>{ja ? '略号（SUP）とデータ（DAT）' : 'Superatoms (SUP) and data (DAT)'}</span>
      {selected.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: '4px' }}>
            {input(ja ? '略号' : 'Abbreviation', name, setName)}
            <button type="button" disabled={!name.trim()} onClick={() => { pushUndo(); addSgroup({ type: 'SUP', atoms: selected, label: name.trim() }); setName(''); }}>
              {ja ? '略号を付ける' : 'Add abbreviation'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: '4px' }}>
            {input(ja ? '項目名' : 'Field', field, setField)}
            {input(ja ? '値' : 'Value', value, setValue)}
            <button type="button" disabled={!field.trim() || !value.trim()} onClick={() => { pushUndo(); addSgroup({ type: 'DAT', atoms: selected, field: field.trim(), label: value.trim() }); setValue(''); }}>
              {ja ? 'データを付ける' : 'Add data'}
            </button>
          </div>
        </>
      )}
      {groups.map((group) => {
        const text = group.type === 'DAT' ? `${group.field}: ${group.label}` : group.label;
        return (
          <div key={group.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{`${group.type} [${group.atoms.length} ${ja ? '原子' : 'atoms'}] ${text}`}</span>
            <button type="button" aria-label={`${ja ? '削除' : 'Remove'} ${text}`} onClick={() => { pushUndo(); removeSgroup(group.id); }}>×</button>
          </div>
        );
      })}
    </div>
  );
}
