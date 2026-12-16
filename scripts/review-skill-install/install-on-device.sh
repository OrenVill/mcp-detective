#!/usr/bin/env bash
# Install MCP Detective review-slices skill + exporter bootstrap.
# Usage: bash install-on-device.sh [--tool-only] [--skill-only]
set -euo pipefail

SKILL_NAME="mcp-detective-review-slices"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

CURSOR_SKILLS_DIR="${CURSOR_SKILLS_DIR:-${HOME}/.cursor/skills}"
TOOL_DIR="${MCP_REVIEW_TOOL_DIR:-${HOME}/code/mcp-review-tool}"
GITHUB_BRANCH="cursor/review-slice-export-script-6da8"
GITHUB_RAW="https://raw.githubusercontent.com/OrenVill/mcp-detective/${GITHUB_BRANCH}"

INSTALL_SKILL=1
INSTALL_TOOL=1
for arg in "$@"; do
  case "$arg" in
    --tool-only) INSTALL_SKILL=0 ;;
    --skill-only) INSTALL_TOOL=0 ;;
    -h|--help)
      echo "Usage: $0 [--skill-only | --tool-only]"
      exit 0
      ;;
  esac
done

if [[ "${INSTALL_SKILL}" -eq 1 ]]; then
  DEST="${CURSOR_SKILLS_DIR}/${SKILL_NAME}"
  mkdir -p "${DEST}/references" "${DEST}/scripts"
  curl -fsSL "${GITHUB_RAW}/scripts/review-skill-install/SKILL.md" -o "${DEST}/SKILL.md"
  curl -fsSL "${GITHUB_RAW}/scripts/review-skill-install/references/orchestrator-handoff.md" -o "${DEST}/references/orchestrator-handoff.md"
  cp "${SCRIPT_DIR}/install-on-device.sh" "${DEST}/scripts/install-on-device.sh" 2>/dev/null || \
    curl -fsSL "${GITHUB_RAW}/scripts/review-skill-install/install-on-device.sh" -o "${DEST}/scripts/install-on-device.sh"
  echo "Installed skill: ${DEST}"
fi

if [[ "${INSTALL_TOOL}" -eq 1 ]]; then
  mkdir -p "${TOOL_DIR}/scripts"
  for f in export-review-slices.mjs review-slices-app-context.md review-slices.config.json; do
    curl -fsSL "${GITHUB_RAW}/scripts/${f}" -o "${TOOL_DIR}/scripts/${f}"
  done
  echo "Tool: ${TOOL_DIR}/scripts/"
fi

ALIAS_NAME="${MCP_REVIEW_ALIAS:-mcp-review-export}"
MARKER="# mcp-detective-review-slices"
BASHRC="${HOME}/.bashrc"
if [[ -f "${BASHRC}" ]] && ! grep -q "${MARKER}" "${BASHRC}" 2>/dev/null; then
  cat >>"${BASHRC}" <<EOF

${MARKER}
alias ${ALIAS_NAME}='cd "${TOOL_DIR}" && node scripts/export-review-slices.mjs export --all --clone --out review-packets'
EOF
  echo "Alias ${ALIAS_NAME} → ${BASHRC}"
fi

echo "Done. Re-export: ${ALIAS_NAME}  (after source ~/.bashrc)"