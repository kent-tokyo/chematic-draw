import Editor.Model

/-!
# Edits keep the molecule well formed

Atom ids are distinct, bond ids are distinct, every bond joins two different
atoms that exist, and no two bonds join the same pair.
-/
namespace Editor

structure WF (m : Mol) : Prop where
  atoms : m.atomIds.Nodup
  bonds : m.bondIds.Nodup
  ends : ∀ b ∈ m.bonds, b.src ∈ m.atomIds ∧ b.dst ∈ m.atomIds ∧ b.src ≠ b.dst
  pairs : m.bonds.Pairwise (fun a b => a.joins b.src b.dst = false)

theorem empty_wf : WF {} :=
  ⟨by simp [Mol.atomIds], by simp [Mol.bondIds], by simp, by simp⟩

theorem le_foldr_max {l : List Nat} {n : Nat} (h : n ∈ l) : n ≤ l.foldr max 0 := by
  induction l with
  | nil => cases h
  | cons a t ih =>
    rcases List.mem_cons.mp h with rfl | h
    · simp only [List.foldr_cons]; omega
    · have := ih h; simp only [List.foldr_cons]; omega

/-- A new id is never one that is in use. -/
theorem nextId_not_mem (l : List Nat) : nextId l ∉ l := by
  intro h
  have := le_foldr_max h
  unfold nextId at this
  omega

theorem nodup_snoc {l : List Nat} {n : Nat} (h : l.Nodup) (hn : n ∉ l) : (l ++ [n]).Nodup := by
  rw [List.nodup_append]
  refine ⟨h, by simp, ?_⟩
  intro a ha b hb
  simp only [List.mem_singleton] at hb
  subst hb
  intro e; subst e; exact hn ha

theorem addAtom_wf {m : Mol} (h : WF m) (x y : Int) : WF (addAtom m x y) := by
  have ids : (addAtom m x y).atomIds = m.atomIds ++ [nextId m.atomIds] := by
    simp [addAtom, Mol.atomIds]
  refine ⟨?_, h.bonds, ?_, h.pairs⟩
  · rw [ids]; exact nodup_snoc h.atoms (nextId_not_mem _)
  · intro b hb
    obtain ⟨h1, h2, h3⟩ := h.ends b hb
    rw [ids]
    exact ⟨List.mem_append_left _ h1, List.mem_append_left _ h2, h3⟩

theorem removeAtom_wf {m : Mol} (h : WF m) (id : Nat) : WF (removeAtom m id) := by
  refine ⟨?_, ?_, ?_, ?_⟩
  · exact h.atoms.sublist (List.filter_sublist.map _)
  · exact h.bonds.sublist (List.filter_sublist.map _)
  · intro b hb
    simp only [removeAtom, List.mem_filter, Bool.and_eq_true, bne_iff_ne] at hb
    obtain ⟨hm, hs, hd⟩ := hb
    obtain ⟨h1, h2, h3⟩ := h.ends b hm
    have keep : ∀ n, n ∈ m.atomIds → n ≠ id → n ∈ (removeAtom m id).atomIds := by
      intro n hn hne
      simp only [Mol.atomIds, List.mem_map] at hn ⊢
      obtain ⟨a, ha, rfl⟩ := hn
      exact ⟨a, by simp [removeAtom, ha, hne], rfl⟩
    exact ⟨keep _ h1 hs, keep _ h2 hd, h3⟩
  · exact h.pairs.sublist List.filter_sublist

/-- The canvas only bonds two different atoms that it hit. -/
theorem addBond_wf {m : Mol} (h : WF m) {src dst stereo : Nat}
    (hs : src ∈ m.atomIds) (hd : dst ∈ m.atomIds) (ne : src ≠ dst) :
    WF (addBond m src dst stereo) := by
  unfold addBond
  split
  · exact h
  · rename_i hex
    have ids : (m.bonds ++ [{ id := nextId m.bondIds, src, dst, stereo : Bond }]).map (·.id)
        = m.bondIds ++ [nextId m.bondIds] := by simp [Mol.bondIds]
    refine ⟨h.atoms, ?_, ?_, ?_⟩
    · show (List.map _ _).Nodup
      rw [ids]; exact nodup_snoc h.bonds (nextId_not_mem _)
    · intro b hb
      rcases List.mem_append.mp hb with hb | hb
      · exact h.ends b hb
      · simp only [List.mem_singleton] at hb
        subst hb; exact ⟨hs, hd, ne⟩
    · show List.Pairwise _ (_ ++ _)
      rw [List.pairwise_append]
      refine ⟨h.pairs, by simp, ?_⟩
      intro a ha b hb
      simp only [List.mem_singleton] at hb
      subst hb
      simp only [List.any_eq_true, not_exists, not_and, Bool.not_eq_true] at hex
      exact hex a ha

theorem removeBond_wf {m : Mol} (h : WF m) (id : Nat) : WF (removeBond m id) := by
  refine ⟨h.atoms, ?_, ?_, ?_⟩
  · exact h.bonds.sublist (List.filter_sublist.map _)
  · intro b hb
    exact h.ends b (List.mem_filter.mp hb).1
  · exact h.pairs.sublist List.filter_sublist

theorem onSelected_ids (m : Mol) (f : Atom → Atom) (hf : ∀ a, (f a).id = a.id) :
    (onSelected m f).map (·.id) = m.atomIds := by
  simp only [onSelected, Mol.atomIds, List.map_map]
  apply List.map_congr_left
  intro a _
  simp only [Function.comp]
  split <;> simp [hf]

theorem rotateSelected_wf {m : Mol} (h : WF m) : WF (rotateSelected m) := by
  unfold rotateSelected
  split
  · exact h
  · have ids := onSelected_ids m (rotateAbout m.centre) (fun _ => rfl)
    refine ⟨?_, h.bonds, ?_, h.pairs⟩
    · show (List.map _ _).Nodup
      rw [ids]; exact h.atoms
    · intro b hb
      show _ ∈ List.map _ _ ∧ _ ∈ List.map _ _ ∧ _
      rw [ids]; exact h.ends b hb

theorem flipBond_keeps (m : Mol) (b : Bond) :
    (flipBond m b).id = b.id ∧ (flipBond m b).src = b.src ∧ (flipBond m b).dst = b.dst := by
  unfold flipBond; split <;> exact ⟨rfl, rfl, rfl⟩

theorem flipSelected_wf {m : Mol} (h : WF m) (horizontal : Bool) : WF (flipSelected m horizontal) := by
  unfold flipSelected
  split
  · exact h
  · have hf : ∀ a, ((if horizontal then flipXAbout m.centre.1 else flipYAbout m.centre.2) a).id = a.id := by
      intro a; cases horizontal <;> rfl
    have ids := onSelected_ids m _ hf
    refine ⟨?_, ?_, ?_, ?_⟩
    · show (List.map _ _).Nodup
      rw [ids]; exact h.atoms
    · show (List.map _ (List.map _ _)).Nodup
      have : (m.bonds.map (flipBond m)).map (·.id) = m.bondIds := by
        simp only [List.map_map, Mol.bondIds]
        apply List.map_congr_left
        intro b _; exact (flipBond_keeps m b).1
      rw [this]; exact h.bonds
    · intro b hb
      obtain ⟨c, hc, rfl⟩ := List.mem_map.mp hb
      obtain ⟨_, hs, hd⟩ := flipBond_keeps m c
      show _ ∈ List.map _ _ ∧ _ ∈ List.map _ _ ∧ _
      rw [ids, hs, hd]; exact h.ends c hc
    · show List.Pairwise _ (List.map _ _)
      rw [List.pairwise_map]
      refine h.pairs.imp ?_
      intro a b hab
      obtain ⟨_, as, ad⟩ := flipBond_keeps m a
      obtain ⟨_, bs, bd⟩ := flipBond_keeps m b
      simp only [Bond.joins, as, ad, bs, bd]
      exact hab

end Editor
