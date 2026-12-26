/-!
# The editing operations

A model of the structural edits in `packages/chematic-contract/src/edits.ts` and `history.ts`,
and of rotating and flipping a selection in
`web/src/renderer/lib/selectionTransforms.ts`. Element, charge and labels are
left out: these operations do not read them. Coordinates are integers.

The model is kept close to the TypeScript; `Vectors.lean` runs it to produce
cases that the TypeScript must reproduce.
-/
namespace Editor

structure Atom where
  id : Nat
  x : Int
  y : Int
  selected : Bool := false
  deriving Repr, DecidableEq, Inhabited

structure Bond where
  id : Nat
  src : Nat
  dst : Nat
  stereo : Nat := 0
  deriving Repr, DecidableEq, Inhabited

structure Mol where
  atoms : List Atom := []
  bonds : List Bond := []
  deriving Repr, DecidableEq, Inhabited

def Mol.atomIds (m : Mol) : List Nat := m.atoms.map (·.id)
def Mol.bondIds (m : Mol) : List Nat := m.bonds.map (·.id)

/-- `Math.max(0, ...ids) + 1` -/
def nextId (ids : List Nat) : Nat := ids.foldr max 0 + 1

def Bond.joins (b : Bond) (a c : Nat) : Bool :=
  (b.src == a && b.dst == c) || (b.src == c && b.dst == a)

def addAtom (m : Mol) (x y : Int) : Mol :=
  { m with atoms := m.atoms ++ [{ id := nextId m.atomIds, x, y }] }

def removeAtom (m : Mol) (id : Nat) : Mol :=
  { atoms := m.atoms.filter (fun a => a.id != id)
    bonds := m.bonds.filter (fun b => b.src != id && b.dst != id) }

def addBond (m : Mol) (src dst stereo : Nat) : Mol :=
  if m.bonds.any (·.joins src dst) then m
  else { m with bonds := m.bonds ++ [{ id := nextId m.bondIds, src, dst, stereo }] }

def removeBond (m : Mol) (id : Nat) : Mol :=
  { m with bonds := m.bonds.filter (fun b => b.id != id) }

/-! ## Selection transforms -/

def Mol.selectedAtoms (m : Mol) : List Atom := m.atoms.filter (·.selected)

/-- Whether an atom with this id is selected. -/
def Mol.isSelected (m : Mol) (id : Nat) : Bool := m.selectedAtoms.any (·.id == id)

def total (l : List Int) : Int := l.foldl (· + ·) 0

def Mol.centre (m : Mol) : Int × Int :=
  let atoms := m.selectedAtoms
  (total (atoms.map (·.x)) / atoms.length, total (atoms.map (·.y)) / atoms.length)

def rotateAbout (c : Int × Int) (a : Atom) : Atom :=
  { a with x := c.1 - (a.y - c.2), y := c.2 + (a.x - c.1) }

def flipXAbout (c : Int) (a : Atom) : Atom := { a with x := c * 2 - a.x }
def flipYAbout (c : Int) (a : Atom) : Atom := { a with y := c * 2 - a.y }

/-- Wedge (1) and hash (2) swap; anything else that is set becomes a wedge. -/
def swapStereo (s : Nat) : Nat := if s = 1 then 2 else 1

def flipBond (m : Mol) (b : Bond) : Bond :=
  if b.stereo != 0 && m.isSelected b.src && m.isSelected b.dst
  then { b with stereo := swapStereo b.stereo } else b

def onSelected (m : Mol) (f : Atom → Atom) : List Atom :=
  m.atoms.map (fun a => if a.selected then f a else a)

/-- Rotation by 90° clockwise on screen. -/
def rotateSelected (m : Mol) : Mol :=
  if m.selectedAtoms.length < 2 then m
  else { m with atoms := onSelected m (rotateAbout m.centre) }

/-- `axis = 'horizontal'` mirrors left and right, the other top and bottom. -/
def flipSelected (m : Mol) (horizontal : Bool) : Mol :=
  if m.selectedAtoms.length < 2 then m
  else
    let f := if horizontal then flipXAbout m.centre.1 else flipYAbout m.centre.2
    { atoms := onSelected m f, bonds := m.bonds.map (flipBond m) }

end Editor
