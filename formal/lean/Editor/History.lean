import Editor.Edits

/-!
# Undo and redo

`pushUndo` is called before an edit; the stack holds at most 64 entries.
-/
namespace Editor

structure History where
  mol : Mol := {}
  undo : List Mol := []
  redo : List Mol := []
  deriving Repr, DecidableEq, Inhabited

def limit : Nat := 64

/-- `[...undo, mol].slice(-64)` -/
def History.push (h : History) : History :=
  let stack := h.undo ++ [h.mol]
  { h with undo := stack.drop (stack.length - limit), redo := [] }

def History.edit (h : History) (f : Mol → Mol) : History := { h with mol := f h.mol }

def History.undoStep (h : History) : History :=
  match h.undo.getLast? with
  | none => h
  | some prev => { mol := prev, undo := h.undo.dropLast, redo := h.mol :: h.redo }

def History.redoStep (h : History) : History :=
  match h.redo with
  | [] => h
  | next :: rest => { mol := next, undo := h.undo ++ [h.mol], redo := rest }

theorem push_last (h : History) : h.push.undo.getLast? = some h.mol := by
  have hlt : (h.undo ++ [h.mol]).length - limit < (h.undo ++ [h.mol]).length := by
    simp only [List.length_append, List.length_singleton, limit]; omega
  simp only [History.push, List.getLast?_drop]
  rw [if_neg (by omega)]
  simp

/-- Undoing an edit brings back the molecule from before it. -/
theorem undo_edit (h : History) (f : Mol → Mol) : (h.push.edit f).undoStep.mol = h.mol := by
  have : (h.push.edit f).undo.getLast? = some h.mol := push_last h
  simp [History.undoStep, this]

/-- Redo after undo returns to where undo started. -/
theorem redo_undo (h : History) (ne : h.undo ≠ []) : h.undoStep.redoStep = h := by
  have last := List.getLast?_eq_some_getLast ne
  simp only [History.undoStep, last, History.redoStep]
  rw [List.dropLast_concat_getLast ne]

theorem push_bounded (h : History) : h.push.undo.length ≤ limit := by
  simp only [History.push, List.length_drop]; omega

/-- Every molecule the history can reach is well formed. -/
def History.AllWF (h : History) : Prop := WF h.mol ∧ (∀ m ∈ h.undo, WF m) ∧ (∀ m ∈ h.redo, WF m)

theorem push_wf {h : History} (w : h.AllWF) : h.push.AllWF := by
  obtain ⟨c, u, _⟩ := w
  refine ⟨c, ?_, by simp [History.push]⟩
  intro m hm
  rcases List.mem_append.mp (List.mem_of_mem_drop hm) with hm | hm
  · exact u m hm
  · rw [List.mem_singleton.mp hm]; exact c

theorem edit_wf {h : History} (w : h.AllWF) {f : Mol → Mol} (hf : WF (f h.mol)) : (h.edit f).AllWF :=
  ⟨hf, w.2.1, w.2.2⟩

theorem undoStep_wf {h : History} (w : h.AllWF) : h.undoStep.AllWF := by
  unfold History.undoStep
  split
  · exact w
  · rename_i prev last
    obtain ⟨c, u, r⟩ := w
    refine ⟨u _ (List.mem_of_getLast? last), fun m hm => u m (List.dropLast_subset _ hm), ?_⟩
    intro m hm
    rcases List.mem_cons.mp hm with rfl | hm
    · exact c
    · exact r m hm

theorem redoStep_wf {h : History} (w : h.AllWF) : h.redoStep.AllWF := by
  unfold History.redoStep
  split
  · exact w
  · rename_i next rest eq
    obtain ⟨c, u, r⟩ := w
    refine ⟨r _ (by simp [eq]), ?_, fun m hm => r m (by simp [eq, hm])⟩
    intro m hm
    rcases List.mem_append.mp hm with hm | hm
    · exact u m hm
    · rw [List.mem_singleton.mp hm]; exact c

end Editor
