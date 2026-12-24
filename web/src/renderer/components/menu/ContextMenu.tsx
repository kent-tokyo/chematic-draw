import React, { useEffect, useState } from 'react';
import { useUIStore } from '../../store/uiStore';
import { useMoleculeStore } from '../../store/moleculeStore';
import { ElementPicker } from '../inspector/ElementPicker';
import * as wasmBridge from '../../wasm/wasmBridge';
import { standardizeInWorker } from '../../lib/standardizeInWorker';
import { BOND_STEREO } from '../../../../../packages/chematic-contract/src/index';
import { alignSelectedAtoms, rotateSelectedAtoms } from '../../lib/selectionTransforms';

export function ContextMenu() {
  const theme = useUIStore((s) => s.theme);
  const language = useUIStore((s) => s.language);
  const contextMenu = useUIStore((s) => s.contextMenu);
  const hideContextMenu = useUIStore((s) => s.hideContextMenu);
  const molecule = useMoleculeStore((s) => s.molecule);
  // What the menu acts on is exactly what was right-clicked — contextMenu's
  // own atomId/bondId, set once per right-click by showContextMenu — not
  // uiStore's Inspector selection ids. Those
  // track "what the Inspector should show," which left-click, keyboard
  // roving-focus, and right-click on an *unrelated* atom/bond can all
  // change without a new right-click ever happening here; branching on them
  // let a stale atom/bond win the menu contents for a bond or empty-canvas
  // right-click.
  const selectedAtom = molecule.atoms.find((a) => a.id === contextMenu?.atomId) ?? null;
  const selectedBond = molecule.bonds.find((b) => b.id === contextMenu?.bondId) ?? null;
  const selectedAtoms = molecule.atoms.filter((atom) => atom.selected);
  const removeAtom = useMoleculeStore((s) => s.removeAtom);
  const removeBond = useMoleculeStore((s) => s.removeBond);
  const updateAtom = useMoleculeStore((s) => s.updateAtom);
  const updateBond = useMoleculeStore((s) => s.updateBond);
  const setMolecule = useMoleculeStore((s) => s.setMolecule);
  const pushUndo = useMoleculeStore((s) => s.pushUndo);
  const [showElementPicker, setShowElementPicker] = useState(false);
  const labels = language === 'ja'
    ? { setElement: '元素を設定…', hideElement: '元素ピッカーを閉じる', chargePlus: '電荷 +1', chargeMinus: '電荷 -1', deleteAtom: '原子を削除', alignHorizontal: '水平に整列', alignVertical: '垂直に整列', rotateClockwise: '90°回転', singleBond: '単結合', doubleBond: '二重結合', tripleBond: '三重結合', aromaticBond: '芳香族結合', wedgeUp: '実線くさび', dashDown: '破線くさび', deleteBond: '結合を削除', cleanLayout: '配置を整理', standardize: '構造を標準化' }
    : language === 'zh'
      ? { setElement: '设置元素…', hideElement: '关闭元素选择器', chargePlus: '电荷 +1', chargeMinus: '电荷 -1', deleteAtom: '删除原子', alignHorizontal: '水平对齐', alignVertical: '垂直对齐', rotateClockwise: '顺时针旋转90°', singleBond: '单键', doubleBond: '双键', tripleBond: '三键', aromaticBond: '芳香键', wedgeUp: '实楔键', dashDown: '虚楔键', deleteBond: '删除键', cleanLayout: '整理布局', standardize: '标准化结构' }
      : { setElement: 'Set Element…', hideElement: 'Hide Element Picker', chargePlus: 'Charge +1', chargeMinus: 'Charge -1', deleteAtom: 'Delete Atom', alignHorizontal: 'Align Horizontally', alignVertical: 'Align Vertically', rotateClockwise: 'Rotate 90°', singleBond: 'Single Bond', doubleBond: 'Double Bond', tripleBond: 'Triple Bond', aromaticBond: 'Aromatic Bond', wedgeUp: 'Wedge Up', dashDown: 'Dash Down', deleteBond: 'Delete Bond', cleanLayout: 'Clean Layout', standardize: 'Standardize' };

  // Close context menu on escape
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        hideContextMenu();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [hideContextMenu]);

  // Close context menu on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const menu = document.getElementById('context-menu');
      if (menu && !menu.contains(e.target as Node)) {
        hideContextMenu();
      }
    };
    if (contextMenu?.visible) {
      document.addEventListener('click', handleClickOutside);
    }
    return () => document.removeEventListener('click', handleClickOutside);
  }, [contextMenu?.visible, hideContextMenu]);

  if (!contextMenu?.visible) return null;

  const bgColor = theme === 'dark' ? '#2f3a47' : '#ffffff';
  const textColor = theme === 'dark' ? '#d8deea' : '#1d2430';
  const hoverBg = theme === 'dark' ? '#3a4a57' : '#f0f0f0';
  const borderColor = theme === 'dark' ? '#3a4a57' : '#e0e0e0';

  const menuItems: Array<{ label: string; action: () => boolean | void }> = [];

  if (selectedAtom) {
    menuItems.push(
      {
        label: showElementPicker ? labels.hideElement : labels.setElement,
        action: () => {
          setShowElementPicker((visible) => !visible);
          return true;
        },
      },
      {
        label: labels.chargePlus,
        action: () => {
          pushUndo();
          updateAtom(selectedAtom.id, { charge: selectedAtom.charge + 1 });
        },
      },
      {
        label: labels.chargeMinus,
        action: () => {
          pushUndo();
          updateAtom(selectedAtom.id, { charge: selectedAtom.charge - 1 });
        },
      },
      { label: '', action: () => {} }, // separator
      ...(selectedAtoms.length > 1 ? [
        { label: labels.alignHorizontal, action: () => { pushUndo(); setMolecule(alignSelectedAtoms(molecule, 'horizontal')); hideContextMenu(); } },
        { label: labels.alignVertical, action: () => { pushUndo(); setMolecule(alignSelectedAtoms(molecule, 'vertical')); hideContextMenu(); } },
        { label: labels.rotateClockwise, action: () => { pushUndo(); setMolecule(rotateSelectedAtoms(molecule)); hideContextMenu(); } },
        { label: '', action: () => {} },
      ] : []),
      {
        label: labels.deleteAtom,
        action: () => {
          pushUndo();
          removeAtom(selectedAtom.id);
          hideContextMenu();
        },
      }
    );
  } else if (selectedBond) {
    menuItems.push(
      { label: labels.singleBond, action: () => { pushUndo(); updateBond(selectedBond.id, { order: 1 }); } },
      { label: labels.doubleBond, action: () => { pushUndo(); updateBond(selectedBond.id, { order: 2 }); } },
      { label: labels.tripleBond, action: () => { pushUndo(); updateBond(selectedBond.id, { order: 3 }); } },
      { label: labels.aromaticBond, action: () => { pushUndo(); updateBond(selectedBond.id, { order: 4 }); } },
      { label: '', action: () => {} }, // separator
      { label: labels.wedgeUp, action: () => { pushUndo(); updateBond(selectedBond.id, { stereo: BOND_STEREO.WedgeUp }); } },
      { label: labels.dashDown, action: () => { pushUndo(); updateBond(selectedBond.id, { stereo: BOND_STEREO.WedgeDown }); } },
      { label: '', action: () => {} }, // separator
      {
        label: labels.deleteBond,
        action: () => {
          pushUndo();
          removeBond(selectedBond.id);
          hideContextMenu();
        },
      }
    );
  } else {
    menuItems.push(
      { label: labels.cleanLayout, action: () => { pushUndo(); setMolecule(wasmBridge.cleanLayout(molecule)); } },
      { label: labels.standardize, action: () => { void standardizeInWorker(molecule); } }
    );
  }

  // Clamp position to avoid going off-screen
  let x = contextMenu.x;
  let y = contextMenu.y;
  const menuWidth = 160;
  // The picker is rendered below the regular menu items and can be taller
  // than the menu itself. Include it when clamping the menu to the viewport.
  const menuHeight = menuItems.length * 32 + (showElementPicker ? 100 : 0);

  if (x + menuWidth > window.innerWidth) {
    x = window.innerWidth - menuWidth - 10;
  }
  if (y + menuHeight > window.innerHeight) {
    y = window.innerHeight - menuHeight - 10;
  }

  return (
    <div
      id="context-menu"
      role="menu"
      aria-label={language === 'ja' ? 'コンテキストメニュー' : language === 'zh' ? '上下文菜单' : 'Context menu'}
      style={{
        position: 'fixed',
        left: `${x}px`,
        top: `${y}px`,
        backgroundColor: bgColor,
        border: `1px solid ${borderColor}`,
        borderRadius: '4px',
        boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
        zIndex: 1000,
        overflow: 'hidden',
      }}
    >
      {menuItems.map((item, idx) => (
        item.label === '' ? (
          <div
            key={idx}
            style={{
              height: '1px',
              backgroundColor: borderColor,
              margin: '4px 0',
            }}
          />
        ) : (
          <button
            key={idx}
            onClick={() => {
              const keepOpen = item.action();
              if (!keepOpen) hideContextMenu();
            }}
            style={{
              display: 'block',
              width: '100%',
              padding: '8px 12px',
              border: 'none',
              backgroundColor: 'transparent',
              color: textColor,
              textAlign: 'left',
              fontSize: '12px',
              cursor: 'pointer',
              transition: 'background-color 0.2s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = hoverBg)}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
          >
            {item.label}
          </button>
        )
      ))}
      {selectedAtom && showElementPicker && (
        <div data-testid="context-element-picker" style={{ padding: '8px', borderTop: `1px solid ${borderColor}` }}>
          <ElementPicker
            currentElement={selectedAtom.element}
            onSelect={(element) => {
              pushUndo();
              updateAtom(selectedAtom.id, { element });
              hideContextMenu();
            }}
            theme={theme}
          />
        </div>
      )}
    </div>
  );
}
