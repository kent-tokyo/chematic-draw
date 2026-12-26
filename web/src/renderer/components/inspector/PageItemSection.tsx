import { useRef } from 'react';
import { ORBITAL_TYPES, updateDrawingItem, type DrawingChanges, type DrawingShape, type DrawingText } from '../../../../../packages/chematic-contract/src/index';
import { isShape, PAGE_TEXT_SIZE, selectedItems } from '../../lib/pageObjects';
import { FACE, setRunValue, toggleStyle } from '../../lib/textRuns';
import { useMoleculeStore } from '../../store/moleculeStore';
import { useUIStore } from '../../store/uiStore';
import { HighlightPicker } from './HighlightPicker';
import { inspectorColors } from './inspectorColors';

const WORDS = {
  en: { text: 'Text', hint: 'Select characters to format only those.', size: 'Size', line: 'Line', plain: 'Plain', bold: 'Bold', dashed: 'Dashed', wavy: 'Wavy', fill: 'Fill', none: 'None', filled: 'Filled', shaded: 'Shaded', shadow: 'Shadow', orbital: 'Orbital', shape: 'Shape' },
  ja: { text: '文字', hint: '一部の文字を選択すると、そこだけに書式が付きます。', size: '大きさ', line: '線', plain: '標準', bold: '太線', dashed: '破線', wavy: '波線', fill: '塗り', none: 'なし', filled: '塗りつぶし', shaded: '薄塗り', shadow: '影', orbital: '軌道', shape: '図形' },
  zh: { text: '文字', hint: '选中部分字符可只设置它们的格式。', size: '大小', line: '线型', plain: '默认', bold: '粗线', dashed: '虚线', wavy: '波浪线', fill: '填充', none: '无', filled: '实心', shaded: '浅色', shadow: '阴影', orbital: '轨道', shape: '图形' },
};

const STYLES: Array<[keyof typeof FACE, string, string]> = [['bold', 'B', 'Bold'], ['italic', 'I', 'Italic'], ['underline', 'U', 'Underline'], ['sub', 'x₂', 'Subscript'], ['sup', 'x²', 'Superscript']];

/** Formatting of the selected page text, or the look of the selected shape. */
export function PageItemSection() {
  const molecule = useMoleculeStore((s) => s.molecule);
  const edit = useMoleculeStore((s) => s.edit);
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const field = useRef<HTMLTextAreaElement>(null);
  const item = selectedItems(molecule)[0];
  if (!item || !('text' in item || isShape(item))) return null;

  const words = WORDS[language as keyof typeof WORDS] ?? WORDS.en;
  const { textColor, labelColor, inputBg, inputBorder } = inspectorColors(theme);
  const change = (changes: DrawingChanges) => edit((current) => updateDrawingItem(current, item.id, changes));
  const input = { padding: '4px', border: `1px solid ${inputBorder}`, borderRadius: '3px', backgroundColor: inputBg, color: textColor, fontSize: '11px' };
  const label = { display: 'flex', flexDirection: 'column' as const, gap: '4px', fontSize: '11px', color: labelColor };

  if ('text' in item) {
    const text = item as DrawingText;
    const range = (): [number, number] => [field.current?.selectionStart ?? 0, field.current?.selectionEnd ?? 0];
    return (
      <div data-testid="page-text-format" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <label style={label}>{words.text}
          <textarea ref={field} key={text.id} readOnly rows={2} value={text.text} style={input} />
        </label>
        <div style={{ fontSize: '10px', color: labelColor }}>{words.hint}</div>
        <div style={{ display: 'flex', gap: '4px' }}>
          {STYLES.map(([style, glyph, name]) => (
            <button key={style} type="button" aria-label={name} title={name} onClick={() => change({ runs: toggleStyle(text, ...range(), style) })} style={{ ...input, width: '30px', cursor: 'pointer' }}>{glyph}</button>
          ))}
        </div>
        <label style={label}>{words.size}
          <input type="number" min={4} max={96} value={text.runs?.[0]?.size ?? PAGE_TEXT_SIZE} onChange={(e) => { const size = Number(e.target.value); if (size >= 4 && size <= 96) change({ runs: setRunValue(text, ...range(), 'size', size) }); }} style={input} />
        </label>
        <HighlightPicker color={text.runs?.[0]?.color} onPick={(color) => change({ runs: setRunValue(text, ...range(), 'color', color) })} />
      </div>
    );
  }

  const shape = item as DrawingShape;
  const closed = shape.kind === 'rectangle' || shape.kind === 'ellipse';
  return (
    <div data-testid="page-shape-format" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <strong style={{ fontSize: '12px', color: textColor }}>{words.shape}</strong>
      {shape.kind !== 'orbital' && (
        <label style={label}>{words.line}
          <select value={shape.line ?? ''} onChange={(e) => change({ line: (e.target.value || undefined) as DrawingShape['line'] })} style={input}>
            {(['', 'bold', 'dashed', 'wavy'] as const).map((value) => <option key={value} value={value}>{words[value || 'plain']}</option>)}
          </select>
        </label>
      )}
      {shape.kind === 'orbital' && (
        <label style={label}>{words.orbital}
          <select value={shape.orbital ?? 's'} onChange={(e) => change({ orbital: e.target.value as DrawingShape['orbital'] })} style={input}>
            {ORBITAL_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      )}
      {(closed || shape.kind === 'orbital') && (
        <label style={label}>{words.fill}
          <select value={shape.fill ?? ''} onChange={(e) => change({ fill: (e.target.value || undefined) as DrawingShape['fill'] })} style={input}>
            {(['', 'shaded', 'filled'] as const).map((value) => <option key={value} value={value}>{words[value || 'none']}</option>)}
          </select>
        </label>
      )}
      {closed && (
        <label style={{ ...label, flexDirection: 'row' }}>
          <input type="checkbox" checked={!!shape.shadow} onChange={(e) => change({ shadow: e.target.checked || undefined })} />{words.shadow}
        </label>
      )}
      <HighlightPicker color={shape.color} onPick={(color) => change({ color })} />
    </div>
  );
}
