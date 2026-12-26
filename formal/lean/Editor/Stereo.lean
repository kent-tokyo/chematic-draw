import Editor.Model

/-!
# Rotating and flipping keep the drawn stereochemistry

A wedge bond puts its far atom in front of the page and a hash bond behind it.
The handedness at a centre is the sign of the volume spanned by its neighbours,
and the geometry at a double bond is whether two substituents lie on the same
side of its line. Both are unchanged when the atoms involved are all selected.
-/
namespace Editor

structure P3 where
  x : Int
  y : Int
  z : Int

/-- How far in front of the page a bond's far end is. -/
def depth (stereo : Nat) : Int := if stereo = 1 then 1 else if stereo = 2 then -1 else 0

/-- `det[a − o, b − o, c − o]` -/
def volume (o a b c : P3) : Int :=
  (a.x - o.x) * ((b.y - o.y) * (c.z - o.z) - (b.z - o.z) * (c.y - o.y))
  - (a.y - o.y) * ((b.x - o.x) * (c.z - o.z) - (b.z - o.z) * (c.x - o.x))
  + (a.z - o.z) * ((b.x - o.x) * (c.y - o.y) - (b.y - o.y) * (c.x - o.x))

def place (a : Atom) (z : Int) : P3 := ⟨a.x, a.y, z⟩

theorem volume_rotate (c : Int × Int) (o a b d : Atom) (za zb zd : Int) :
    volume (place (rotateAbout c o) 0) (place (rotateAbout c a) za)
        (place (rotateAbout c b) zb) (place (rotateAbout c d) zd)
      = volume (place o 0) (place a za) (place b zb) (place d zd) := by
  simp only [volume, place, rotateAbout]; grind

/-- Mirroring the drawing and swapping wedge and hash is a half turn in space. -/
theorem volume_flipX (c : Int) (o a b d : Atom) (za zb zd : Int) :
    volume (place (flipXAbout c o) 0) (place (flipXAbout c a) (-za))
        (place (flipXAbout c b) (-zb)) (place (flipXAbout c d) (-zd))
      = volume (place o 0) (place a za) (place b zb) (place d zd) := by
  simp only [volume, place, flipXAbout]; grind

theorem volume_flipY (c : Int) (o a b d : Atom) (za zb zd : Int) :
    volume (place (flipYAbout c o) 0) (place (flipYAbout c a) (-za))
        (place (flipYAbout c b) (-zb)) (place (flipYAbout c d) (-zd))
      = volume (place o 0) (place a za) (place b zb) (place d zd) := by
  simp only [volume, place, flipYAbout]; grind

/-- The swap the editor makes is that change of depth. -/
theorem depth_swap (s : Nat) (h : s = 1 ∨ s = 2) : depth (swapStereo s) = -depth s := by
  rcases h with rfl | rfl <;> rfl

/-- A bond between two selected atoms changes depth with the flip. -/
theorem depth_flipBond (m : Mol) (b : Bond) (hs : m.isSelected b.src) (hd : m.isSelected b.dst)
    (v : b.stereo = 0 ∨ b.stereo = 1 ∨ b.stereo = 2) :
    depth (flipBond m b).stereo = -depth b.stereo := by
  unfold flipBond
  rcases v with h | h | h <;> simp [h, hs, hd, swapStereo, depth]

/-- Which side of the line `p → q` the point `r` is on. -/
def side (p q r : Atom) : Int := (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)

/-- Same side or opposite sides of the double bond `p = q` (Z or E). -/
def cisTrans (p q r s : Atom) : Int := side p q r * side p q s

theorem cisTrans_rotate (c : Int × Int) (p q r s : Atom) :
    cisTrans (rotateAbout c p) (rotateAbout c q) (rotateAbout c r) (rotateAbout c s)
      = cisTrans p q r s := by
  simp only [cisTrans, side, rotateAbout]; grind

theorem cisTrans_flipX (c : Int) (p q r s : Atom) :
    cisTrans (flipXAbout c p) (flipXAbout c q) (flipXAbout c r) (flipXAbout c s)
      = cisTrans p q r s := by
  simp only [cisTrans, side, flipXAbout]; grind

theorem cisTrans_flipY (c : Int) (p q r s : Atom) :
    cisTrans (flipYAbout c p) (flipYAbout c q) (flipYAbout c r) (flipYAbout c s)
      = cisTrans p q r s := by
  simp only [cisTrans, side, flipYAbout]; grind

end Editor
