#!/usr/bin/env bash
# Install generic skill local-16k-review-slices + optional global templates.
set -euo pipefail

SKILL_NAME="local-16k-review-slices"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_SRC="$(cd "${SCRIPT_DIR}/.." && pwd)"
CURSOR_SKILLS_DIR="${CURSOR_SKILLS_DIR:-${HOME}/.cursor/skills}"
TEMPLATE_DIR="${REVIEW_SLICES_TEMPLATE_DIR:-${HOME}/.local/share/review-slices}"

mkdir -p "${CURSOR_SKILLS_DIR}"
DEST="${CURSOR_SKILLS_DIR}/${SKILL_NAME}"
rm -rf "${DEST}"
cp -a "${SKILL_SRC}" "${DEST}"
echo "Installed skill: ${DEST}"

mkdir -p "${TEMPLATE_DIR}"
cp -a "${DEST}/templates/"* "${TEMPLATE_DIR}/"
echo "Templates: ${TEMPLATE_DIR}/"
echo "  export-review-slices.mjs  app-context.template.md"

MARKER="# local-16k-review-slices"
ALIAS="${REVIEW_SLICES_ALIAS:-review-slices-init}"
BASHRC="${HOME}/.bashrc"
if [[ -f "${BASHRC}" ]] && ! grep -q "${MARKER}" "${BASHRC}" 2>/dev/null; then
  cat >>"${BASHRC}" <<EOF

${MARKER}
# Scaffold review/ in a repo: cd myrepo && review-slices-init
alias ${ALIAS}='node "\${HOME}/.local/share/review-slices/export-review-slices.mjs" init --repo-root .'
EOF
  echo "Alias ${ALIAS} added to ${BASHRC} (scaffolds review/ in cwd)"
fi

echo ""
echo "Next steps:"
echo "  1. source ${BASHRC}"
echo "  2. cd your-repo && ${ALIAS}"
echo "  3. Edit review/app-context.md and review/slices.config.json"
echo "  4. node ${TEMPLATE_DIR}/export-review-slices.mjs export --all --config review/slices.config.json --repo-root . --out review-packets"
echo ""
echo "Orchestrator agents: invoke skill ${SKILL_NAME}."