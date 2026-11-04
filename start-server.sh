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

# Свіжа збірка всіх тулів; COURSE_TOOL і PORT читаються штатним сервером.
npm run build
printf 'Збірку підготовлено. Git HEAD: %s\n' "$(git rev-parse HEAD)"
exec npm start
