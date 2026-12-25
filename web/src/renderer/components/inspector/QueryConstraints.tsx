import React from 'react';
import { AppLanguage } from '../../store/uiStore';
import type { QueryAtomConstraint, QueryBondOrder, QueryDocument } from '../../lib/queryDocument';

interface QueryConstraintsProps {
  draft: QueryDocument;
  language: AppLanguage;
  textColor: string;
  labelColor: string;
  onAtomChange: (id: number, patch: Partial<QueryAtomConstraint>) => void;
  onBondChange: (id: number, order: QueryBondOrder) => void;
}

/** The inputs for what each query atom and bond may match. */
export function QueryConstraints({ draft, language, textColor, labelColor, onAtomChange: updateQueryAtom, onBondChange: updateQueryBond }: QueryConstraintsProps) {
  return (
    <div style={{ marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '5px' }}>
      {draft.atoms.map((atom) => {
        const selectedElement = atom.constraint.wildcard ? '*' : atom.constraint.elements?.length === 1 ? atom.constraint.elements[0] : '';
        const selectedAromaticity = atom.constraint.aromatic === undefined ? '' : atom.constraint.aromatic ? 'aromatic' : 'aliphatic';
        const selectedRing = atom.constraint.ring === undefined ? '' : atom.constraint.ring ? 'ring' : 'non-ring';
        return <div key={atom.id} data-testid={`query-atom-constraint-${atom.id}`} style={{ display: 'grid', gridTemplateColumns: 'auto minmax(76px, 1fr) repeat(5, minmax(52px, 0.7fr))', gap: '4px', alignItems: 'center', fontSize: '9px', color: textColor }}>
          <span>{language === 'ja' ? `原子 ${atom.id}` : `Atom ${atom.id}`}</span>
          <select aria-label={`Query atom ${atom.id} element`} value={selectedElement} onChange={(event) => {
            const value = event.target.value;
            updateQueryAtom(atom.id, value === '*' ? { elements: undefined, wildcard: true } : { elements: [value], wildcard: false });
          }}>
            <option value="">{language === 'ja' ? '複数/未指定' : 'Multiple/unspecified'}</option>
            {['C', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'I', '*'].map((element) => <option key={element} value={element}>{element === '*' ? 'Any (*)' : element}</option>)}
          </select>
          <input aria-label={`Query atom ${atom.id} charge`} type="number" step="1" placeholder="charge" value={atom.constraint.charge ?? ''} onChange={(event) => updateQueryAtom(atom.id, { charge: event.target.value === '' ? undefined : Number(event.target.value) })} />
          <input aria-label={`Query atom ${atom.id} hydrogens`} type="number" min="0" step="1" placeholder="H" value={atom.constraint.hydrogens ?? ''} onChange={(event) => updateQueryAtom(atom.id, { hydrogens: event.target.value === '' ? undefined : Number(event.target.value) })} />
          <input aria-label={`Query atom ${atom.id} valence`} type="number" min="0" step="1" placeholder="valence" value={atom.constraint.valence ?? ''} onChange={(event) => updateQueryAtom(atom.id, { valence: event.target.value === '' ? undefined : Number(event.target.value) })} />
          <select aria-label={`Query atom ${atom.id} aromaticity`} value={selectedAromaticity} onChange={(event) => updateQueryAtom(atom.id, { aromatic: event.target.value === '' ? undefined : event.target.value === 'aromatic' })}>
            <option value="">Aromaticity</option><option value="aromatic">Aromatic</option><option value="aliphatic">Aliphatic</option>
          </select>
          <select aria-label={`Query atom ${atom.id} ring`} value={selectedRing} onChange={(event) => updateQueryAtom(atom.id, { ring: event.target.value === '' ? undefined : event.target.value === 'ring' })}>
            <option value="">Ring</option><option value="ring">In ring</option><option value="non-ring">Not in ring</option>
          </select>
        </div>;
      })}
      {draft.bonds.map((bond) => <label key={bond.id} style={{ display: 'flex', gap: '5px', alignItems: 'center', fontSize: '9px', color: textColor }}>
        {language === 'ja' ? `結合 ${bond.id} (${bond.from}–${bond.to})` : `Bond ${bond.id} (${bond.from}–${bond.to})`}
        <select aria-label={`Query bond ${bond.id} order`} value={bond.constraint.order} onChange={(event) => updateQueryBond(bond.id, event.target.value as QueryBondOrder)}>
          {(['single', 'double', 'triple', 'aromatic', 'any', 'single-or-aromatic', 'single-or-double'] as QueryBondOrder[]).map((order) => <option key={order} value={order}>{order}</option>)}
        </select>
      </label>)}
      {draft.atoms.length === 0 && <span style={{ fontSize: '9px', color: labelColor }}>{language === 'ja' ? '原子がありません' : 'No query atoms'}</span>}
    </div>
  );
}
