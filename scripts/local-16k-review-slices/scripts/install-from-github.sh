#!/usr/bin/env bash
# Remote install: pipe to bash.
set -euo pipefail

RAW_BASE="${REVIEW_SLICES_INSTALL_URL:-https://raw.githubusercontent.com/OrenVill/mcp-detective/cursor/review-slice-export-script-6da8/scripts/local-16k-review-slices}"
SKILL_NAME="local-16k-review-slices"
CURSOR_SKILLS_DIR="${CURSOR_SKILLS_DIR:-${HOME}/.cursor/skills}"
TEMPLATE_DIR="${REVIEW_SLICES_TEMPLATE_DIR:-${HOME}/.local/share/review-slices}"
DEST="${CURSOR_SKILLS_DIR}/${SKILL_NAME}"

mkdir -p "${DEST}/references" "${DEST}/scripts" "${DEST}/templates" "${TEMPLATE_DIR}"

curl -fsSL "${RAW_BASE}/SKILL.md" -o "${DEST}/SKILL.md"
curl -fsSL "${RAW_BASE}/references/slices-config-schema.md" -o "${DEST}/references/slices-config-schema.md"
curl -fsSL "${RAW_BASE}/templates/export-review-slices.mjs" -o "${DEST}/templates/export-review-slices.mjs"
curl -fsSL "${RAW_BASE}/templates/app-context.template.md" -o "${DEST}/templates/app-context.template.md"
curl -fsSL "${RAW_BASE}/scripts/install-on-device.sh" -o "${DEST}/scripts/install-on-device.sh"

cp "${DEST}/templates/export-review-slices.mjs" "${TEMPLATE_DIR}/"
cp "${DEST}/templates/app-context.template.md" "${TEMPLATE_DIR}/"

MARKER="# local-16k-review-slices"
ALIAS="${REVIEW_SLICES_ALIAS:-review-slices-init}"
BASHRC="${HOME}/.bashrc"
if [[ -f "${BASHRC}" ]] && ! grep -q "${MARKER}" "${BASHRC}" 2>/dev/null; then
  cat >>"${BASHRC}" <<EOF

${MARKER}
alias ${ALIAS}='node "\${HOME}/.local/share/review-slices/export-review-slices.mjs" init --repo-root .'
EOF
fi

echo "Installed skill: ${DEST}"
echo "Templates: ${TEMPLATE_DIR}"
echo "Run: source ${BASHRC} && cd your-repo && ${ALIAS}"