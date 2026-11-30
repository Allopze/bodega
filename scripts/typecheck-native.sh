#!/usr/bin/env bash
# Puerta de tipos con TypeScript 7 (el compilador nativo, en Go).
#
# Por qué: con TypeScript 5 el chequeo completo pedía ya 8 GB de heap y un pico de
# ~7,1 GB de RAM en 73 s; el deploy del 2026-11-30 murió ahí a 6144. Medido el mismo
# día sobre el mismo árbol, TypeScript 7.0.2 con `--checkers 1` da 0 errores en 24 s
# con un pico de ~6,0 GB, y ante errores inyectados (import inexistente, asignación,
# `noUncheckedIndexedAccess`, inferencia de drizzle y props JSX) reporta exactamente
# los mismos archivo, línea y código que TypeScript 5.9.
#
# Vive en `tools/typescript-native/` con su propio lockfile: como dependencia del
# package.json raíz su binario `tsc` pisaba el de TypeScript 5 en `node_modules/.bin`,
# que siguen usando Next, ESLint y el editor. Se instala bajo demanda y se reinstala
# cuando cambia su lockfile.
#
# `BODEGA_TSC_CHECKERS` sube el paralelismo: 2 baja a ~15 s a cambio de ~6,8 GB.
# `npm run typecheck:tsc5` queda como contraste con el compilador anterior.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tool="$root/tools/typescript-native"
tsc="$tool/node_modules/typescript/bin/tsc"
stamp="$tool/node_modules/.bodega-lock-sha256"
want="$(sha256sum "$tool/package-lock.json" | cut -d' ' -f1)"

if [ ! -f "$tsc" ] || [ "$(cat "$stamp" 2>/dev/null || true)" != "$want" ]; then
  echo "[typecheck] instalando TypeScript nativo ($tool)" >&2
  npm ci --prefix "$tool" --no-audit --no-fund --loglevel=error >&2
  printf '%s\n' "$want" > "$stamp"
fi

checkers="${BODEGA_TSC_CHECKERS:-1}"
if [[ ! "$checkers" =~ ^[1-9][0-9]*$ ]]; then
  echo "BODEGA_TSC_CHECKERS must be a positive integer." >&2
  exit 64
fi

cd "$root"
exec node "$tsc" --noEmit --incremental false --checkers "$checkers" -p tsconfig.typecheck.json "$@"
