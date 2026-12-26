#!/usr/bin/env bash
# Build the proofs, audit their axioms and check that the cases the
# TypeScript is tested against are the model's current output.
# Needs `lake` (Lean 4, version in lean-toolchain) on PATH.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
fixture="$here/../../web/src/__tests__/fixtures/editorModel.json"
cd "$here"
lake build
lake env lean Audit.lean
lake exe vectors | diff -q - "$fixture" || {
  echo "The fixture differs from the model. Rewrite it with:" >&2
  echo "  (cd formal/lean && lake exe vectors > ../../web/src/__tests__/fixtures/editorModel.json)" >&2
  exit 1
}
echo "fixture matches the model"
