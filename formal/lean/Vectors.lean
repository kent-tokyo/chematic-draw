import Editor

/-!
Runs the model on pseudo-random edit sequences and prints the states, as cases
for `web/src/__tests__/editorModel.test.ts`:

    lake exe vectors > ../../web/src/__tests__/fixtures/editorModel.json
-/
open Editor

abbrev Gen := StateM Nat

def roll (n : Nat) : Gen Nat := do
  let s := ((← get) * 1103515245 + 12345) % 2147483648
  set s
  pure ((s / 65536) % max n 1)

def pick (l : List Nat) : Gen Nat := do pure (l.getD (← roll l.length) 0)

def list (items : List String) : String := "[" ++ ",".intercalate items ++ "]"
def nums (l : List Int) : String := list (l.map toString)

def showAtom (a : Atom) : String := nums [a.id, a.x, a.y, if a.selected then 1 else 0]
def showBond (b : Bond) : String := nums [b.id, b.src, b.dst, b.stereo]

def showState (h : History) : String :=
  "{\"atoms\":" ++ list (h.mol.atoms.map showAtom) ++ ",\"bonds\":" ++ list (h.mol.bonds.map showBond)
    ++ s!",\"undo\":{h.undo.length},\"redo\":{h.redo.length}}"

def op (name : String) (args : List Int) : String :=
  "[\"" ++ name ++ "\"" ++ String.join (args.map (fun a => s!",{a}")) ++ "]"

def changed (h : History) (f : Mol → Mol) : History := h.push.edit f

def toggle (m : Mol) (id : Nat) : Mol :=
  { m with atoms := m.atoms.map (fun a => if a.id == id then { a with selected := !a.selected } else a) }

/-- The centre is a whole number, so the editor's arithmetic is exact too. -/
def exactCentre (m : Mol) : Bool :=
  let atoms := m.selectedAtoms
  atoms.length ≥ 2 && total (atoms.map (·.x)) % atoms.length == 0 && total (atoms.map (·.y)) % atoms.length == 0

/-- One operation, or `none` when the drawing cannot take it now. -/
def step (h : History) : Gen (Option (String × History)) := do
  let ids := h.mol.atomIds
  let kind ← roll 16
  if kind < 4 then
    if ids.length ≥ 6 then return none
    let x : Int := ((← roll 9) : Int) * 60 - 240
    let y : Int := ((← roll 9) : Int) * 60 - 240
    return some (op "addAtom" [x, y], changed h (addAtom · x y))
  else if kind < 7 then
    let a ← pick ids
    let b ← pick ids
    let stereo ← roll 3
    if a == b then return none
    return some (op "addBond" [a, b, stereo], changed h (addBond · a b stereo))
  else if kind == 7 then
    if ids.isEmpty then return none
    let a ← pick ids
    return some (op "removeAtom" [a], changed h (removeAtom · a))
  else if kind == 8 then
    if h.mol.bonds.isEmpty then return none
    let b ← pick h.mol.bondIds
    return some (op "removeBond" [b], changed h (removeBond · b))
  else if kind < 12 then
    if ids.isEmpty then return none
    let a ← pick ids
    return some (op "select" [a], h.edit (toggle · a))
  else if kind == 12 then
    if !exactCentre h.mol then return none
    return some (op "rotate" [], changed h rotateSelected)
  else if kind == 13 then
    if !exactCentre h.mol then return none
    let horizontal := (← roll 2) == 0
    return some (op "flip" [if horizontal then 1 else 0], changed h (flipSelected · horizontal))
  else if kind == 14 then
    return some (op "undo" [], h.undoStep)
  else
    return some (op "redo" [], h.redoStep)

/-- `length` operations, with the state after every eighth and after the last. -/
def runCase (length : Nat) : Gen String := do
  let mut h : History := {}
  let mut ops : List String := []
  let mut states : List String := []
  let mut n := 0
  for _ in [0 : length * 4] do
    if n < length then
      match ← step h with
      | none => pure ()
      | some (name, next) =>
        h := next
        n := n + 1
        ops := name :: ops
        if n % 8 == 0 || n == length then
          states := ("[" ++ toString n ++ "," ++ showState h ++ "]") :: states
  pure ("{\"ops\":" ++ list ops.reverse ++ ",\"states\":" ++ list states.reverse ++ "}")

def main : IO Unit := do
  let cases : Gen (List String) := do
    let mut out : List String := []
    for _ in [0 : 40] do out := (← runCase 40) :: out
    -- Long enough to fill the undo stack.
    out := (← runCase 200) :: out
    pure out.reverse
  IO.println ("[\n" ++ ",\n".intercalate (cases.run' 20261226) ++ "\n]")
