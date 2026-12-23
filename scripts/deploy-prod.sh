#!/usr/bin/env bash
set -euo pipefail

# ── Production deploy (build local + ship over SSH) ─────────────────────────
# Usage:  npm run deploy:prod
#         PROD_SSH=usuario@host npm run deploy:prod          # override target
#         PROD_DIR=/srv/plataforma npm run deploy:prod       # override path
#         PROD_PUBLIC_URL=https://... npm run deploy:prod     # override edge URL
#         SKIP_FUEL_PREFLIGHT_GATE=1 npm run deploy:prod      # forzar pese al preflight
#
# `npm run deploy:dev` corre ESTE mismo script contra el entorno de pruebas
# (scripts/deploy-dev.sh sólo fija el destino). Un solo camino de despliegue:
# lo que se ensaya en dev es exactamente lo que después corre en prod.
#
# Producción vive en OTRA máquina desde 2026-08-28 (antes compartía el daemon
# Docker con este checkout) y todo lo que toca prod pasa por `run_in_prod`.
# Desde 2026-12-14 esta máquina es un Mac SIN Docker: Node compila acá
# (scripts/build-image-artifacts.mjs corre los RUN de las etapas `bundles` y
# `build` del Dockerfile), lo compilado viaja por rsync y el servidor sólo arma
# la etapa `prod` del mismo Dockerfile con `--build-context`.
# El servidor sólo se alcanza por el túnel de Cloudflare: el puerto 22 no está
# publicado, así que se entra con `cloudflared access ssh` como ProxyCommand.
# El .env de prod NO viaja en el repo ni lo escribe este script: es estado del
# servidor. Por eso el compose sincronizado se contrasta contra él (variables
# exigidas y variables nuevas) y el nombre de imagen se resuelve ALLÁ.
# Steps: sync compose -> contrastar .env -> resolver nombre de imagen -> tag
# current image as rollback -> pg_dump -> compilar en esta máquina (para la
# arquitectura del servidor) -> enviar lo compilado -> armar la imagen en el
# servidor -> preflight
# conciliación -> preflight combustible -> migrate -> catálogo de tallas
# -> conciliar variantes duplicadas por talla -> completar el rango de tallas
# de ropa EPP -> marcar con logo las prendas EPP ->
# backfill conciliación (si hace falta) ->
# backfill referencias OC en DTE (si hace falta)
# -> catálogo de reglas de anomalía -> sync-rbac -> decisiones de catálogo PDTP
# -> dato de cursos/planes/campañas -> catálogo de inspecciones
# -> datos demo (solo deploy:dev) -> recreate app
# then cron containers ->
# authenticated smoke check -> prune -> smoke público por el túnel
# -> respaldo programado -> lector de letra manuscrita (modelo y servicio) ->
# servicio de Peajes (imagen y servicio); los dos últimos no revierten ni ponen
# en rojo la release.
# ─────────────────────────────────────────────────────────────────────────────

PROD_SSH="${PROD_SSH:-allopze@ssh.portalchome.cl}"
PROD_DIR="${PROD_DIR:-/srv/plataforma}"
# La llave del túnel: la de la máquina que compilaba antes o la del Mac.
if [ -z "${PROD_SSH_KEY:-}" ]; then
  for candidate_key in "$HOME/.ssh/id_ed25519_migracion" "$HOME/.ssh/id_ed25519_chome"; do
    if [ -f "$candidate_key" ]; then PROD_SSH_KEY="$candidate_key"; break; fi
  done
  PROD_SSH_KEY="${PROD_SSH_KEY:-$HOME/.ssh/id_ed25519_migracion}"
fi
# Si el operador fija IMAGE a mano, manda; si no, el nombre real lo dicta el
# Compose de prod (ver "Resolviendo el nombre de imagen" más abajo).
IMAGE_EXPLICIT="${IMAGE:+1}"
IMAGE="${IMAGE:-ghcr.io/allopze/bodega:latest}"
PREV_IMAGE="${IMAGE%:*}:prev"
# Carpeta de trabajo de la compilación local (contexto, node_modules, caché de
# Turbopack): una por entorno, porque dev y prod compilan con build-args
# distintos y cada uno conserva su caché.
BUILD_WORK="${BUILD_WORK:-$HOME/.cache/bodega-deploy/$(basename "${PROD_DIR%/}")}"
# Adónde llega lo compilado en el servidor, relativo al $HOME de allá. Persiste
# entre deploys: rsync manda sólo lo que cambió.
SHIP_DIR="${SHIP_DIR:-.cache/bodega-ship/$(basename "${PROD_DIR%/}")}"
# deploy:dev además arma la imagen `seed-dev` (etapa `dev`: tsx + fuente).
BUILD_SEED_DEV=0
if [ "${DEPLOY_LABEL:-}" = "dev" ] && [ "${PROD_DIR%/}" != "/srv/plataforma" ]; then
  BUILD_SEED_DEV=1
fi
# Salida de emergencia de la puerta del preflight de combustible (ver más abajo).
SKIP_FUEL_PREFLIGHT_GATE="${SKIP_FUEL_PREFLIGHT_GATE:-}"
# Lo único que se comprueba desde fuera del servidor: que el túnel publique
# esta release. Nada de lo demás pasa por el borde de Cloudflare.
PROD_PUBLIC_URL="${PROD_PUBLIC_URL:-https://plataforma.portalchome.cl}"
# Sólo deploy:dev lo fija, cuando el entorno de pruebas no publica URL.
[ -n "${SKIP_PUBLIC_SMOKE:-}" ] && PROD_PUBLIC_URL=""
# Nombre del entorno en los mensajes; deploy-dev.sh lo cambia.
DEPLOY_LABEL="${DEPLOY_LABEL:-producción}"
# Puerto del host donde se publica la app; el contenedor siempre escucha en 3000.
# deploy-dev.sh lo fija en 3001 para convivir con producción en el mismo host.
APP_HOST_PORT="${APP_HOST_PORT:-3000}"
# deploy:dev permite ramas de prueba; producción sigue exigiendo main.
ALLOW_NON_MAIN_BRANCH="${ALLOW_NON_MAIN_BRANCH:-}"
# deploy:dev permite desplegar el árbol de trabajo sin commitear; producción no.
ALLOW_DIRTY_TREE="${ALLOW_DIRTY_TREE:-}"
# Lector local de letra manuscrita (Reportes de turno): este deploy baja el
# modelo y levanta `lector-manuscrito`. deploy-dev.sh lo apaga por defecto:
# dev comparte la máquina con producción y dos lectores son ~7 GB de RAM.
PAPER_READER_DEPLOY="${PAPER_READER_DEPLOY:-1}"
# Memoria disponible que exige para levantarlo cuando no está corriendo: usa
# ~3,6 GB y su tope es 5 GB (mem_limit). Mejor sin lector que prod sin memoria.
PAPER_READER_MIN_FREE_MB="${PAPER_READER_MIN_FREE_MB:-4608}"
# Espera a que la app lo vea: cargar el modelo toma ~10-30 s.
PAPER_READER_READY_ATTEMPTS="${PAPER_READER_READY_ATTEMPTS:-36}"
PAPER_READER_READY_SLEEP="${PAPER_READER_READY_SLEEP:-5}"
# Servicio de Peajes (portales de las concesionarias): este deploy arma su imagen
# y lo levanta. deploy-dev.sh lo apaga por defecto: dos servicios consultarían los
# mismos portales con las mismas cuentas.
PEAJES_DEPLOY="${PEAJES_DEPLOY:-1}"
# Memoria disponible que exige cuando no está corriendo: un navegador más el modelo
# de voz llegan a ~3 GB (tope mem_limit, 5 GB).
PEAJES_MIN_FREE_MB="${PEAJES_MIN_FREE_MB:-4096}"
# Espera antes de mirar si sigue en pie (un arranque malo se reinicia en bucle).
PEAJES_SETTLE_SECONDS="${PEAJES_SETTLE_SECONDS:-10}"
DEPLOY_STARTED_SECONDS=$SECONDS

format_duration() {
  local duration_seconds="$1"
  printf '%dm%02ds' "$((duration_seconds / 60))" "$((duration_seconds % 60))"
}

run_timed() {
  local label="$1"
  shift
  local started_seconds=$SECONDS
  local status

  echo "==> $label"
  # Ejecutar un comando como condición de `if` desactiva `errexit` también
  # dentro de funciones shell llamadas desde aquí. El subshell reactiva `-e`
  # para que un pg_dump, una migración o un healthcheck fallen en el primer
  # comando no exitoso; afuera capturamos el estado para poder informar tiempo.
  set +e
  (set -e; "$@")
  status=$?
  set -e

  if [ "$status" -ne 0 ]; then
    echo "    failed after $(format_duration "$((SECONDS - started_seconds))")"
    return "$status"
  fi

  echo "    completed in $(format_duration "$((SECONDS - started_seconds))")"
}

prod_ssh_opts=(-o BatchMode=yes -o ConnectTimeout=20 -o ServerAliveInterval=15 -i "$PROD_SSH_KEY")
# Un deploy abre unas 70 sesiones SSH y, por el túnel, cada una levantaba su
# propio `cloudflared` y repetía el handshake. Con ControlMaster viajan todas
# por una sola conexión; la maestra se cierra sola 2 min después del último uso.
# `PROD_SSH_MULTIPLEX=0` vuelve a una conexión por comando.
if [ "${PROD_SSH_MULTIPLEX:-1}" != "0" ]; then
  prod_ssh_control_dir="${XDG_RUNTIME_DIR:-/tmp}/bodega-deploy-ssh-$(id -u)"
  mkdir -p "$prod_ssh_control_dir" && chmod 700 "$prod_ssh_control_dir"
  prod_ssh_opts+=(-o ControlMaster=auto -o "ControlPath=$prod_ssh_control_dir/%C" -o ControlPersist=120)
fi
case "${PROD_SSH#*@}" in
  # El registro está proxeado por Cloudflare, así que el 22 no pasa de largo.
  # Si algún día prod queda accesible por IP directa, esto se apaga solo.
  *.portalchome.cl|*.allopze.dev) prod_ssh_opts+=(-o "ProxyCommand=cloudflared access ssh --hostname %h") ;;
esac

# Con BatchMode el fallo de un binario que falta sale como un error de SSH sin
# relación aparente. Barato de comprobar acá, caro de diagnosticar allá.
required_local_tools=(ssh curl md5sum node npm)
case " ${prod_ssh_opts[*]} " in
  *cloudflared*) required_local_tools+=(cloudflared) ;;
esac
for tool in "${required_local_tools[@]}"; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "ERROR: falta '$tool' en esta máquina; el deploy lo necesita."
    if [ "$tool" = cloudflared ]; then
      echo "       El servidor sólo se alcanza por el túnel: sin cloudflared no hay SSH."
      echo "       macOS: brew install cloudflared"
    fi
    exit 1
  fi
done

# rsync 3: el `rsync` de macOS es openrsync, que no entiende todas sus opciones.
# Se prefiere el de Homebrew aunque /usr/bin vaya antes en el PATH.
# Sin tubería a `head`/`grep -q`: cierran antes de que `rsync --version` termine
# de escribir, rsync muere por SIGPIPE (141) y `pipefail` lo daba por inválido
# (pasó el 2026-12-14 en el primer deploy:dev desde el Mac).
rsync_is_v3() {
  local version
  version="$("$1" --version 2>/dev/null)" || return 1
  case "$version" in
    "rsync  version 3."* | "rsync version 3."*) return 0 ;;
  esac
  return 1
}

RSYNC_BIN="${RSYNC_BIN:-}"
if [ -z "$RSYNC_BIN" ]; then
  for candidate_rsync in /opt/homebrew/bin/rsync /usr/local/bin/rsync rsync; do
    if command -v "$candidate_rsync" >/dev/null 2>&1; then RSYNC_BIN="$candidate_rsync"; break; fi
  done
fi
if [ -z "$RSYNC_BIN" ] || ! rsync_is_v3 "$RSYNC_BIN"; then
  echo "ERROR: el deploy necesita rsync 3 en esta máquina (macOS: brew install rsync)."
  exit 1
fi

# Un comando suelto en el servidor de producción, sin `cd`.
prod_run() {
  ssh "${prod_ssh_opts[@]}" "$PROD_SSH" "$(printf '%q ' "$@")"
}

# Igual, pero desde $PROD_DIR: reemplazo directo del `(cd "$PROD_DIR" && ...)`
# de cuando prod corría en este mismo box.
run_in_prod() {
  ssh "${prod_ssh_opts[@]}" "$PROD_SSH" "cd $(printf '%q' "$PROD_DIR") && $(printf '%q ' "$@")"
}

# Un shell remoto entero, para cuando hace falta redirección o tubería del lado
# de allá (los otros dos citan los argumentos y romperían un `>` o un `|`).
prod_sh() {
  ssh "${prod_ssh_opts[@]}" "$PROD_SSH" "$1"
}

if ! prod_run test -d "$PROD_DIR"; then
  echo "ERROR: no se pudo entrar a $PROD_SSH o falta el directorio $PROD_DIR"
  echo "       Prueba: ssh ${prod_ssh_opts[*]} $PROD_SSH true"
  exit 1
fi

# Una etapa de datos que simula en vez de escribir es peor que una que falla:
# imprime sus "✓ instalada", sale con 0, y el deploy sigue creyendo que sembró.
# Así estuvo `SEED_DRY_RUN=true` en el `.env` de producción desde el 21-ago,
# neutralizando `seed-inspection-templates` en 23 despliegues seguidos sin que
# nada se quejara: las 15 plantillas del catálogo nunca existieron y la
# compuerta del PDTP terminó culpando a las actividades. Cada script trae su
# propia variable, así que se comprueban todas por patrón y no con una lista
# que se quedaría corta en cuanto alguien agregue la novena.
dry_run_vars="$(prod_sh "grep -oE '^[A-Z_]*DRY_RUN=(true|1)' $(printf '%q' "$PROD_DIR")/.env 2>/dev/null | cut -d= -f1" || true)"
if [ -n "$dry_run_vars" ]; then
  echo "ERROR: el .env de producción deja etapas de datos en modo simulación:"
  echo "$dry_run_vars" | sed 's/^/       - /'
  echo "       Esas etapas dirían que sembraron sin escribir nada. Quítalas de"
  echo "       $PROD_SSH:$PROD_DIR/.env (el dry run se pasa por comando, no se fija)."
  exit 1
fi

# Lo compilado acá tiene que correr en la arquitectura del SERVIDOR, no en la
# de esta máquina: un Mac (darwin/arm64) compila para SERVIDOR-CHOME (x86_64).
# Node compila nativo y scripts/retarget-native-modules.mjs cambia los paquetes
# nativos (sharp, canvas…) por los de linux musl de esa arquitectura; el
# servidor arma la imagen en su propia plataforma. `BUILD_PLATFORM` la fija a mano.
docker_platform_for_arch() {
  case "$1" in
    x86_64|amd64) echo linux/amd64 ;;
    aarch64|arm64) echo linux/arm64 ;;
    *) return 1 ;;
  esac
}

prod_arch="$(prod_run uname -m | tr -d '\r')"
if [ -n "${BUILD_PLATFORM:-}" ]; then
  TARGET_PLATFORM="$BUILD_PLATFORM"
elif ! TARGET_PLATFORM="$(docker_platform_for_arch "$prod_arch")"; then
  echo "ERROR: $PROD_SSH informa una arquitectura desconocida ('$prod_arch')."
  echo "       Fija la plataforma a mano: BUILD_PLATFORM=linux/amd64 npm run deploy:prod"
  exit 1
fi
echo "    se compila en esta máquina ($(uname -s)/$(uname -m)) para $TARGET_PLATFORM (musl); la imagen se arma en el servidor."

branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$branch" != "main" ]; then
  if [ -z "$ALLOW_NON_MAIN_BRANCH" ]; then
    echo "ERROR: on branch '$branch', not 'main'. Switch to main before deploying."
    exit 1
  fi
  echo "    AVISO: desplegando la rama '$branch' a $DEPLOY_LABEL (ALLOW_NON_MAIN_BRANCH)."
fi

if [ -n "$(git status --porcelain)" ]; then
  if [ -z "$ALLOW_DIRTY_TREE" ]; then
    echo "ERROR: working tree is dirty. Commit or stash before deploying."
    exit 1
  fi
  echo "    AVISO: árbol de trabajo con cambios sin commitear; la imagen no corresponde a un commit limpio."
  echo "    $(git status --porcelain | wc -l | tr -d ' ') archivo(s) con cambios."
fi

echo "About to deploy $(git rev-parse --short HEAD) ($(git log -1 --format=%s)) to $DEPLOY_LABEL: $PROD_SSH:$PROD_DIR ($TARGET_PLATFORM)"
if [ "${DEPLOY_ASSUME_YES:-}" = "1" ]; then
  echo "Continue? [y/N] y (DEPLOY_ASSUME_YES)"
  confirm=y
else
  read -p "Continue? [y/N] " confirm
fi
if [ "$confirm" != "y" ]; then
  echo "Aborted."
  exit 1
fi

# El chequeo de tipos corre acá, antes de tocar producción: si falla, el deploy
# se detiene sin haber etiquetado el rollback ni volcado la base. Además deja de
# correr dentro de `next build` (ver el ARG del Dockerfile), donde compartía el
# proceso —y el pico de memoria— con la compilación de webpack.
# Dos checkers: medido en el VPS (28 núcleos, 23 GB) el 2026-12-11, 1 → 53 s,
# 2 → 35 s con ~7,9 GB, 4 → 29 s pero ~9,7 GB, demasiado junto a plataforma-dev.
# BODEGA_TSC_CHECKERS=1 vuelve al de siempre.
run_timed "Chequeo de tipos (previo a construir la imagen)" env BODEGA_TSC_CHECKERS="${BODEGA_TSC_CHECKERS:-2}" npm run typecheck

# Antes de tocar prod: lo que la compilación de acá y el armado de allá van a
# necesitar. Fallaría recién después del pg_dump y con el compose ya sincronizado.
echo "==> Verificando el Node de esta máquina y docker buildx en el servidor"
dockerfile_node="$(sed -n 's/^FROM .*node:\([0-9][0-9]*\.[0-9][0-9]*\)-alpine AS build-base.*/\1/p' Dockerfile)"
case "$(node -v)" in
  v"$dockerfile_node".*) ;;
  *)
    echo "ERROR: el Dockerfile compila con Node $dockerfile_node y esta sesión usa $(node -v)."
    echo "       En el repo: fnm use (lee .nvmrc)."
    exit 1
    ;;
esac
if ! prod_run docker buildx version >/dev/null; then
  echo "ERROR: $PROD_SSH no tiene docker buildx: ahí se arma la imagen."
  exit 1
fi

echo "==> Syncing versioned Docker Compose definition"
prod_run mkdir -p "$PROD_DIR/backups"
compose_backup=""
previous_compose=""
# El compose remoto se compara por hash: traerlo entero para un `cmp` local
# costaría una ida y vuelta más por despliegue.
remote_compose_sum="$(prod_sh "md5sum $(printf '%q' "$PROD_DIR/docker-compose.yml") 2>/dev/null | cut -d' ' -f1" | tr -d '\r')"
if [ -n "$remote_compose_sum" ] && [ "$remote_compose_sum" != "$(md5sum docker-compose.yml | cut -d' ' -f1)" ]; then
  compose_backup="$PROD_DIR/backups/docker-compose-predeploy-$(date +%F-%H%M%S).yml"
  prod_run cp "$PROD_DIR/docker-compose.yml" "$compose_backup"
  echo "    saved previous Compose definition: $compose_backup"
  # Sólo cuando el compose cambió vale la pena traerlo: con la versión anterior
  # a mano se puede distinguir "variable que prod nunca tuvo" de "variable que
  # este deploy acaba de introducir", que es la que de verdad avisa.
  previous_compose="$(mktemp)"
  # Se borra abajo tras el contraste; el trap sólo cubre las salidas por error
  # de aquí a allá (lo reemplaza `rollback_release`, que se instala después).
  trap 'rm -f "$previous_compose"' EXIT
  prod_sh "cat $(printf '%q' "$PROD_DIR/docker-compose.yml")" > "$previous_compose"
fi
prod_sh "cat > $(printf '%q' "$PROD_DIR/docker-compose.yml")" < docker-compose.yml

# Nombres de variables que el compose interpola: `${VAR}`, `${VAR:-def}`, `${VAR:?err}`.
compose_var_names() {
  grep -oE '\$\{[A-Za-z_][A-Za-z0-9_]*' "$1" | cut -c3- | sort -u
}

# Sólo las marcadas `:?`, que son las que hacen fallar a compose si faltan.
compose_required_var_names() {
  grep -oE '\$\{[A-Za-z_][A-Za-z0-9_]*:\?' "$1" | cut -c3- | sed 's/:?$//' | sort -u
}

prod_env_keys() {
  prod_sh "grep -oE '^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=' $(printf '%q' "$PROD_DIR/.env") 2>/dev/null" \
    | tr -d '\r' | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/=$//' | sort -u
}

# El valor de UNA variable del .env de prod. Sólo se usa con nombres de este
# script (POSTGRES_USER / POSTGRES_DB /
# NEXT_PUBLIC_MAP_STYLE_URL), nunca con entrada del operador.
prod_env_value() {
  prod_sh "grep -E '^[[:space:]]*(export[[:space:]]+)?$1=' $(printf '%q' "$PROD_DIR/.env") 2>/dev/null | tail -1" \
    | tr -d '\r' | sed -E "s/^[[:space:]]*(export[[:space:]]+)?$1=//" | sed -E 's/^"(.*)"$/\1/; s/^'"'"'(.*)'"'"'$/\1/'
}

# El .env de prod es estado del servidor: no viaja en el repo y este script no
# lo sobreescribe. Sin este contraste, un compose que empieza a leer una
# variable nueva despliega verde y la app arranca sin ella.
echo "==> Contrastando el .env de producción con el Compose recién enviado"
prod_env_keys_list="$(prod_env_keys)"
if [ -z "$prod_env_keys_list" ]; then
  echo "ERROR: $PROD_DIR/.env está vacío o no se pudo leer."
  exit 1
fi
echo "    $(printf '%s\n' "$prod_env_keys_list" | wc -l | tr -d ' ') variables definidas en $PROD_DIR/.env"

missing_required="$(comm -23 <(compose_required_var_names docker-compose.yml) <(printf '%s\n' "$prod_env_keys_list"))"
if [ -n "$missing_required" ]; then
  echo "ERROR: el Compose exige estas variables (\${VAR:?}) y no están en $PROD_DIR/.env:"
  printf '       %s\n' $missing_required
  echo "       Agrégalas allá antes de desplegar; compose fallaría a mitad de camino."
  exit 1
fi

if [ -n "$previous_compose" ]; then
  new_vars="$(comm -23 <(compose_var_names docker-compose.yml) <(compose_var_names "$previous_compose"))"
  if [ -n "$new_vars" ]; then
    missing_new="$(comm -23 <(printf '%s\n' "$new_vars") <(printf '%s\n' "$prod_env_keys_list"))"
    if [ -n "$missing_new" ]; then
      echo "    AVISO: variables que este deploy empieza a leer y prod NO define (se usará el default del compose):"
      printf '           %s\n' $missing_new
    fi
  fi
  rm -f "$previous_compose"
  previous_compose=""
  trap - EXIT
fi

# Antes se expandían `${POSTGRES_USER:-bodega}` en ESTA máquina: si el operador
# tenía esas variables exportadas para desarrollo, los conteos y la sonda de
# `CUTOVER_STATE` corrían con credenciales equivocadas contra prod (y un
# CUTOVER_STATE=unknown bloquea el rollback automático). Se leen de allá.
PROD_DB_USER="$(prod_env_value POSTGRES_USER)"
PROD_DB_NAME="$(prod_env_value POSTGRES_DB)"
PROD_DB_USER="${PROD_DB_USER:-bodega}"
PROD_DB_NAME="${PROD_DB_NAME:-bodega}"
echo "    psql/pg_dump usarán $PROD_DB_USER@$PROD_DB_NAME"

# El compose resuelve `ghcr.io/${GITHUB_REPOSITORY:-chome/bodega}:${IMAGE_TAG:-latest}`
# con el .env de allá, no con el de acá. Si se construye y se carga un nombre
# distinto del que compose va a levantar, `up` no encuentra la imagen y, como el
# servicio `app` trae su propio `build:`, intenta compilar en $PROD_DIR — que no
# tiene código. Resolver el nombre con el mismo contrato y verificar que aparece
# exactamente entre las imagenes configuradas para `app` cierra ese hueco.
resolve_prod_image() {
  local prod_repository prod_image_tag configured_images

  prod_repository="$(prod_env_value GITHUB_REPOSITORY)"
  prod_image_tag="$(prod_env_value IMAGE_TAG)"
  prod_image="ghcr.io/${prod_repository:-chome/bodega}:${prod_image_tag:-latest}"

  # `docker compose config --images app` incluye tambien las dependencias de
  # app. Su orden no es estable entre versiones de Compose: tomar la primera
  # puede seleccionar `postgres:16-alpine` y reemplazar la base por la imagen
  # de Next.js. Solo aceptamos la coincidencia exacta con el contrato anterior.
  configured_images="$(run_in_prod docker compose config --images app 2>/dev/null | tr -d '\r')"
  if ! printf '%s\n' "$configured_images" | grep -Fxq "$prod_image"; then
    echo "ERROR: el Compose de prod no configura $prod_image para el servicio app."
    echo "       Imagenes que Compose asocia a app y sus dependencias:"
    printf '       %s\n' "$configured_images"
    return 1
  fi
}

echo "==> Resolviendo el nombre de imagen que usará el Compose de producción"
resolve_prod_image
if [ "$prod_image" != "$IMAGE" ]; then
  if [ -n "$IMAGE_EXPLICIT" ]; then
    echo "ERROR: IMAGE=$IMAGE pero el Compose de prod levanta $prod_image."
    echo "       Ajusta GITHUB_REPOSITORY/IMAGE_TAG en $PROD_DIR/.env o quita el override de IMAGE."
    exit 1
  fi
  echo "    el Compose de prod levanta $prod_image; se construye y envía con ese nombre"
  IMAGE="$prod_image"
  PREV_IMAGE="${IMAGE%:*}:prev"
fi
echo "    imagen: $IMAGE (rollback: $PREV_IMAGE)"

echo "==> Tagging current image as rollback ($PREV_IMAGE)"
HAS_PREVIOUS_IMAGE=0
if prod_run docker image inspect "$IMAGE" >/dev/null 2>&1; then
  prod_run docker tag "$IMAGE" "$PREV_IMAGE"
  HAS_PREVIOUS_IMAGE=1
else
  echo "    (no existing $IMAGE found, skipping)"
fi

# The deployment can fail after app replacement for reasons that the first
# health probe does not cover (cron image, container health or authenticated
# smoke). Restore both consumers and the prior Compose definition in that
# case. Migrations remain additive; after encrypted-only conversion the
# operator must choose a rollback-floor image compatible with the keyring.
ROLLBACK_ARMED=0
rollback_release() {
  deploy_status=$?
  trap - EXIT
  if [ "$deploy_status" -eq 0 ] || [ "$ROLLBACK_ARMED" -ne 1 ]; then
    exit "$deploy_status"
  fi

  set +e
  echo "==> Release verification failed. Rolling back app and cron"
  run_in_prod docker compose logs --tail=50 app cron
  if [ "$CUTOVER_STATE" = "encrypted_only" ]; then
    echo "    encrypted-only DTE cutover detected; automatic rollback to the previous image is refused. Deploy a pinned compatible rollback floor with the keyring retained."
  elif [ "$CUTOVER_STATE" = "unknown" ]; then
    echo "    DTE cutover state could not be verified; automatic rollback is refused. Choose a compatible rollback floor manually."
  elif [ "$HAS_PREVIOUS_IMAGE" -eq 1 ]; then
    prod_run docker tag "$PREV_IMAGE" "$IMAGE"
    if [ -n "$compose_backup" ] && prod_run test -f "$compose_backup"; then
      prod_run cp "$compose_backup" "$PROD_DIR/docker-compose.yml"
    fi
    run_in_prod docker compose up -d --no-deps --force-recreate app
    run_in_prod docker compose up -d --no-deps --force-recreate cron
    sleep 5
    if prod_run curl -sf http://127.0.0.1:${APP_HOST_PORT}/api/health; then
      echo "    rollback restored $PREV_IMAGE"
    else
      echo "    rollback healthcheck also failed; manual intervention required."
      run_in_prod docker compose logs --tail=50 app cron
    fi
  else
    echo "    no previous image exists; manual intervention required."
  fi
  exit "$deploy_status"
}
trap rollback_release EXIT

dump_production_database() {
  dump_file="$PROD_DIR/backups/prod-$(date +%F-%H%M).dump"
  # El respaldo se queda EN prod, que es donde sirve para el rollback; por eso
  # el `>` va dentro del shell remoto y no acá.
  prod_sh "cd $(printf '%q' "$PROD_DIR") && docker compose exec -T db pg_dump -U $(printf '%q' "$PROD_DB_USER") -Fc $(printf '%q' "$PROD_DB_NAME") > $(printf '%q' "$dump_file")"
  echo "    saved: $PROD_SSH:$dump_file ($(prod_run du -h "$dump_file" | cut -f1))"
}

run_timed "Dumping production database" dump_production_database

# El estilo del mapa GPS se inlinea en el build (Dockerfile): se toma del .env
# de prod.
PROD_MAP_STYLE_URL="$(prod_env_value NEXT_PUBLIC_MAP_STYLE_URL)"
if [ -z "$PROD_MAP_STYLE_URL" ]; then
  echo "    AVISO: NEXT_PUBLIC_MAP_STYLE_URL no está en $PROD_DIR/.env; el mapa GPS no se mostrará en producción."
fi

# Se compila ACÁ, sin Docker: scripts/build-image-artifacts.mjs arma el contexto
# con las reglas de .dockerignore y corre tal cual los RUN de las etapas
# `bundles` y `build` del Dockerfile (en deploy:dev, también `deps-target`).
# Pasa por el guardián de recursos para tomar su lock: `next build` usa 8 GB de
# heap y otra sesión podría lanzar vitest o un typecheck encima.
SEED_DEV_IMAGE="${IMAGE}-seed-dev"
seed_dev_flag=""
if [ "$BUILD_SEED_DEV" = 1 ]; then seed_dev_flag="--target-deps"; fi
run_timed "Compilando en esta máquina ($(pwd))" bash scripts/run-resource-guard.sh node scripts/build-image-artifacts.mjs \
  --work "$BUILD_WORK" \
  --target-arch "${TARGET_PLATFORM#linux/}" \
  $seed_dev_flag \
  --build-arg BODEGA_BUILD_SKIP_TYPECHECK=1 \
  --build-arg NEXT_PUBLIC_MAP_STYLE_URL="$PROD_MAP_STYLE_URL" \
  --build-arg BODEGA_BUILD_SHA="$(git rev-parse --short=12 HEAD)"

# Lo compilado viaja por rsync a $SHIP_DIR, en el servidor. La carpeta persiste
# entre deploys, así que sólo viajan los archivos que cambiaron (antes viajaba
# la imagen: ~700 MB con `docker save`, o las capas nuevas por un registro
# efímero). El `-e` de rsync admite comillas simples pero no `\`: cada opción de
# ssh va entre comillas simples (ninguna trae una).
rsync_ssh_command() {
  local command="ssh" option
  for option in "${prod_ssh_opts[@]}"; do
    command="$command '$option'"
  done
  printf '%s' "$command"
}

rsync_to_prod() {
  "$RSYNC_BIN" -a --delete --compress -e "$(rsync_ssh_command)" "$@"
}

ship_build_to_prod() {
  prod_run mkdir -p "$SHIP_DIR/build/app/.next" "$SHIP_DIR/bundles/out" "$SHIP_DIR/empty"
  rsync_to_prod "$BUILD_WORK/context/Dockerfile" "$PROD_SSH:$SHIP_DIR/Dockerfile"
  rsync_to_prod "$BUILD_WORK/context/.next/standalone/" "$PROD_SSH:$SHIP_DIR/build/app/.next/standalone/"
  rsync_to_prod "$BUILD_WORK/context/.next/static/" "$PROD_SSH:$SHIP_DIR/build/app/.next/static/"
  rsync_to_prod "$BUILD_WORK/out/" "$PROD_SSH:$SHIP_DIR/bundles/out/"
}

# La etapa `dev` copia el contexto entero (`COPY . .`) y las dependencias de
# linux que dejó `deps-target`.
ship_seed_dev_to_prod() {
  prod_run mkdir -p "$SHIP_DIR/context" "$SHIP_DIR/deps-target/app"
  rsync_to_prod --exclude=/node_modules --exclude=/.next "$BUILD_WORK/context/" "$PROD_SSH:$SHIP_DIR/context/"
  rsync_to_prod "$BUILD_WORK/deps-target/app/node_modules/" "$PROD_SSH:$SHIP_DIR/deps-target/app/node_modules/"
}

# El servidor arma la etapa pedida del MISMO Dockerfile. `--build-context
# <etapa>=<carpeta>` reemplaza esa etapa por lo que se compiló acá, así que allá
# sólo corren apk, adduser y el chequeo de binarios de `prod` (o el apk de
# `dev`): Node no compila nada en el servidor. `default` es el builder del
# daemon: la imagen queda cargada sin exportarla.
build_image_on_prod() {
  local target="$1" tag="$2" context="$3"
  shift 3
  prod_sh "cd $(printf '%q' "$SHIP_DIR") && docker buildx build --builder default --target $(printf '%q' "$target") --tag $(printf '%q' "$tag") --load --progress=plain $* -f Dockerfile $(printf '%q' "$context")"
}

run_timed "Enviando lo compilado a $PROD_SSH:$SHIP_DIR" ship_build_to_prod
run_timed "Armando la imagen en $PROD_SSH ($IMAGE)" build_image_on_prod prod "$IMAGE" empty \
  --build-context build=build --build-context bundles=bundles

# El seed de dev corre desde la etapa `dev` (tsx + fuente, sin `next build`).
# Se arma sólo en deploy:dev; deploy:prod no entra a esta rama.
if [ "$BUILD_SEED_DEV" = 1 ]; then
  run_timed "Enviando el contexto y las dependencias de seed-dev" ship_seed_dev_to_prod
  run_timed "Armando la imagen seed-dev en $PROD_SSH" build_image_on_prod dev "$SEED_DEV_IMAGE" context \
    --build-context deps-target=deps-target
fi

# Read-only y sin depender de las columnas de proyección, así que corre antes
# de migrar: deja en el log del deploy cuánta deriva OC-factura traía la base.
run_timed "Diagnóstico de conciliación OC-factura (previo a migrar)" run_in_prod docker compose run --rm preflight-invoice-reconciliation

# También de sólo lectura y también antes de migrar: deja en el log cuántas
# transacciones con odómetro trae el detalle ya guardado, cuántas patentes no
# resuelven a un equipo y cuántas lecturas regresivas arrastra el histórico. Es
# la cifra con la que se contrasta el backfill de más abajo.
# Este diagnóstico además corta: si el dato contradice una invariante
# estructural (identidades partidas, proveedor desconocido, lotes duplicados) sale
# distinto de cero y el deploy se detiene acá, con el pg_dump ya hecho y sin
# migrar nada. La deuda operativa —pendientes del proveedor, odómetros
# regresivos, la misma carga en dos lotes tras un traslado— sólo se informa. `SKIP_FUEL_PREFLIGHT_GATE=1` fuerza el
# paso, que es lo que se necesita cuando el deploy trae justamente el arreglo.
run_timed "Diagnóstico de integraciones de combustible (previo a migrar)" \
  run_in_prod docker compose run --rm -e "SKIP_FUEL_PREFLIGHT_GATE=$SKIP_FUEL_PREFLIGHT_GATE" preflight-fuel-integrations

run_timed "Applying migrations" run_in_prod docker compose run --rm migrate

# Los tres pasos de tallas van en este orden y no en otro:
#
#   1. `size_catalog` al día: de esta tabla sale la familia `ropa` que el paso 3
#      exige, así que sin esto el backfill no encuentra ninguna familia.
#   2. Conciliar duplicados: deja una sola variante por talla antes de que el
#      paso 3 mire qué tallas existen. Al revés, el backfill contaría una talla
#      duplicada como presente y el duplicado seguiría vivo.
#   3. Completar el rango de ropa.
run_timed "Sincronizando el catálogo de tallas" run_in_prod docker compose run --rm seed-size-catalog

# Da de baja las variantes que son la misma talla física escrita de dos formas
# (`N41` junto a `T41`, `L` junto a `T/L`) o duplicadas de plano. Sólo toca las
# que no tienen stock ni historial; las que participaron de una operación las
# informa y las salta. Se desactiva, no se borra: revertir es un UPDATE, y cada
# baja queda en el audit log con la variante que la absorbió.
run_timed "Conciliando variantes duplicadas por talla" run_in_prod docker compose run --rm reconcile-epp-duplicate-sizes

# Completa S/M/L/XL/2XL/3XL —el rango que el negocio realmente compra— en toda
# familia EPP que declare `size_family = 'ropa'`.
# Idempotente: familias completas o de otra familia de tallas no se tocan.
run_timed "Completando el rango de tallas de ropa EPP" run_in_prod docker compose run --rm backfill-epp-clothing-sizes

# Las prendas EPP llevan logo siempre: `Logo: Con logo` en cada variante de las
# prendas y en sus ítems de solicitud que aún no tienen OC. Va después de las
# tallas para que las variantes recién creadas ya existan (igual nacen con el
# Logo: la clonación aplica la regla). Idempotente: desde el segundo deploy no
# escribe nada. El resumen JSON queda en el log del deploy, con los duplicados
# por talla que hay que unificar a mano.
run_timed "Marcando con logo las prendas EPP" run_in_prod docker compose run --rm backfill-epp-logo

# El backfill recalcula tanto OC nunca proyectadas como huellas de una versión
# anterior. La versión 2 introduce estados parciales, así que conservar una
# huella v1 dejaría la pantalla y la cola con semántica antigua. El prefijo del
# conteo es `INVOICE_RECONCILIATION_VERSION`: al subirla, súbelo acá (lo exige
# deploy-workflow.test.ts); con un prefijo viejo el backfill corre en cada deploy.
# También cuenta las OC con líneas de DTE que nunca tuvieron reparto: cada
# recálculo intenta repartirlas con evidencia (invoice-line-auto-link.ts), y sin
# esto las facturas ya cargadas esperarían a que alguien tocara su OC. Una línea
# que sigue ambigua vuelve a contar, así que el backfill corre mientras quede
# alguna; es barato (decenas de OC) y no escribe lo que no puede repartir.
echo "==> Proyección de conciliación OC-factura"
pending_reconciliation="$(run_in_prod docker compose exec -T db psql -U "$PROD_DB_USER" -d "$PROD_DB_NAME" -tAc "SELECT COUNT(*) FROM purchase_orders po WHERE (po.invoice_reconciliation_fingerprint IS NULL OR po.invoice_reconciliation_fingerprint NOT LIKE 'v3:%' OR EXISTS (SELECT 1 FROM purchase_order_invoice_items ii JOIN purchase_order_invoices i ON i.id = ii.invoice_id AND i.voided_at IS NULL WHERE i.purchase_order_id = po.id AND ii.source_dte_document_item_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM purchase_order_invoice_item_allocations a WHERE a.invoice_item_id = ii.id) AND NOT EXISTS (SELECT 1 FROM audit_log al WHERE al.entity_type = 'purchase_order_invoice_item_allocation' AND al.entity_id = ii.id))) AND EXISTS (SELECT 1 FROM purchase_order_invoices poi WHERE poi.purchase_order_id = po.id AND poi.voided_at IS NULL)" 2>/dev/null | tr -d '[:space:]' || true)"
case "$pending_reconciliation" in
  ''|*[!0-9]*)
    echo "    no se pudo contar OC pendientes; se ejecuta el backfill igual (es idempotente)"
    pending_reconciliation=1
    ;;
esac
if [ "$pending_reconciliation" -gt 0 ]; then
  echo "    $pending_reconciliation OC sin recalcular; ejecutando backfill"
  run_timed "Proyección de conciliación OC-factura" run_in_prod docker compose run --rm backfill-invoice-reconciliation
else
  echo "    proyección al día; backfill omitido"
fi

# La señal "el proveedor cita esta OC" sale del XML, y los DTE sincronizados
# antes de que existiera la columna la tienen sin leer. `referenced_order_codes`
# NULL significa exactamente eso —cadena vacía es "se leyó y no citaba nada"—,
# así que contar NULL con XML en disco es contar trabajo real pendiente.
echo "==> Referencias a OC en los DTE del histórico"
pending_dte_refs="$(run_in_prod docker compose exec -T db psql -U "$PROD_DB_USER" -d "$PROD_DB_NAME" -tAc "SELECT COUNT(*) FROM dte_documents WHERE referenced_order_codes IS NULL AND xml_path IS NOT NULL" 2>/dev/null | tr -d '[:space:]' || true)"
case "$pending_dte_refs" in
  ''|*[!0-9]*)
    echo "    no se pudo contar DTE pendientes; se ejecuta el backfill igual (es idempotente)"
    pending_dte_refs=1
    ;;
esac
if [ "$pending_dte_refs" -gt 0 ]; then
  echo "    $pending_dte_refs DTE con XML sin examinar; ejecutando backfill"
  run_timed "Referencias a OC en los DTE del histórico" run_in_prod docker compose run --rm backfill-dte-order-refs
else
  echo "    referencias al día; backfill omitido"
fi

# Antes de levantar la app: una regla que no existe como
# fila no dispara aunque su detector esté en el código, y el cron de detección
# corre a las 05:00 — sin este paso, el primer día tras el deploy no se detecta
# nada nuevo.
run_timed "Catálogo de reglas de anomalía de combustible" run_in_prod docker compose run --rm seed-fuel-anomaly-rules

run_timed "Syncing RBAC permissions from module manifests" run_in_prod docker compose run --rm sync-rbac

# Las decisiones de la jefatura de prevención sobre el programa 2026 —retiros,
# corresponsables, textos y qué actividades se miden por cobertura— son datos
# del programa, no del código. Estuvieron escritas y sin aplicar entre agosto y
# septiembre de 2026 justamente porque dependían de que alguien se acordara de
# correr el script: acá dejan de depender de eso.
#
# Va antes del catálogo de inspecciones porque decide qué actividades siguen
# vivas, y antes del swap porque la app debe levantar con el programa ya
# depurado. No aborta el deploy si el programa todavía no existe o ya está
# firmado (PDTP_DECISIONS_DEPLOY_MODE); sí lo aborta si falla por otra razón.
run_timed "Aplicando decisiones de catálogo del PDTP" run_in_prod docker compose run --rm apply-pdtp-catalog-decisions

# Qué faenas operan el programa y qué actividades no les aplican dentro de las
# que sí lo operan. Sin esto `pdtp_program_worksites` queda vacío y la regla
# del motor es "sin membresía declarada, todas las faenas activas": las 81
# actividades quedarían exigibles también en Oficina Central. Va después de las
# decisiones de catálogo (que deciden qué actividades siguen vivas, para no
# intentar excluir una ya retirada) y antes del diagnóstico de cableado, que
# debe reportar sobre la membresía ya declarada. No aborta el deploy si el
# programa todavía no existe, no hay administrador, o ya está firmado
# (PDTP_WORKSITE_SCOPE_DEPLOY_MODE).
run_timed "Declarando el alcance por faena del PDTP" run_in_prod docker compose run --rm apply-pdtp-worksite-scope

# Después de las decisiones de catálogo: primero se decide qué actividades viven,
# luego se declara qué registro acredita cada una.
# Antes que el dato del PDTP: los tipos documentales son el catálogo donde la
# N°43 y la N°36 declaran su número, así que Documentación SST es prerrequisito
# y no al revés.
run_timed "Sembrando el catálogo de Documentación SST" run_in_prod docker compose run --rm apply-sst-taxonomy

# El plan de emergencia de cada faena, en borrador. Es lo que permite que la
# N°84 declare su número y, con eso, que el programa anual pueda activarse.
# Aprobarlo NO se automatiza: el servicio exige que quien aprueba no sea quien
# creó, y aprobar es el acto que acredita la N°83.
run_timed "Sembrando el plan de emergencia de cada faena" run_in_prod docker compose run --rm seed-emergency-plans

run_timed "Declarando el dato de cursos, planes y campañas del PDTP" run_in_prod docker compose run --rm apply-pdtp-program-data

# Después de los retiros: clasifica sólo lo que sigue activo, así que correrlo
# antes dejaría clasificada una actividad que el paso anterior acaba de retirar.
run_timed "Clasificando las actividades del PDTP por mecanismo" run_in_prod docker compose run --rm apply-pdtp-mechanisms

# Los 8 objetivos del programa 2026 (RE-36) y su asignación por número de
# actividad. Después de los retiros: una actividad retirada por decisión de
# catálogo igual recibe su objetivo (se conserva por trazabilidad), pero no
# tiene sentido asignar antes de que el catálogo termine de decidir qué existe.
# Corre antes de firmar el programa a propósito: así los objetivos entran en la
# huella firmada desde la primera versión y no generan drift más adelante.
run_timed "Declarando los objetivos del PDTP 2026" run_in_prod docker compose run --rm apply-pdtp-objectives

# Después de los retiros y de la clasificación: sin SLA ni evidencia mínima en
# las actividades a demanda, el programa no se puede ni enviar a revisión
# (`pdtpSubmitReviewBlockers`). No aborta el deploy si el programa todavía no
# existe o ya está firmado (PDTP_DEMAND_SLAS_DEPLOY_MODE).
run_timed "Declarando el SLA de las actividades a demanda del PDTP" run_in_prod docker compose run --rm apply-pdtp-demand-slas

# La carpeta de requisitos legales de la N°19: sin ella el programa no se puede
# enviar a revisión (`getPdtpLegalFolderBlockers`). Sólo siembra una carpeta
# vacía; no aborta el deploy si el programa no existe o ya está firmado
# (PDTP_LEGAL_FOLDER_DEPLOY_MODE).
run_timed "Declarando la carpeta de requisitos legales del PDTP" run_in_prod docker compose run --rm apply-pdtp-legal-folder

# Idempotente y antes del swap: si falla, el deploy aborta con la app anterior
# todavía en pie. Va acá y no después porque la app debe levantar con el
# catálogo ya cableado — una plantilla sin `pdtpActivityNumbers` ejecuta la
# inspección sin acreditar nada en el programa anual.
run_timed "Instalando el catálogo de inspecciones cableado al PDTP" run_in_prod docker compose run --rm seed-inspection-templates

# Informe, no compuerta: deja en el log del deploy qué actividades quedaron sin
# instrumento vigente y qué plantillas vigentes se están ejecutando sin declarar
# ninguna. Aprobar un instrumento es un acto de una persona y no se automatiza;
# lo que sí se automatiza es que nadie pueda decir que no lo sabía.
run_timed "Diagnóstico del cableado de acreditación del PDTP" run_in_prod docker compose run --rm preflight-pdtp-wiring

# Al final de los pasos del PDTP: reprocesa los eventos de cumplimiento que
# quedaron pending/error en pdtp_fulfillment_events — un hecho ocurrido con el
# programa en borrador o un mapeo que se acaba de corregir en los pasos
# anteriores. Idempotente; nunca aborta el deploy por su cuenta.
# En segundo plano (`-d`): con el programa sin activar reintenta y falla evento
# por evento, y bloqueaba el deploy 1m31s (2026-12-11). El cron diario
# `pdtp-daily-reconcile` hace lo mismo, así que su resumen ya no sale en este
# log: lo que siga pendiente queda en pdtp_fulfillment_events con su error.
run_timed "Reconciliando eventos de cumplimiento pendientes del PDTP (en segundo plano)" run_in_prod docker compose run -d --rm reconcile-pdtp-fulfillment-events

# Datos de demostración: sólo en dev. `deploy:dev` fija DEPLOY_LABEL=dev y
# un PROD_DIR distinto de /srv/plataforma; `deploy:prod` usa el path de
# producción y este bloque no se ejecuta, aunque herede DEPLOY_LABEL=dev.
# El servicio seed-dev recibe además -e DEPLOY_LABEL=dev y su guard rechaza
# cualquier base llamada bodega/prod, así que no hay camino accidental a prod.
# Va al final de las etapas de datos para que el seed encuentre el catálogo
# PDTP, los roles y las faenas ya reconciliadas.
if [ "${DEPLOY_LABEL:-}" = "dev" ] && [ "${PROD_DIR%/}" != "/srv/plataforma" ]; then
  run_timed "Sembrando datos de demostración (solo dev)" run_in_prod env SEED_DEV_IMAGE="$SEED_DEV_IMAGE" docker compose --profile seed run --rm -e DEPLOY_LABEL=dev seed-dev
fi

# The durable database marker, not merely a host env var, determines whether
# the immediately previous image is safe. A failed probe is deliberately
# conservative: after the app has been replaced, an operator must choose a
# known encryption-compatible rollback floor instead of reviving a legacy tag.
CUTOVER_STATE="$(run_in_prod docker compose exec -T db psql -U "$PROD_DB_USER" -d "$PROD_DB_NAME" -tAc "SELECT CASE WHEN EXISTS (SELECT 1 FROM system_settings WHERE key = 'dte.encryption_mode' AND value = 'encrypted_only') THEN 'encrypted_only' ELSE 'compat' END" 2>/dev/null | tr -d '[:space:]' || true)"
if [ "$CUTOVER_STATE" != "compat" ] && [ "$CUTOVER_STATE" != "encrypted_only" ]; then
  CUTOVER_STATE="unknown"
fi
echo "==> DTE cutover state: $CUTOVER_STATE"

ROLLBACK_ARMED=1
run_timed "Recreating app container" run_in_prod docker compose up -d --no-deps --force-recreate app

check_app_health() {
  sleep 5
  # El puerto del host está publicado sólo en loopback, así que el curl corre allá.
  prod_run curl -sf http://127.0.0.1:${APP_HOST_PORT}/api/health
}

run_timed "Health check" check_app_health
run_timed "Recreating cron container" run_in_prod docker compose up -d --no-deps --force-recreate cron

check_cron_health() {
  app_containers=$(run_in_prod docker compose ps -q app | tr -d '\r')
  cron_containers=$(run_in_prod docker compose ps -q cron | tr -d '\r')
  test -n "$app_containers"
  test -n "$cron_containers"
  # Todas las réplicas app deben llevar el mismo release compatible con sobres
  # antes de que un operador pueda ejecutar el corte. Cron queda deliberadamente
  # singleton: escalarlo duplicaría las sincronizaciones programadas.
  for app_container in $app_containers; do
    test "$(prod_run docker inspect --format '{{.Config.Image}}' "$app_container" | tr -d '\r')" = "$IMAGE"
  done
  set -- $cron_containers
  test "$#" -eq 1
  cron_container="$1"
  test "$(prod_run docker inspect --format '{{.Config.Image}}' "$cron_container" | tr -d '\r')" = "$IMAGE"
  for attempt in $(seq 1 12); do
    if [ "$(prod_run docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cron_container" | tr -d '\r')" = "healthy" ]; then
      break
    fi
    sleep 5
  done
  test "$(prod_run docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cron_container" | tr -d '\r')" = "healthy"
}

run_timed "Cron health check" check_cron_health
# Read-only protected evaluator smoke. It does not call either sync route and
# keeps CRON_SECRET inside the app container process.
run_protected_cron_smoke() {
  run_in_prod docker compose exec -T app node -e '
    const secret = process.env.CRON_SECRET
    if (!secret) process.exit(1)
    fetch("http://127.0.0.1:3000/api/cron/dte-sync-health", { headers: { Authorization: `Bearer ${secret}` } })
      .then(async (response) => {
        const body = await response.json().catch(() => null)
        if (!response.ok || !body || typeof body.code !== "string") process.exit(1)
      })
      .catch(() => process.exit(1))
  '
}
run_timed "Protected cron smoke" run_protected_cron_smoke
ROLLBACK_ARMED=0
trap - EXIT
echo
echo "Deploy complete ($DEPLOY_LABEL): app and cron use $IMAGE."

# Cada deploy carga una imagen completa en el servidor y deja la anterior
# tagueada como `:prev`. Ya no hay un daemon compartido con este checkout que
# recicle capas, así que sin esto /var/lib/docker crece ~700 MB por despliegue.
# `prune` sin `-a` sólo borra imágenes sin tag: `:latest` y `:prev` quedan.
echo "==> Limpiando capas huérfanas en el servidor"
prod_run docker image prune -f | tail -1
# La imagen se arma allá: la caché de build del daemon guarda las capas COPY de
# cada deploy (~600 MB). Se poda lo que no se usó en 3 días; la capa de apk,
# que se reusa en cada armado, queda. Una poda fallida no tumba la release.
prod_run docker buildx prune --builder default -f --filter until=72h | tail -1 \
  || echo "    AVISO: no se pudo podar la caché de build del servidor"

# Lo único que se comprueba desde fuera. Todo el smoke anterior corre DENTRO del
# servidor, así que no distingue "la release está sana" de "el túnel publica esta
# release": con cloudflared caído en prod —o todavía vivo en el box viejo— el
# deploy pasaba verde igual.
if [ -z "$PROD_PUBLIC_URL" ]; then
  echo "==> Smoke público omitido: $DEPLOY_LABEL no declara URL pública (DEV_PUBLIC_URL)"
fi
echo "==> Smoke público a través del túnel (${PROD_PUBLIC_URL:-sin URL})"
public_smoke_ok=0
[ -z "$PROD_PUBLIC_URL" ] && public_smoke_ok=1
for attempt in $( [ -n "$PROD_PUBLIC_URL" ] && seq 1 6); do
  if curl -sf --max-time 20 "$PROD_PUBLIC_URL/api/health" >/dev/null; then
    public_smoke_ok=1
    break
  fi
  sleep 5
done
if [ "$public_smoke_ok" -ne 1 ]; then
  echo
  echo "ERROR: la release está arriba en el servidor (health y cron pasaron allá),"
  echo "       pero $PROD_PUBLIC_URL/api/health no responde 200 desde fuera."
  echo "       Eso apunta al borde, no a la aplicación. Revisa:"
  echo "         systemctl status cloudflared   # en el servidor de producción"
  echo "         systemctl status cloudflared   # y que NO esté vivo en el box viejo"
  echo "       No se hace rollback: la imagen nueva ya se verificó del lado del servidor."
  exit 1
fi
[ -n "$PROD_PUBLIC_URL" ] && echo "    200 OK desde fuera"

# `backup-scheduler` vive bajo `profiles: ["backup"]`, así que ningún `up` sin
# `--profile backup` lo crea ni lo actualiza. El deploy no lo tocaba: hasta el
# 2026-10-21 producción pasó semanas sin el contenedor —sin respaldo diario— y
# con el BACKUP_HOST_PATH en root:root, donde el uid 1001 no puede escribir, sin
# que un solo deploy lo notara. Va después del rollback a propósito: un
# scheduler roto no invalida la release, pero el deploy no termina en verde.
start_backup_scheduler() {
  run_in_prod docker compose --profile backup up -d --no-deps --force-recreate backup-scheduler
}

check_backup_scheduler() {
  scheduler_containers=$(run_in_prod docker compose --profile backup ps -q backup-scheduler | tr -d '\r')
  set -- $scheduler_containers
  test "$#" -eq 1
  scheduler_container="$1"
  test "$(prod_run docker inspect --format '{{.Config.Image}}' "$scheduler_container" | tr -d '\r')" = "$IMAGE"
  # El scheduler espera a /api/health y sale si no responde; tras ese margen
  # tiene que seguir corriendo, no reiniciándose.
  sleep 10
  test "$(prod_run docker inspect --format '{{.State.Status}}' "$scheduler_container" | tr -d '\r')" = "running"
  # Mismo montaje y mismo uid que `app`: si acá no se escribe, tampoco funciona
  # el botón de Administración › Respaldos.
  run_in_prod docker compose --profile backup exec -T backup-scheduler sh -c 'test -w "$BACKUP_DIR"'
}

run_timed "Levantando el respaldo programado (backup-scheduler)" start_backup_scheduler
if ! run_timed "Verificando el respaldo programado" check_backup_scheduler; then
  echo
  echo "ERROR: la release quedó arriba, pero el respaldo diario no está operativo."
  echo "       backup-scheduler no corre con $IMAGE o no puede escribir en BACKUP_DIR."
  echo "       Revisa en el servidor:"
  echo "         docker compose --profile backup logs --tail=50 backup-scheduler"
  echo "         ls -ld \"\$BACKUP_HOST_PATH\"   # debe ser 1001:1001 (sudo chown 1001:1001 ...)"
  echo "       No se hace rollback: la aplicación no depende del scheduler."
  exit 1
fi

# Lector local de letra manuscrita (Reportes de turno, 2026-12-10). Va al final
# y fuera del rollback: la app no depende de él (si no responde, el encabezado
# se teclea como antes), así que nada de esto revierte ni pone en rojo una
# release sana. Devuelve 0 si quedó listo o se omitió a propósito, y 1 si lo
# intentó y no quedó, con el motivo.
deploy_paper_reader() {
  if [ "$PAPER_READER_DEPLOY" != "1" ]; then
    echo "    omitido en $DEPLOY_LABEL (PAPER_READER_DEPLOY=${PAPER_READER_DEPLOY:-vacío})"
    return 0
  fi
  local url
  url="$(prod_env_value PAPER_READER_URL)"
  case "$(printf '%s' "$url" | tr '[:upper:]' '[:lower:]')" in
    off|false|0|no|apagado)
      echo "    apagado en el .env del servidor (PAPER_READER_URL=$url)"
      return 0
      ;;
    ""|*lector-manuscrito*) ;;
    *)
      echo "    PAPER_READER_URL apunta a otro lector ($url): no se levanta el local"
      return 0
      ;;
  esac

  # Ya corriendo, su memoria ya está tomada; si no, que quepa sin ahogar a prod.
  local running free_mb
  running="$(run_in_prod docker compose --profile lector ps -q --status running lector-manuscrito | tr -d '\r')"
  if [ -z "$running" ]; then
    free_mb="$(prod_sh "awk '/^MemAvailable:/ {print int(\$2 / 1024)}' /proc/meminfo" | tr -d '\r')"
    if ! [ "${free_mb:-0}" -ge "$PAPER_READER_MIN_FREE_MB" ] 2>/dev/null; then
      echo "    el servidor tiene ${free_mb:-?} MB disponibles y el lector pide $PAPER_READER_MIN_FREE_MB: no se levanta"
      return 1
    fi
  fi

  # La primera vez baja ≈1,9 GB de huggingface.co; después sólo confirma.
  if ! run_in_prod docker compose --profile lector run --rm install-paper-reader-model; then
    echo "    no se pudo instalar el modelo (¿el servidor llega a huggingface.co?)"
    return 1
  fi
  # Sin --force-recreate: si nada cambió no recarga el modelo.
  if ! run_in_prod docker compose --profile lector up -d lector-manuscrito; then
    echo "    no se pudo levantar lector-manuscrito (¿el servidor llega a ghcr.io?)"
    return 1
  fi
  # Lo que importa es que la APP lo vea, con la URL que la app tiene.
  local attempt
  for attempt in $(seq 1 "$PAPER_READER_READY_ATTEMPTS"); do
    if run_in_prod docker compose exec -T app node -e '
      const url = process.env.PAPER_READER_URL
      if (!url) process.exit(1)
      fetch(url.replace(/\/+$/, "") + "/health", { signal: AbortSignal.timeout(5000) })
        .then((response) => process.exit(response.ok ? 0 : 1), () => process.exit(1))
    '; then
      echo "    la app ve el lector (intento $attempt)"
      return 0
    fi
    sleep "$PAPER_READER_READY_SLEEP"
  done
  echo "    lector-manuscrito no respondió a la app en $((PAPER_READER_READY_ATTEMPTS * PAPER_READER_READY_SLEEP)) s"
  return 1
}

if ! run_timed "Lector de letra manuscrita (modelo y servicio)" deploy_paper_reader; then
  echo
  echo "AVISO: la release quedó arriba, pero el lector de letra manuscrita no."
  echo "       Las páginas se cargan igual y el encabezado se teclea. Revisa en el servidor:"
  echo "         docker compose --profile lector logs --tail=50 lector-manuscrito"
  echo "       El próximo deploy lo reintenta; a mano:"
  echo "         docker compose --profile lector run --rm install-paper-reader-model"
  echo "         docker compose --profile lector up -d lector-manuscrito"
fi

# Servicio de Peajes. Igual que el lector: al final y fuera del rollback, porque
# la aplicación no depende de él (sin el servicio las consultas esperan en la cola y
# la pantalla lo avisa). Si la imagen nueva no se arma, sigue corriendo la anterior.
deploy_peajes() {
  if [ "$PEAJES_DEPLOY" != "1" ]; then
    echo "    omitido en $DEPLOY_LABEL (PEAJES_DEPLOY=${PEAJES_DEPLOY:-vacío})"
    return 0
  fi

  local running free_mb
  running="$(run_in_prod docker compose --profile peajes ps -q --status running peajes | tr -d '\r')"
  if [ -z "$running" ]; then
    free_mb="$(prod_sh "awk '/^MemAvailable:/ {print int(\$2 / 1024)}' /proc/meminfo" | tr -d '\r')"
    if ! [ "${free_mb:-0}" -ge "$PEAJES_MIN_FREE_MB" ] 2>/dev/null; then
      echo "    el servidor tiene ${free_mb:-?} MB disponibles y el servicio pide $PEAJES_MIN_FREE_MB: no se levanta"
      return 1
    fi
  fi

  # La primera vez instala Chrome, Firefox y Python; después sólo cambia el worker.
  if ! build_image_on_prod peajes "${IMAGE}-peajes" empty --build-context bundles=bundles; then
    echo "    no se pudo armar la imagen (¿el servidor llega a dl.google.com, github.com y pypi.org?)"
    return 1
  fi
  if ! run_in_prod docker compose --profile peajes up -d peajes; then
    echo "    no se pudo levantar el servicio"
    return 1
  fi
  sleep "$PEAJES_SETTLE_SECONDS"
  running="$(run_in_prod docker compose --profile peajes ps -q --status running peajes | tr -d '\r')"
  if [ -z "$running" ]; then
    echo "    el servicio no se mantuvo en pie"
    return 1
  fi
  echo "    en marcha (la primera vez baja ≈1,7 GB de modelos antes de atender la cola)"
}

if ! run_timed "Servicio de Peajes (imagen y servicio)" deploy_peajes; then
  echo
  echo "AVISO: la release quedó arriba, pero el servicio de Peajes no se actualizó."
  echo "       Las consultas a los portales quedan en espera. Revisa en el servidor:"
  echo "         docker compose --profile peajes logs --tail=50 peajes"
  echo "       El próximo deploy lo reintenta."
fi

echo
echo "==> Verificando Base preventiva 2026..."

# Check if the PDTP base 2026 template is published by querying the DB.
# If not, print instructions for the one-time bootstrap.
BASE_CHECK=$( (run_in_prod docker compose exec -T db psql -U "$PROD_DB_USER" -d "$PROD_DB_NAME" -tAc \
  "SELECT pv.version FROM pdtp_program_templates pt \
   JOIN pdtp_program_template_versions pv ON pv.template_id = pt.id \
   WHERE pt.code = 'base_preventiva_2026' AND pt.is_active = true \
   ORDER BY pv.version DESC LIMIT 1" 2>/dev/null) || echo "")

if [ -z "$BASE_CHECK" ]; then
  echo "  ⚠️  Base preventiva 2026 NO PUBLICADA."
  echo
  echo "  Ejecuta el bootstrap UNA SOLA VEZ desde el checkout:"
  echo
  echo "    BOOTSTRAP_USER_ID=<admin-uuid> \\"
  echo "    PUBLISH_REFERENCE=true \\"
  echo "    DATABASE_URL=postgres://...  \\"
  echo "    npx tsx scripts/pdtp-bootstrap-prod.ts"
  echo
  echo "  O desde docker compose (mismo directorio que este script):"
  echo
  echo "    BOOTSTRAP_USER_ID=<admin-uuid> \\"
  echo "    docker compose --profile bootstrap run --rm bootstrap-pdtp"
  echo
  echo "  BOOTSTRAP_USER_ID debe ser el UUID de un admin global."
  echo "  Después del bootstrap, la UI en /prevencion/pdtp/nuevo"
  echo "  permitirá crear programas anuales normalmente."
  echo
else
  echo "  ✓ Base preventiva 2026 publicada (v${BASE_CHECK})."
fi

echo "==> Total deploy time: $(format_duration "$((SECONDS - DEPLOY_STARTED_SECONDS))")"
