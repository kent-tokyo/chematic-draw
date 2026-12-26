import Lean
import Editor

/-!
Fails when a theorem of the `Editor` modules uses anything but Lean's standard
axioms, which includes `sorry`. Run by `run.sh`.
-/
open Lean Elab Command

run_cmd do
  let env ← getEnv
  let allowed := [``propext, ``Classical.choice, ``Quot.sound]
  let mut checked := 0
  for (name, info) in env.constants.toList do
    let some idx := env.getModuleIdxFor? name | continue
    unless (`Editor).isPrefixOf env.header.moduleNames[idx.toNat]! do continue
    let .thmInfo _ := info | continue
    checked := checked + 1
    for ax in ← liftCoreM (collectAxioms name) do
      unless allowed.contains ax do throwError m!"{name} depends on {ax}"
  if checked == 0 then throwError "no theorems found"
  logInfo m!"{checked} theorems use only standard axioms"
