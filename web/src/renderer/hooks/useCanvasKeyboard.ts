import { mapSelected, selectedPoints } from '../lib/pageObjects';
import { selectedItems } from '../lib/pageObjects';
import { useCallback, useMemo, useState } from 'react';
import { addAtom, addBond, nextAtomId } from '../../../../packages/chematic-contract/src/index';
import { useMoleculeStore } from '../store/moleculeStore';
import { useCanvasStore } from '../store/canvasStore';
import { useUIStore } from '../store/uiStore';
import { sproutBond } from '../lib/drawing';

const ELEMENT_NAMES: Record<string, string> = {
  C: 'Carbon',
  N: 'Nitrogen',
  O: 'Oxygen',
  S: 'Sulfur',
  P: 'Phosphorus',
};

/** Keyboard editing on the focused canvas. */
export function useCanvasKeyboard() {
  const molecule = useMoleculeStore((s) => s.molecule);
  const setStatus = useUIStore((s) => s.setStatus);
  const selectAtom = useMoleculeStore((s) => s.selectAtom);
  const edit = useMoleculeStore((s) => s.edit);
  const setSelectedAtomIdForInspector = useUIStore((s) => s.setSelectedAtomIdForInspector);
  const setSelectedBondIdForInspector = useUIStore((s) => s.setSelectedBondIdForInspector);

  // Keyboard-driven editing (accessibility Phase B2): a mouse click has no
  // keyboard equivalent, so this is a roving-focus model instead — arrow
  // keys move which atom is "selected" (reusing the existing shared
  // `selected` field, so mouse and keyboard users see the same highlight),
  // Shift+element adds a new atom bonded to it, and Enter starts a
  // two-step flow to bond it to a second, existing atom. Scoped to the
  // canvas element's own onKeyDown (not a global window listener like
  // useKeyboard.ts's shortcuts) so it only fires while the canvas itself
  // has DOM focus — Tab still moves focus in/out of the canvas normally,
  // it is deliberately NOT repurposed for atom navigation.
  const [bondFromAtomId, setBondFromAtomId] = useState<number | null>(null);
  const [candidateAtomId, setCandidateAtomId] = useState<number | null>(null);

  const sortedAtomIds = useMemo(() => molecule.atoms.map((a) => a.id).sort((a, b) => a - b), [molecule]);

  const describeAtom = useCallback(
    (id: number): string => {
      const atom = molecule.atoms.find((a) => a.id === id);
      if (!atom) return '';
      const name = ELEMENT_NAMES[atom.element] ?? atom.element;
      const bondCount = molecule.bonds.filter((b) => b.from === id || b.to === id).length;
      return `${name}, bonded to ${bondCount} atom${bondCount === 1 ? '' : 's'}`;
    },
    [molecule]
  );

  const onFocus = useCallback((event: React.FocusEvent<HTMLCanvasElement>) => {
    // Only keyboard focus picks a starting atom. A click or tap decides the
    // selection itself, including selecting nothing.
    if (!event.target.matches(':focus-visible')) return;
    const current = useMoleculeStore.getState().molecule;
    if (current.atoms.some((a) => a.selected) || selectedItems(current).length > 0) return;
    if (sortedAtomIds.length > 0) {
      selectAtom(sortedAtomIds[0], false);
      setSelectedAtomIdForInspector(sortedAtomIds[0]);
      setSelectedBondIdForInspector(null);
      setStatus(`Canvas focused. ${describeAtom(sortedAtomIds[0])}.`);
    } else {
      setStatus('Canvas focused, empty. Press Shift+C, Shift+N, Shift+O, Shift+S, or Shift+P to add an atom.');
    }
  }, [sortedAtomIds, selectAtom, setSelectedAtomIdForInspector, setSelectedBondIdForInspector, setStatus, describeAtom]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLCanvasElement>) => {
      const selectedId = molecule.atoms.find((a) => a.selected)?.id ?? null;
      const isArrow = e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp';
      const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown';

      // Bond mode: kept out of the shared `selected` field (only the
      // candidate atom would end up highlighted, losing track of the
      // anchor atom) — status announcements carry both instead.
      if (bondFromAtomId !== null) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation(); // don't also trigger the global Escape (deselectAll)
          setBondFromAtomId(null);
          setCandidateAtomId(null);
          setStatus('Bond creation cancelled.');
          return;
        }
        if (isArrow) {
          e.preventDefault();
          e.stopPropagation();
          const others = sortedAtomIds.filter((id) => id !== bondFromAtomId);
          if (others.length === 0) return;
          const curIdx = candidateAtomId !== null ? others.indexOf(candidateAtomId) : -1;
          const nextIdx = curIdx === -1 ? 0 : (curIdx + (forward ? 1 : -1) + others.length) % others.length;
          const nextId = others[nextIdx];
          setCandidateAtomId(nextId);
          setStatus(`Bond target: ${describeAtom(nextId)}. Press 1-4 for bond order, Escape to cancel.`);
          return;
        }
        if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
          e.preventDefault();
          e.stopPropagation(); // don't also trigger the global tool-switch for 1-4
          const fromExists = molecule.atoms.some((a) => a.id === bondFromAtomId);
          const toAtom = candidateAtomId !== null ? molecule.atoms.find((a) => a.id === candidateAtomId) : undefined;
          if (fromExists && toAtom) {
            const alreadyBonded = molecule.bonds.some(
              (b) =>
                (b.from === bondFromAtomId && b.to === candidateAtomId) ||
                (b.from === candidateAtomId && b.to === bondFromAtomId)
            );
            if (alreadyBonded) {
              setStatus('These atoms are already bonded.');
            } else {
              edit((current) => addBond(current, { from: bondFromAtomId, to: toAtom.id, order: Number(e.key) }));
              setStatus(`Bonded to ${ELEMENT_NAMES[toAtom.element] ?? toAtom.element}.`);
            }
          } else {
            setStatus('Bond creation cancelled — atom no longer exists.');
          }
          setBondFromAtomId(null);
          setCandidateAtomId(null);
          return;
        }
        return;
      }

      if (e.altKey && isArrow && selectedPoints(molecule).length > 0) {
        e.preventDefault();
        e.stopPropagation();
        const distance = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowRight' ? distance : e.key === 'ArrowLeft' ? -distance : 0;
        const dy = e.key === 'ArrowDown' ? distance : e.key === 'ArrowUp' ? -distance : 0;
        edit((current) => mapSelected(current, (point) => ({ x: point.x + dx, y: point.y + dy })));
        setStatus(`Moved the selection ${distance} unit${distance === 1 ? '' : 's'}.`);
        return;
      }

      // Enter: start bond mode from the currently focused atom.
      // With the pointer on an atom, Enter types its label instead (useKeyboard).
      if (e.key === 'Enter' && selectedId !== null && useCanvasStore.getState().hoverAtomId === null) {
        const others = sortedAtomIds.filter((id) => id !== selectedId);
        if (others.length === 0) {
          setStatus('No other atoms to bond to.');
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        setBondFromAtomId(selectedId);
        setCandidateAtomId(null);
        setStatus(`Bond mode from ${describeAtom(selectedId)}. Arrow keys choose a target, 1-4 sets bond order, Escape cancels.`);
        return;
      }

      // Roving atom focus.
      if (isArrow && sortedAtomIds.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        const curIdx = selectedId !== null ? sortedAtomIds.indexOf(selectedId) : -1;
        const nextIdx = curIdx === -1 ? 0 : (curIdx + (forward ? 1 : -1) + sortedAtomIds.length) % sortedAtomIds.length;
        const nextId = sortedAtomIds[nextIdx];
        selectAtom(nextId, false);
        setSelectedAtomIdForInspector(nextId);
        setSelectedBondIdForInspector(null);
        setStatus(describeAtom(nextId));
        return;
      }

      // Shift+element: add a new atom, single-bonded to the focused one
      // (auto-positioned away from its existing bonds). Existing bare
      // letter-key tool-switching (useKeyboard.ts) is unaffected — its
      // lookup is case-sensitive on the lowercase key, so it never matches
      // Shift+letter's uppercase e.key.
      if (e.shiftKey) {
        const element = ELEMENT_NAMES[e.key.toUpperCase()] ? e.key.toUpperCase() : null;
        if (element) {
          e.preventDefault();
          e.stopPropagation();
          if (selectedId !== null) {
            const added = sproutBond(molecule, selectedId, { order: 1, stereo: 0 }, element);
            edit(() => added.molecule);
            selectAtom(added.atomId, false);
            setSelectedAtomIdForInspector(added.atomId);
            setSelectedBondIdForInspector(null);
            setStatus(`Added ${ELEMENT_NAMES[element]}, bonded to 1 atom.`);
          } else {
            const newId = nextAtomId(molecule);
            edit((current) => addAtom(current, { id: newId, element, x: 0, y: 0 }));
            selectAtom(newId, false);
            setSelectedAtomIdForInspector(newId);
            setSelectedBondIdForInspector(null);
            setStatus(`Added ${ELEMENT_NAMES[element]}.`);
          }
        }
      }
    },
    [molecule, sortedAtomIds, bondFromAtomId, candidateAtomId, edit, selectAtom, setSelectedAtomIdForInspector, setSelectedBondIdForInspector, setStatus, describeAtom]
  );

  return { onKeyDown, onFocus };
}
