import { HighlightPicker } from './HighlightPicker';
import React from 'react';
import { ElementPicker } from './ElementPicker';
import { useUIStore } from '../../store/uiStore';
import { AtomDto } from '../../store/types';
import { inspectorColors } from './inspectorColors';

interface AtomPropertiesProps {
  atom: AtomDto;
  onUpdate: <K extends keyof AtomDto>(key: K, value: AtomDto[K]) => void;
}

export function AtomProperties({ atom, onUpdate }: AtomPropertiesProps) {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const { textColor, labelColor, inputBg, inputBorder } = inspectorColors(theme);

  return (
    <>
      <div>
        <label style={{ fontSize: '11px', color: labelColor }}>{language === 'ja' ? '元素' : 'Element'}</label>
        <ElementPicker
          currentElement={atom.element}
          onSelect={(el) => onUpdate('element', el)}
          theme={theme}
        />
      </div>

      <div>
        <label style={{ fontSize: '11px', color: labelColor, display: 'block', marginBottom: '6px' }}>
          {language === 'ja' ? '電荷' : 'Charge'}
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '4px' }}>
          {[-2, -1, 0, 1, 2].map((ch) => (
            <button
              key={ch}
              onClick={() => onUpdate('charge', ch)}
              style={{
                padding: '6px',
                border: `1px solid ${inputBorder}`,
                borderRadius: '3px',
                backgroundColor: (atom.charge ?? 0) === ch ? '#4d8dff' : inputBg,
                color: (atom.charge ?? 0) === ch ? 'white' : textColor,
                fontSize: '11px',
                fontWeight: '600',
                cursor: 'pointer',
              }}
            >
              {ch > 0 ? `+${ch}` : ch}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label style={{ fontSize: '11px', color: labelColor, display: 'block', marginBottom: '6px' }}>
          {language === 'ja' ? '同位体（質量数）' : 'Isotope (mass number)'}
        </label>
        <input
          type="number"
          min="1"
          placeholder={language === 'ja' ? '天然存在比' : 'natural abundance'}
          value={atom.isotope ?? ''}
          onChange={(e) =>
            onUpdate('isotope', e.target.value ? parseInt(e.target.value, 10) : undefined)
          }
          style={{
            width: '100%',
            padding: '6px',
            border: `1px solid ${inputBorder}`,
            borderRadius: '3px',
            backgroundColor: inputBg,
            color: textColor,
            fontSize: '11px',
            boxSizing: 'border-box',
          }}
        />
      </div>

      <div>
        <label htmlFor="atom-map-number" style={{ fontSize: '11px', color: labelColor, display: 'block', marginBottom: '6px' }}>
          {language === 'ja' ? '原子マップ番号' : 'Atom map number'}
        </label>
        <input
          id="atom-map-number"
          data-testid="atom-map-number"
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          aria-describedby="atom-map-help"
          value={atom.atom_map || ''}
          onChange={(e) => {
            const value = e.target.value;
            if (value === '') {
              onUpdate('atom_map', 0);
              return;
            }
            const parsed = Number(value);
            if (Number.isSafeInteger(parsed) && parsed >= 0) onUpdate('atom_map', parsed);
          }}
          style={{
            width: '100%',
            padding: '6px',
            border: `1px solid ${inputBorder}`,
            borderRadius: '3px',
            backgroundColor: inputBg,
            color: textColor,
            fontSize: '11px',
            boxSizing: 'border-box',
          }}
        />
        <div id="atom-map-help" style={{ fontSize: '9px', color: labelColor, marginTop: '4px' }}>
          {language === 'ja' ? '反応の対応原子を同じ番号で指定します。0は未指定です。' : 'Use the same number to identify an atom across a reaction; 0 means unspecified.'}
        </div>
      </div>

      <HighlightPicker color={atom.color} onPick={(color) => onUpdate('color', color)} />

      <div style={{ fontSize: '10px', color: labelColor, padding: '8px', backgroundColor: theme === 'dark' ? '#2f3a47' : '#f3f5f8', borderRadius: '3px' }}>
        <strong>{language === 'ja' ? '原子ID:' : 'Atom ID:'}</strong> {atom.id}
        <br />
        <strong>{language === 'ja' ? '位置:' : 'Position:'}</strong> ({atom.x.toFixed(1)}, {atom.y.toFixed(1)})
      </div>
    </>
  );
}
