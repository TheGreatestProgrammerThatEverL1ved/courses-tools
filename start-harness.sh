#!/usr/bin/env bash
set -euo pipefail

# Працює також при запуску з іншої папки.
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

# Використовуємо Node 24 із PATH або вже встановлений через nvm.
if ! command -v node >/dev/null 2>&1 || [[ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]]; then
  node_bins=()
  for candidate in "${NVM_DIR:-$HOME/.nvm}"/versions/node/v24.*/bin; do
    [[ ! -x "$candidate/node" ]] || node_bins+=("$candidate")
  done
  if (( ${#node_bins[@]} )); then
    export PATH="$(printf '%s\n' "${node_bins[@]}" | sort -V | tail -n 1):$PATH"
  else
    printf 'Потрібен встановлений Node.js 24.x із npm. Інструкція: README.md.\n' >&2
    exit 1
  fi
fi
if ! command -v npm >/dev/null 2>&1 || [[ ! -d node_modules ]]; then
  printf 'Спершу встановіть залежності командою npm ci з Node.js 24.x. Інструкція: README.md.\n' >&2
  exit 1
fi

export npm_config_update_notifier=false
printf 'Node.js %s\n' "$(node --version)"

# Harness сам збирає актуальний test-only App і фіксує Git SHA.
export NNLAB_PHYSICAL_HOST="${NNLAB_PHYSICAL_HOST:-0.0.0.0}"
export NNLAB_PHYSICAL_PORT="${NNLAB_PHYSICAL_PORT:-4173}"
export NNLAB_PHYSICAL_SCENE="${NNLAB_PHYSICAL_SCENE:-c1}"
exec npm run manual -w @courses-tools/neural-network-lab
