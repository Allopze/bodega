import { readdirSync, readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { INVOICE_RECONCILIATION_VERSION } from "@/lib/services/purchasing-module/invoice-reconciliation"

const repoRoot = process.cwd()

const BILLING_RUNTIME_ENV_KEYS = [
  "CRON_SECRET",
  "DTE_PORTAL_BASE_URL",
  "DTE_PORTAL_RUT_USR",
  "DTE_PORTAL_RUT_EMP",
  "DTE_PORTAL_CLAVE",
  "DTE_PORTAL_CODEMP",
  "DTE_SYNC_IMPORTER_EMAIL",
  "DTE_SYNC_DELAY_MS",
  "DTE_SYNC_ENABLED",
  "BILLING_SALES_SYNC_ENABLED",
  "BILLING_HISTORY_FLOOR",
  "BILLING_MATCH_AMOUNT_TOLERANCE_CLP",
  "BILLING_MATCH_DATE_WINDOW_DAYS",
  "BILLING_COMPANY_TAX_ID",
  "BILLING_CHIPAX_ENABLED",
  "BILLING_CHIPAX_SYNC_ENABLED",
  "CHIPAX_OPENAPI_URL",
  "CHIPAX_API_BASE_URL",
  "CHIPAX_APP_ID",
  "CHIPAX_SECRET_KEY",
  "CHIPAX_REQUEST_TIMEOUT_MS",
] as const

const DTE_KEYRING_RUNTIME_ENV_KEYS = [
  "DTE_SETTINGS_KEYRING",
  "DTE_SETTINGS_ACTIVE_KEY_ID",
  "DTE_SETTINGS_MODE",
] as const

function appServiceFromCompose(compose: string): string {
  const appService = compose.match(/\n  app:\n([\s\S]*?)(?=\n  [a-z][a-z-]*:\n|$)/)?.[0]
  if (!appService) throw new Error("No se encontró el servicio app en docker-compose.yml")
  return appService
}

function cronServiceFromCompose(compose: string): string {
  const cronService = compose.match(/\n  cron:\n([\s\S]*?)(?=\n  [a-z][a-z-]*:\n|$)/)?.[0]
  if (!cronService) throw new Error("No se encontró el servicio cron en docker-compose.yml")
  return cronService
}

/**
 * La imagen prod lleva `<archivo>` en ./scripts: la etapa `bundles` lo junta en
 * /out/scripts con un solo `cp` (que falla si falta) y `prod` copia /out entero.
 */
function shipsToScripts(dockerfile: string, file: string): boolean {
  const assemble = dockerfile.replace(/\\\n/g, "").split("\n").find((line) => line.startsWith("RUN mkdir -p /out/tessdata"))
  return Boolean(assemble?.includes(` ${file} `) && assemble.includes(" /out/scripts/ "))
    && dockerfile.includes("COPY --from=bundles /out/ ./")
}

function deployFunction(script: string, name: string): string {
  const source = script.match(new RegExp(`^${name}\\(\\) \\{[\\s\\S]*?^\\}`, "m"))?.[0]
  if (!source) throw new Error(`No se encontró ${name} en scripts/deploy-prod.sh`)
  return source
}

function runTimedHarness(command: string) {
  const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
  const source = [
    "set -u -o pipefail",
    deployFunction(deployScript, "format_duration"),
    deployFunction(deployScript, "run_timed"),
    command,
  ].join("\n\n")

  return spawnSync("bash", ["-c", source], { encoding: "utf8" })
}

function resolveProdImageHarness(configuredImages: string) {
  const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
  const source = [
    "set -u -o pipefail",
    deployFunction(deployScript, "resolve_prod_image"),
    `prod_env_value() {
  case "$1" in
    GITHUB_REPOSITORY) printf '%s\\n' 'allopze/bodega' ;;
    IMAGE_TAG) printf '%s\\n' 'latest' ;;
  esac
}`,
    `run_in_prod() { printf '%s\\n' ${configuredImages
      .split("\n")
      .filter(Boolean)
      .map((image) => `'${image}'`)
      .join(" ")}; }`,
    "resolve_prod_image",
    "status=$?",
    'printf "resolved=%s\\n" "${prod_image:-}"',
    "exit $status",
  ].join("\n\n")

  return spawnSync("bash", ["-c", source], { encoding: "utf8" })
}

// Corre las funciones REALES de envío y armado de deploy-prod.sh con rsync, ssh
// y el servidor reemplazados por stubs que registran cada llamada.
function shipHarness(body: string) {
  const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
  const source = [
    "set -u -o pipefail",
    'LOG="$(mktemp)"',
    "PROD_SSH=allopze@ssh.portalchome.cl",
    "SHIP_DIR=.cache/bodega-ship/plataforma",
    "BUILD_WORK=/w",
    'RSYNC_BIN=fake_rsync',
    `prod_ssh_opts=(-o BatchMode=yes -i "/u/.ssh/id_ed25519_chome" -o "ProxyCommand=cloudflared access ssh --hostname %h")`,
    `fake_rsync() { printf 'rsync' >> "$LOG"; printf ' [%s]' "$@" >> "$LOG"; printf '\\n' >> "$LOG"; }`,
    `prod_run() { echo "prod_run $*" >> "$LOG"; }`,
    `prod_sh() { echo "prod_sh $1" >> "$LOG"; }`,
    deployFunction(deployScript, "rsync_ssh_command"),
    deployFunction(deployScript, "rsync_to_prod"),
    deployFunction(deployScript, "ship_build_to_prod"),
    deployFunction(deployScript, "ship_seed_dev_to_prod"),
    deployFunction(deployScript, "build_image_on_prod"),
    body,
    'echo "--- LOG"; cat "$LOG"',
  ].join("\n\n")

  return spawnSync("bash", ["-c", source], { encoding: "utf8", timeout: 20_000 })
}

type PaperReaderScenario = {
  deploy?: string
  url?: string
  running?: boolean
  freeMb?: number
  installOk?: boolean
  /** Intento en que la app empieza a ver el lector; 0 = nunca. */
  healthyAt?: number
}

// Corre el `deploy_paper_reader` REAL con el servidor reemplazado por stubs que
// registran cada llamada.
function paperReaderHarness(scenario: PaperReaderScenario) {
  const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
  const { deploy = "1", url = "", running = false, freeMb = 8000, installOk = true, healthyAt = 1 } = scenario
  const source = [
    "set -u -o pipefail",
    'LOG="$(mktemp)"',
    'STATE="$(mktemp -d)"',
    `PAPER_READER_DEPLOY='${deploy}'`,
    "DEPLOY_LABEL=producción",
    "PAPER_READER_MIN_FREE_MB=4608",
    "PAPER_READER_READY_ATTEMPTS=3",
    "PAPER_READER_READY_SLEEP=0",
    `prod_env_value() { [ "$1" = PAPER_READER_URL ] && printf '%s\\n' '${url}'; return 0; }`,
    `prod_sh() {
  echo "prod_sh $1" >> "$LOG"
  case "$1" in *MemAvailable*) echo ${freeMb} ;; esac
}`,
    `run_in_prod() {
  echo "run_in_prod $*" >> "$LOG"
  case "$*" in
    *"ps -q --status running lector-manuscrito"*) ${running ? "echo c0ffee" : "true"} ;;
    *"run --rm install-paper-reader-model"*) return ${installOk ? 0 : 1} ;;
    *"up -d lector-manuscrito"*) return 0 ;;
    *"exec -T app node"*)
      n=$(( $(cat "$STATE/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$STATE/n"
      [ ${healthyAt} -gt 0 ] && [ "$n" -ge ${healthyAt} ] ;;
  esac
}`,
    deployFunction(deployScript, "deploy_paper_reader"),
    "(set -e; deploy_paper_reader)",
    'echo "status=$?"',
    'echo "--- LOG"; cat "$LOG"',
  ].join("\n\n")
  const result = spawnSync("bash", ["-c", source], { encoding: "utf8", timeout: 20_000 })
  const [out = "", log = ""] = result.stdout.split("--- LOG")
  const calls = log.split("\n").filter(Boolean)
  return {
    status: Number(/status=(\d+)/.exec(out)?.[1] ?? -1),
    out,
    installs: calls.filter((call) => call.includes("install-paper-reader-model")).length,
    ups: calls.filter((call) => call.includes("up -d lector-manuscrito")).length,
    probes: calls.filter((call) => call.includes("exec -T app node")).length,
    memoryChecks: calls.filter((call) => call.includes("MemAvailable")).length,
    calls,
  }
}

describe("deploy workflow", () => {
  // 2026-11-30: `.github/workflows/deploy.yml` se borró. En toda su historia no
  // completó un despliegue (fallaba hasta agosto y después salía `skipped` por el
  // CI rojo), y divergía de este script: otro directorio, sin pasos de datos ni
  // migración. Si el CI quedaba verde, se habría disparado solo.
  it("despliega por un solo camino: ningún workflow de GitHub toca el servidor", () => {
    const workflowsDir = path.join(repoRoot, ".github/workflows")
    for (const file of readdirSync(workflowsDir)) {
      const workflow = readFileSync(path.join(workflowsDir, file), "utf8")
      expect(workflow, file).not.toMatch(/appleboy\/(ssh|scp)-action|docker compose (pull|up)/)
    }
  })

  it("syncs Compose to the production host before the deploy uses it", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    // Producción dejó de compartir el daemon Docker con este checkout, así que
    // el compose viaja por SSH en vez de copiarse en el mismo disco.
    expect(deployScript).toContain('prod_sh "cat > $(printf \'%q\' "$PROD_DIR/docker-compose.yml")" < docker-compose.yml')
    expect(deployScript).toContain("docker-compose-predeploy-")
  })

  it("routes every production-touching command through the SSH helpers", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    // El fallo que esto atrapa es silencioso y caro: un comando que quedó sin
    // redirigir se ejecuta contra el Docker de ESTE box y "tiene éxito"
    // mientras producción, que vive en otra máquina, no se entera.
    expect(deployScript).toContain('ssh "${prod_ssh_opts[@]}" "$PROD_SSH"')
    // El lookahead salta los comentarios: la prohibición es sobre código
    // ejecutable, y el propio script menciona la forma vieja al explicarse.
    expect(deployScript).not.toMatch(/^(?!\s*#).*\(cd "\$PROD_DIR" &&/m)
    expect(deployScript).not.toMatch(/^(?!\s*#)\s*(docker tag|curl -sf http:\/\/127\.0\.0\.1:3000)/m)

    // Esta máquina no tiene Docker (2026-12-14): ningún `docker` corre acá. Lo
    // compilado viaja y la imagen se arma allá; sin eso el despliegue
    // recrearía los contenedores con la imagen anterior.
    expect(deployScript).not.toMatch(/^(?!\s*#)\s*docker\s/m)
    expect(deployScript).toContain('run_timed "Enviando lo compilado a $PROD_SSH:$SHIP_DIR" ship_build_to_prod')
    expect(deployScript).toContain('build_image_on_prod prod "$IMAGE" empty')
  })

  it("uses BuildKit cache mounts and excludes local artifacts from the build context", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const dockerignore = readFileSync(path.join(repoRoot, ".dockerignore"), "utf8")

    expect(dockerfile).toMatch(/^# syntax=docker\/dockerfile:1/)
    expect(dockerfile).toContain("type=cache,id=chome-npm,target=/root/.npm,sharing=locked")
    expect(dockerfile).toContain("type=cache,id=chome-next,target=/app/.next/cache,sharing=locked")
    expect(shipsToScripts(dockerfile, "scripts/backup-pg.sh")).toBe(true)
    for (const ignoredPath of ["docs/", ".venv/", ".vitest-reports/", "artifacts/", "storage/", "*.tsbuildinfo"]) {
      expect(dockerignore).toContain(ignoredPath)
    }
  })

  it("compila en esta máquina sin Docker y reporta pasos con tiempo", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    expect(deployScript).toContain("node scripts/build-image-artifacts.mjs")
    expect(deployScript).toContain('--work "$BUILD_WORK"')
    // El chequeo de tipos corre como paso propio del deploy, así que la imagen
    // no vuelve a correr `tsc` dentro de `next build` (ver el ARG del Dockerfile).
    expect(deployScript).toContain("run_timed \"Chequeo de tipos (previo a construir la imagen)\" env BODEGA_TSC_CHECKERS=\"${BODEGA_TSC_CHECKERS:-2}\" npm run typecheck")
    expect(deployScript).toContain("--build-arg BODEGA_BUILD_SKIP_TYPECHECK=1")
    for (const arg of ["NEXT_PUBLIC_SENTRY_DSN", "NEXT_PUBLIC_MAP_STYLE_URL", "BODEGA_BUILD_SHA"]) {
      expect(deployScript).toContain(`--build-arg ${arg}=`)
    }
    const code = deployScript.split("\n").filter((line) => !/^\s*#/.test(line)).join("\n")
    expect(code).not.toMatch(/\bBUILDER\b|buildx inspect|docker save|ship_image_by_layers/)
    expect(deployScript).toContain("run_timed")
    expect(deployScript).not.toContain('if "$@"; then')
  })

  // 2026-12: el desarrollo pasa a una Ampere A1 (arm64) y prod sigue en x86_64.
  describe("compila para la arquitectura del servidor", () => {
    function platformHarness(body: string) {
      const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
      const source = [
        "set -u -o pipefail",
        "DEPLOY_LABEL=producción",
        deployFunction(deployScript, "docker_platform_for_arch"),
        body,
      ].join("\n\n")
      return spawnSync("bash", ["-c", source], { encoding: "utf8" })
    }

    it("traduce la arquitectura de `uname -m` a la plataforma de Docker", () => {
      const result = platformHarness(`
for arch in x86_64 amd64 aarch64 arm64; do printf '%s=%s\\n' "$arch" "$(docker_platform_for_arch "$arch")"; done
docker_platform_for_arch riscv64; echo "desconocida=$?"`)
      expect(result.stdout).toContain("x86_64=linux/amd64")
      expect(result.stdout).toContain("amd64=linux/amd64")
      expect(result.stdout).toContain("aarch64=linux/arm64")
      expect(result.stdout).toContain("arm64=linux/arm64")
      expect(result.stdout).toContain("desconocida=1")
    })

    it("compila para la arquitectura del servidor y revisa Node y buildx antes de tocar prod", () => {
      const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
      const at = (needle: string) => {
        const index = deployScript.indexOf(needle)
        expect(index, needle).toBeGreaterThanOrEqual(0)
        return index
      }

      expect(deployScript).toContain('prod_arch="$(prod_run uname -m')
      expect(deployScript).toContain('--target-arch "${TARGET_PLATFORM#linux/}"')
      // Node distinto al del Dockerfile o un servidor sin buildx fallarían recién
      // después de sincronizar el compose y volcar la base.
      for (const check of ['case "$(node -v)" in', "if ! prod_run docker buildx version >/dev/null; then"]) {
        expect(at(check)).toBeLessThan(at('echo "==> Syncing versioned Docker Compose definition"'))
        expect(at(check)).toBeLessThan(at('run_timed "Dumping production database" dump_production_database'))
      }
      // Compilar -> enviar -> armar, y todo antes de migrar.
      const compile = at('run_timed "Compilando en esta máquina ($(pwd))"')
      const ship = at('run_timed "Enviando lo compilado a $PROD_SSH:$SHIP_DIR" ship_build_to_prod')
      const assemble = at('run_timed "Armando la imagen en $PROD_SSH ($IMAGE)" build_image_on_prod prod "$IMAGE" empty')
      expect(compile).toBeLessThan(ship)
      expect(ship).toBeLessThan(assemble)
      expect(assemble).toBeLessThan(at("run_in_prod docker compose run --rm migrate"))
      expect(at('build_image_on_prod dev "$SEED_DEV_IMAGE" context')).toBeGreaterThan(assemble)
    })
  })

  it("cuenta la conciliación OC-factura pendiente con la versión vigente de la huella", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
    const pending = deployScript.split("\n").find(line => line.startsWith("pending_reconciliation="))

    // El conteo quedó en `v2:%` cuando la huella pasó a v3: las OC ya
    // proyectadas se contaban como pendientes y el backfill corría siempre.
    expect(pending).toContain(`NOT LIKE 'v${INVOICE_RECONCILIATION_VERSION}:%'`)
    // Mismo universo que el backfill, que ignora facturas anuladas.
    expect(pending).toContain("voided_at IS NULL")
    // Y las líneas de DTE sin reparto ni historia, que el recálculo reparte solo.
    expect(pending).toContain("source_dte_document_item_id IS NOT NULL")
    expect(pending).toContain("entity_type = 'purchase_order_invoice_item_allocation'")
  })

  it("selects the app image even when Compose lists PostgreSQL first", () => {
    const result = resolveProdImageHarness("postgres:16-alpine\nghcr.io/allopze/bodega:latest")

    expect(result.status).toBe(0)
    expect(result.stdout).toContain("resolved=ghcr.io/allopze/bodega:latest")
    expect(result.stdout).not.toContain("resolved=postgres:16-alpine")
  })

  it("fails closed when the expected app image is absent from Compose", () => {
    const result = resolveProdImageHarness("postgres:16-alpine")

    expect(result.status).not.toBe(0)
    expect(result.stdout).toContain("el Compose de prod no configura ghcr.io/allopze/bodega:latest")
  })

  it("gives the Docker production build enough Node heap for TypeScript", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const buildRun = dockerfile.match(
      /RUN --mount=type=cache,id=chome-next,target=\/app\/\.next\/cache,sharing=locked[\s\S]*?npm run build/,
    )?.[0]

    expect(buildRun).toBeDefined()
    expect(buildRun).toContain("NODE_OPTIONS=--max-old-space-size=8192")
  })

  it("bundles application dependencies for every PDTP deploy one-shot", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const scripts = [
      ["seed-pdtp-inspection-templates-2026", "seed-pdtp-inspection-templates"],
      ["apply-pdtp-2026-catalog-decisions", "apply-pdtp-catalog-decisions"],
      ["apply-pdtp-2026-program-data", "apply-pdtp-program-data"],
      ["apply-pdtp-2026-mechanisms", "apply-pdtp-mechanisms"],
      ["apply-pdtp-2026-objectives", "apply-pdtp-objectives"],
      ["apply-pdtp-2026-demand-slas", "apply-pdtp-demand-slas"],
    ] as const

    for (const [script, artifact] of scripts) {
      const build = dockerfile.match(new RegExp(
        `RUN ./node_modules/.bin/esbuild scripts/${script}\\.ts[\\s\\S]*?--outfile=/tmp/${artifact}\\.mjs`,
      ))?.[0]

      expect(build, script).toBeDefined()
      expect(build, script).not.toContain("--packages=external")
      expect(build, script).toContain("--external:drizzle-orm")
      expect(build, script).toContain("--external:postgres")
    }
  })

  it("empaqueta y copia los one-shots de tallas y del estado de solicitudes", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")

    for (const script of ["seed-size-catalog", "reconcile-epp-duplicate-sizes", "backfill-epp-clothing-sizes", "backfill-epp-size-ranges", "reconcile-request-status"]) {
      const build = dockerfile.match(new RegExp(
        `RUN ./node_modules/.bin/esbuild scripts/${script}\\.ts[\\s\\S]*?--outfile=/tmp/${script}\\.mjs`,
      ))?.[0]

      expect(build, script).toBeDefined()
      expect(build, script).toContain("--external:drizzle-orm")
      expect(build, script).toContain("--external:postgres")
      // Sin el COPY el bundle se queda en la etapa de build y el paso del
      // deploy falla con "module not found" recién en producción.
      expect(shipsToScripts(dockerfile, `/tmp/${script}.mjs`), script).toBe(true)
    }
  })

  it("da `require` al bundle del backfill de rangos de talla", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const build = dockerfile.match(
      /RUN .\/node_modules\/.bin\/esbuild scripts\/backfill-epp-size-ranges\.ts[\s\S]*?--outfile=\/tmp\/backfill-epp-size-ranges\.mjs/,
    )?.[0]

    // Sin el banner el script muere con «Dynamic require of "crypto" is not
    // supported» antes de ejecutar una línea: pasó en el primer dry-run en
    // producción (2026-10-01).
    expect(build).toContain("const require=__cr(import.meta.url)")
  })

  /*
   * Las casillas del programa preventivo se pre-generan en el alta de faena.
   * Cuando las migraciones 0314/0316 crearon esas tablas, las faenas que ya
   * existían quedaron sin ninguna: nada las materializa fuera del alta. La
   * cabecera del propio servicio nombra el modo de falla —"invisible hasta que
   * llega una fiscalización"— y es exactamente lo que pasó. Esta prueba vigila
   * que el paso esté cableado en los caminos que corren en el servidor, que es
   * lo que faltaba; que el servicio sea idempotente ya lo cubre
   * `prevention-program-slots-pglite.test.ts`.
   */
  it("materializa las casillas del programa en todos los caminos de despliegue", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const packageJson = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"))
    const script = "ensure-prevention-program-slots"

    const build = dockerfile.match(new RegExp(
      `RUN ./node_modules/.bin/esbuild scripts/${script}\\.ts[\\s\\S]*?--outfile=/tmp/${script}\\.mjs`,
    ))?.[0]
    expect(build).toBeDefined()
    expect(build).toContain("--external:drizzle-orm")
    expect(build).toContain("--external:postgres")
    expect(shipsToScripts(dockerfile, `/tmp/${script}.mjs`)).toBe(true)

    // Camino del servidor: `deploy-prod.sh` corre el servicio `migrate`.
    const migrateCommand = compose.match(/command: \["sh", "-c", "node scripts\/migrate\.mjs[^\]]*\]/)?.[0]
    expect(migrateCommand).toBeDefined()
    expect(migrateCommand).toContain(`node scripts/${script}.mjs`)

    // Camino de GitHub Actions y el local: la cadena de `db:migrate`.
    expect(packageJson.scripts["db:migrate"]).toContain("db:ensure-program-slots")
  })

  /*
   * Mismo incidente que el de arriba, con otra tabla (Task 10, ronda de
   * corrección 1): la migración 0322 agrega `is_mandatory_session` a
   * `prevention_committee_program_activities`, pero `activateProgram` —el
   * único punto que pre-generaba las 12 filas de sesión— no puede volver a
   * correr sobre un programa que ya salió de `draft`. Sin este backfill
   * cableado en el servidor, un comité con programa aprobado antes de este
   * deploy se queda sin sus 12 sesiones para siempre.
   */
  it("empaqueta el backfill de sesiones mandatorias del CPHS para correrlo a mano", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const packageJson = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"))
    const script = "backfill-cphs-mandatory-sessions"

    const build = dockerfile.match(new RegExp(
      `RUN ./node_modules/.bin/esbuild scripts/${script}\\.ts[\\s\\S]*?--outfile=/tmp/${script}\\.mjs`,
    ))?.[0]
    expect(build).toBeDefined()
    expect(build).toContain("--external:drizzle-orm")
    expect(build).toContain("--external:postgres")
    expect(shipsToScripts(dockerfile, `/tmp/${script}.mjs`)).toBe(true)

    expect(packageJson.scripts["db:backfill-cphs-sessions"]).toContain(`scripts/${script}.ts`)
  })

  it("exige `--apply` en los one-shots de reconciliación que escriben", () => {
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")

    // Los dos scripts no escriben por omisión: uno inventa variantes de
    // catálogo con SKU propio y el otro da de baja variantes. Sin el flag el
    // paso del deploy informa y no hace nada, anunciando un trabajo que no
    // ocurrió — que es exactamente cómo estaba el backfill de ropa.
    for (const service of ["backfill-epp-clothing-sizes", "reconcile-epp-duplicate-sizes", "reconcile-request-status"]) {
      const command = compose.match(new RegExp(`command: \\["node", "scripts/${service}\\.mjs"[^\\]]*\\]`))?.[0]
      expect(command, service).toBeDefined()
      expect(command, service).toContain('"--apply"')
    }
  })

  it("corre el catálogo de tallas y la conciliación antes de completar el rango", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    const at = (service: string) => {
      const index = deployScript.indexOf(`docker compose run --rm ${service}`)
      expect(index, service).toBeGreaterThan(-1)
      return index
    }

    // El orden no es cosmético: de `size_catalog` sale la familia `ropa` que el
    // backfill exige, y conciliar duplicados antes evita que el backfill cuente
    // una talla duplicada como presente y deje el duplicado vivo.
    expect(at("seed-size-catalog")).toBeLessThan(at("reconcile-epp-duplicate-sizes"))
    expect(at("reconcile-epp-duplicate-sizes")).toBeLessThan(at("backfill-epp-clothing-sizes"))
  })

  it("emits the PDTP reconciler as CommonJS", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const build = dockerfile.match(
      /RUN .\/node_modules\/.bin\/esbuild scripts\/reconcile-pdtp-fulfillment-events\.ts[\s\S]*?--outfile=\/tmp\/reconcile-pdtp-fulfillment-events\.cjs/,
    )?.[0]

    expect(build).toBeDefined()
    expect(build).toContain("--format=cjs")
    expect(shipsToScripts(dockerfile, "/tmp/reconcile-pdtp-fulfillment-events.cjs")).toBe(true)
    expect(compose).toContain('command: ["node", "scripts/reconcile-pdtp-fulfillment-events.cjs"]')
  })

  /* PREV-B01-BACKFILL: la corrección de las aprobaciones revocadas antes del
   * fix de B01 escribe sobre cifras ya informadas. El servicio de compose sólo
   * reporta; aplicar exige el override explícito con `--apply --actor`, y el
   * deploy nunca lo corre. */
  it("empaqueta la corrección de B01 como un one-shot que por defecto sólo reporta", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
    const packageJson = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")) as { scripts: Record<string, string> }

    const build = dockerfile.match(
      /RUN .\/node_modules\/.bin\/esbuild scripts\/revert-pdtp-revoked-approvals\.ts[\s\S]*?--outfile=\/tmp\/revert-pdtp-revoked-approvals\.mjs/,
    )?.[0]
    expect(build).toBeDefined()
    expect(build).toContain("--external:drizzle-orm")
    expect(build).toContain("--external:postgres")
    expect(shipsToScripts(dockerfile, "/tmp/revert-pdtp-revoked-approvals.mjs")).toBe(true)

    const service = compose.match(/\n {2}revert-pdtp-revoked-approvals:\n[\s\S]*?command: \[[^\]]*\]/)?.[0]
    expect(service).toBeDefined()
    expect(service).toContain('command: ["node", "scripts/revert-pdtp-revoked-approvals.mjs"]')
    expect(service).not.toContain("--apply")
    expect(deployScript).not.toContain("revert-pdtp-revoked-approvals")
    expect(packageJson.scripts["pdtp:revert-revoked-approvals"]).toContain("scripts/revert-pdtp-revoked-approvals.ts")
  })

  /* PRV-01/PRV-03 (auditoría de production readiness 2026-09-28): a diferencia
   * de B01, la devolución a revisión de las aprobaciones sin evidencia
   * verificable sí corre en cada deploy. No toca meses cerrados, es
   * idempotente y no aborta el deploy (PDTP_UNVERIFIED_DEPLOY_MODE). */
  it("aplica en el deploy la devolución de aprobaciones sin evidencia verificable, después de conciliar", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")

    const build = dockerfile.match(
      /RUN .\/node_modules\/.bin\/esbuild scripts\/report-pdtp-unverified-auto-approvals\.ts[\s\S]*?--outfile=\/tmp\/apply-pdtp-unverified-approvals\.mjs/,
    )?.[0]
    expect(build).toBeDefined()
    expect(build).toContain("--external:drizzle-orm")
    expect(build).toContain("--external:postgres")
    expect(shipsToScripts(dockerfile, "/tmp/apply-pdtp-unverified-approvals.mjs")).toBe(true)

    const service = compose.match(/\n {2}apply-pdtp-unverified-approvals:\n[\s\S]*?command: \[[^\]]*\]/)?.[0]
    expect(service).toBeDefined()
    expect(service).toContain("PDTP_UNVERIFIED_DEPLOY_MODE=true")
    expect(service).toContain('command: ["node", "scripts/apply-pdtp-unverified-approvals.mjs"]')

  })

  it("emits the SST migrator as CommonJS", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const build = dockerfile.match(
      /RUN \.\/node_modules\/\.bin\/esbuild scripts\/migrate-sst-to-cloudreve\.ts[\s\S]*?--outfile=\/tmp\/migrate-sst-to-cloudreve\.cjs/,
    )?.[0]

    expect(build).toBeDefined()
    expect(build).toContain("--format=cjs")
    expect(shipsToScripts(dockerfile, "/tmp/migrate-sst-to-cloudreve.cjs")).toBe(true)
    expect(compose).toContain('command: ["node", "scripts/migrate-sst-to-cloudreve.cjs"]')
  })

  it("emits the ExcelJS-dependent emergency seed as CommonJS", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const build = dockerfile.match(
      /RUN \.\/node_modules\/\.bin\/esbuild scripts\/seed-prevention-emergency-plans\.ts[\s\S]*?--outfile=\/tmp\/seed-emergency-plans\.cjs/,
    )?.[0]

    expect(build).toBeDefined()
    expect(build).toContain("--format=cjs")
    expect(shipsToScripts(dockerfile, "/tmp/seed-emergency-plans.cjs")).toBe(true)
    expect(compose).toContain('command: ["node", "scripts/seed-emergency-plans.cjs"]')
  })

  it("propagates a nested pg_dump failure and stops the failing function immediately", () => {
    const result = runTimedHarness(`
dump_production_database() {
  false
  echo "DUMP_CONTINUED"
}
run_timed "Dumping production database" dump_production_database
exit $?
`)

    expect(result.status).not.toBe(0)
    expect(result.stdout).toContain("failed after")
    expect(result.stdout).not.toContain("DUMP_CONTINUED")
  })

  it("propagates a nested healthcheck failure without running later checks", () => {
    const result = runTimedHarness(`
check_app_health() {
  false
  echo "HEALTHCHECK_CONTINUED"
}
run_timed "Health check" check_app_health
exit $?
`)

    expect(result.status).not.toBe(0)
    expect(result.stdout).toContain("failed after")
    expect(result.stdout).not.toContain("HEALTHCHECK_CONTINUED")
  })

  it("reports duration and returns zero for a successful timed step", () => {
    const result = runTimedHarness(`
successful_step() {
  echo "STEP_COMPLETED"
}
run_timed "Successful step" successful_step
exit $?
`)

    expect(result.status).toBe(0)
    expect(result.stdout).toContain("STEP_COMPLETED")
    expect(result.stdout).toMatch(/completed in 0m\d{2}s/)
  })

  it("runs the same fail-closed migration preflight in the standalone image", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const migrateRunner = readFileSync(path.join(repoRoot, "scripts/migrate.mjs"), "utf8")
    const packageJson = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8")) as {
      scripts: Record<string, string>
    }

    expect(dockerfile).toContain("migration-preflight.mjs")
    expect(migrateRunner).toContain('from "./migration-preflight.mjs"')
    expect(migrateRunner).toContain("await runMigrationPreflight(sql)")
    expect(packageJson.scripts["db:migrate"]).toContain("db:preflight-migrations")
  })

  it("injects the DTE, billing, and cron runtime configuration into app", () => {
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const appService = appServiceFromCompose(compose)

    for (const key of BILLING_RUNTIME_ENV_KEYS) {
      expect(appService).toMatch(new RegExp(`\\n\\s+- ${key}=\\$\\{${key}(?::-[^}]*)?\\}`))
    }
    for (const key of DTE_KEYRING_RUNTIME_ENV_KEYS) {
      expect(appService).toMatch(new RegExp(`\\n\\s+- ${key}=\\$\\{${key}(?::-[^}]*)?\\}`))
    }
  })

  it("keeps encryption material out of cron and uses the bounded Node runner", () => {
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const cronService = cronServiceFromCompose(compose)

    expect(cronService).toContain("cron-runner.mjs dte")
    expect(cronService).toContain("cron-runner.mjs sales")
    expect(cronService).toContain("cron-runner.mjs chipax")
    expect(cronService).toContain("cron-runner.mjs health")
    expect(cronService).toContain("cron-runner.mjs fleet-onway-sync")
    expect(cronService).toContain("0 9 * * *")
    expect(cronService).toContain('interval: 5m')
    expect(cronService).not.toContain("DTE_SETTINGS_KEYRING=")
    expect(cronService).not.toContain("DTE_PORTAL_CLAVE=")
    expect(shipsToScripts(dockerfile, "scripts/cron-runner.mjs")).toBe(true)
  })

  // PREV-C04: un job declarado en el runner que nadie agenda es un job que no
  // corre. Así pasaron meses sin un solo recordatorio de Prevención.
  it("agenda en el crontab cada job que declara el runner", () => {
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const runner = readFileSync(path.join(repoRoot, "scripts/cron-runner.mjs"), "utf8")
    const cronService = cronServiceFromCompose(compose)
    const jobs = [...runner.matchAll(/^ {2}"?([a-z0-9-]+)"?: \{\n\s+url:/gm)].map((match) => match[1]!)
    expect(jobs).toContain("pdtp-weekly-reminders")
    // PREV-I13-C: el escaneo de integridad de evidencia PDTP corre a diario.
    expect(jobs).toContain("pdtp-evidence-integrity")

    const unscheduled = jobs.filter((job) => !cronService.includes(`cron-runner.mjs ${job} `))
    expect(unscheduled).toEqual([])
    // W5-GC (T7a, D13): el barrido de huérfanos corre a diario en modo de
    // prueba. El borrado real se enciende en `app`, no en el crontab.
    expect(jobs).toContain("pdtp-evidence-gc")
    expect(cronService).not.toMatch(/PDTP_EVIDENCE_GC_DELETE=\S*\s+node/)
  })

  // 2026-12-22: el job de peajes llegó con cuatro campos («4-59/15 * * *») y el
  // comando ocupaba el lugar del día de la semana. busybox descarta la línea al
  // cargar el crontab, así que el job no corre nunca y el arranque no falla.
  it("cada línea del crontab lleva los cinco campos de horario antes del comando", () => {
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const crontab = /\/etc\/crontabs\/root <<EOF\n([\s\S]*?)\n\s*EOF\n/.exec(cronServiceFromCompose(compose))?.[1] ?? ""
    const lines = crontab.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"))
    expect(lines.length).toBeGreaterThan(20)
    const field = String.raw`(?:\*|\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)(?:\/\d+)?`
    const valid = new RegExp(`^(?:${field} ){5}CRON_SECRET=`)
    expect(lines.filter((line) => !valid.test(line))).toEqual([])
  })

  // 2026-10-29: el cron de Copec respondía 401 en producción
  // desde que existía. Su ruta exige un origen de `CRON_ALLOWED_SOURCES`, y el
  // scheduler interno llama a `http://app:3000` sin cabeceras de proxy, así que
  // ese origen nunca llega. Toda ruta que pida origen necesita el camino del
  // secreto interno, cableado de punta a punta: runner, crontab, cron y app.
  it("da secreto interno a cada job cuya ruta exige un origen permitido", () => {
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const runner = readFileSync(path.join(repoRoot, "scripts/cron-runner.mjs"), "utf8")
    const cronService = cronServiceFromCompose(compose)
    const appService = appServiceFromCompose(compose)
    const jobs = [...runner.matchAll(/^ {2}"?([a-z0-9-]+)"?: \{\n([\s\S]*?)\n {2}\},/gm)].map((match) => ({
      name: match[1]!,
      routePath: match[2]!.match(/url: "http:\/\/app:3000\/api\/cron\/([a-z0-9-]+)"/)?.[1],
      secretEnv: match[2]!.match(/internalSecretEnv: "([A-Z0-9_]+)"/)?.[1],
      secretHeader: match[2]!.match(/internalSecretHeader: "([A-Za-z0-9-]+)"/)?.[1],
    }))
    const sourceGated = jobs.filter((job) => job.routePath && readFileSync(path.join(repoRoot, "app/api/cron", job.routePath, "route.ts"), "utf8").includes("verifyCronRequest("))
    expect(sourceGated.map((job) => job.name)).toEqual(expect.arrayContaining(["fuel-copec-sync", "fleet-onway-sync"]))
    expect(jobs.map((job) => job.name)).not.toContain("fuel-aramco-sync")

    for (const job of sourceGated) {
      const route = readFileSync(path.join(repoRoot, "app/api/cron", job.routePath!, "route.ts"), "utf8")
      expect(job.secretEnv, `${job.name} no declara internalSecretEnv`).toBeDefined()
      expect(job.secretHeader, `${job.name} no declara internalSecretHeader`).toBeDefined()
      expect(route, `${job.name}: la ruta no acepta el secreto interno`).toContain("verifyCronInternalRequest(")
      expect(route).toContain(`process.env.${job.secretEnv}`)
      expect(route).toContain(`"${job.secretHeader!.toLowerCase()}"`)
      expect(cronService, `${job.name}: el crontab no pasa ${job.secretEnv}`).toMatch(new RegExp(`${job.secretEnv}="\\$\\$${job.secretEnv}" node /app/scripts/cron-runner\\.mjs ${job.name} `))
      expect(cronService).toMatch(new RegExp(`\\n\\s+- ${job.secretEnv}=\\$\\{${job.secretEnv}:-\\}`))
      expect(appService).toMatch(new RegExp(`\\n\\s+- ${job.secretEnv}=\\$\\{${job.secretEnv}:-\\}`))
      // El crontab se imprime al arrancar: el secreto no puede quedar en el log.
      expect(cronService).toMatch(new RegExp(`sed -E 's/\\(\\([^)]*\\b${job.secretEnv}\\b[^)]*\\)=\\)`))
    }
  })

  // W5-GC (T7a, D13): la variable que habilita el borrado real la lee la ruta,
  // que corre en `app`. Si el compose no la inyecta, encenderla en el .env de
  // producción no haría nada y el barrido seguiría en prueba sin avisar.
  it("inyecta en app la variable que enciende el borrado real del GC de evidencia", () => {
    const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
    const appService = appServiceFromCompose(compose)
    expect(appService).toMatch(/\n\s+- PDTP_EVIDENCE_GC_DELETE=\$\{PDTP_EVIDENCE_GC_DELETE:-\}/)
  })

  it("releases app before cron and verifies both images plus a protected smoke", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    expect(deployScript).toContain("--force-recreate app")
    expect(deployScript).toContain("--force-recreate cron")
    expect(deployScript).toContain("/api/cron/dte-sync-health")
    expect(deployScript).toContain("for app_container in $app_containers")
    expect(deployScript).toContain("test \"$#\" -eq 1")
  })

  it("rolls back app and cron when any post-replacement verification fails before encrypted cutover", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    expect(deployScript).toContain("trap rollback_release EXIT")
    expect(deployScript).toContain("ROLLBACK_ARMED=1")
    expect(deployScript).toContain("HAS_PREVIOUS_IMAGE")
    expect(deployScript).toContain("compose_backup")
  })

  // 2026-10-21: producción llevaba semanas sin `backup-scheduler` (vive bajo un
  // profile que ningún `up` del deploy levantaba) y sin poder escribir en
  // BACKUP_DIR. El deploy tiene que recrearlo y fallar si no queda operativo.
  it("levanta y verifica el respaldo programado después de desarmar el rollback", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    expect(deployFunction(deployScript, "start_backup_scheduler")).toContain(
      "docker compose --profile backup up -d --no-deps --force-recreate backup-scheduler",
    )
    const check = deployFunction(deployScript, "check_backup_scheduler")
    expect(check).toContain('= "$IMAGE"')
    expect(check).toContain('= "running"')
    expect(check).toContain('test -w "$BACKUP_DIR"')

    // Un scheduler roto no debe revertir una release sana.
    const disarmed = deployScript.indexOf("ROLLBACK_ARMED=0")
    expect(disarmed).toBeGreaterThan(-1)
    expect(deployScript.indexOf('run_timed "Levantando el respaldo programado')).toBeGreaterThan(disarmed)
    expect(deployScript).toMatch(/if ! run_timed "Verificando el respaldo programado" check_backup_scheduler; then[\s\S]*?exit 1\n\s*fi/)
  })

  describe("lector de letra manuscrita (2026-12-10)", () => {
    it("baja el modelo, levanta el servicio y espera a que la app lo vea", () => {
      const run = paperReaderHarness({ healthyAt: 2 })
      expect(run.status).toBe(0)
      expect(run.memoryChecks).toBe(1)
      expect(run.installs).toBe(1)
      expect(run.ups).toBe(1)
      expect(run.probes).toBe(2)
      const install = run.calls.findIndex((call) => call.includes("install-paper-reader-model"))
      const up = run.calls.findIndex((call) => call.includes("up -d lector-manuscrito"))
      expect(install).toBeGreaterThan(-1)
      expect(up).toBeGreaterThan(install)
      expect(run.calls[install]).toContain("docker compose --profile lector run --rm install-paper-reader-model")
      // Sin --force-recreate: un deploy sin cambios no recarga el modelo.
      expect(run.calls[up]).not.toContain("--force-recreate")
    })

    it("también con la URL del servicio local escrita en el .env", () => {
      expect(paperReaderHarness({ url: "http://lector-manuscrito:8080" }).ups).toBe(1)
    })

    it("no lo toca en dev, con `off` en el .env ni si la app apunta a otro lector", () => {
      for (const scenario of [{ deploy: "0" }, { deploy: "" }, { url: "off" }, { url: "OFF" }, { url: "http://otro-host:8080" }]) {
        const run = paperReaderHarness(scenario)
        expect(run.status, JSON.stringify(scenario)).toBe(0)
        expect(run.installs + run.ups + run.probes, JSON.stringify(scenario)).toBe(0)
      }
    })

    it("sin memoria disponible no lo levanta y avisa; si ya corre, no vuelve a medirla", () => {
      const sinMemoria = paperReaderHarness({ freeMb: 3000 })
      expect(sinMemoria.status).toBe(1)
      expect(sinMemoria.installs + sinMemoria.ups).toBe(0)
      expect(sinMemoria.out).toContain("3000 MB disponibles")

      const corriendo = paperReaderHarness({ running: true, freeMb: 100 })
      expect(corriendo.status).toBe(0)
      expect(corriendo.memoryChecks).toBe(0)
      expect(corriendo.ups).toBe(1)
    })

    it("si el modelo no se instala no levanta el servicio; si la app no lo ve, falla tras los intentos", () => {
      const sinModelo = paperReaderHarness({ installOk: false })
      expect(sinModelo.status).toBe(1)
      expect(sinModelo.ups).toBe(0)

      const mudo = paperReaderHarness({ healthyAt: 0 })
      expect(mudo.status).toBe(1)
      expect(mudo.probes).toBe(3)
      expect(mudo.out).toContain("no respondió a la app")
    })

    it("corre después de desarmar el rollback y del respaldo, y nunca pone la release en rojo", () => {
      const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
      const step = deployScript.indexOf('run_timed "Lector de letra manuscrita (modelo y servicio)" deploy_paper_reader')
      expect(step).toBeGreaterThan(deployScript.indexOf("ROLLBACK_ARMED=0"))
      expect(step).toBeGreaterThan(deployScript.indexOf('run_timed "Verificando el respaldo programado"'))
      const block = deployScript.match(/if ! run_timed "Lector de letra manuscrita[\s\S]*?\nfi\n/)?.[0]
      expect(block).toBeDefined()
      expect(block).toContain("AVISO")
      expect(block).not.toMatch(/exit 1|rollback_release/)
    })

    it("dev no lo levanta por defecto: comparte la máquina con producción", () => {
      const devScript = readFileSync(path.join(repoRoot, "scripts/deploy-dev.sh"), "utf8")
      expect(devScript).toContain('export PAPER_READER_DEPLOY="${DEV_PAPER_READER:-0}"')
      const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
      expect(deployScript).toContain('PAPER_READER_DEPLOY="${PAPER_READER_DEPLOY:-1}"')
    })

    it("el compose deja el lector bajo su perfil, con la imagen fijada y la app apuntándole por defecto", () => {
      const compose = readFileSync(path.join(repoRoot, "docker-compose.yml"), "utf8")
      const service = (name: string) => compose.match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z][a-z-]*:\\n|$)`))?.[0] ?? ""
      const lector = service("lector-manuscrito")
      expect(lector).toContain('profiles: ["lector"]')
      expect(lector).toMatch(/image: ghcr\.io\/ggml-org\/llama\.cpp:server-b\d+@sha256:[0-9a-f]{64}/)
      expect(lector).toContain("bodega-paper-reader-models:/models:ro")
      expect(lector).not.toMatch(/\n    ports:/)
      expect(service("install-paper-reader-model")).toContain('profiles: ["lector"]')
      expect(appServiceFromCompose(compose)).toContain("- PAPER_READER_URL=${PAPER_READER_URL:-http://lector-manuscrito:8080}")
    })
  })

  it("trae gpg y deja /data/backups escribible por nextjs en la imagen", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const prodStage = dockerfile.slice(dockerfile.indexOf("AS prod"))

    // backup-orchestrator.sh aborta si BACKUP_ENCRYPTION_PASSPHRASE está
    // definida y gpg no existe.
    expect(prodStage).toMatch(/apk add --no-cache[^\n]*\\\n(?:\s+[\w-]+ \\\n)*\s+gnupg\b/)
    expect(prodStage).toMatch(/mkdir -p [^\n]*\/data\/backups/)
    expect(prodStage).toMatch(/chown nextjs:nodejs [^\n]*\/data\/backups/)
    // backup-scheduler corre con HOME=/app: sin este homedir gpg no arranca.
    expect(prodStage).toMatch(/chown nextjs:nodejs [^\n]*\/app\/\.gnupg/)
    expect(prodStage).toContain("chmod 700 /app/.gnupg")
    // install-paper-reader-model corre como nextjs y escribe en este volumen.
    expect(prodStage).toMatch(/mkdir -p [^\n]* \/models /)
    expect(prodStage).toMatch(/chown nextjs:nodejs [^\n]* \/models /)
  })

  it("refuses an automatic legacy rollback after encrypted-only cutover or an unknown cutover state", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    expect(deployScript).toContain("dte.encryption_mode")
    expect(deployScript).toContain("CUTOVER_STATE")
    expect(deployScript).toContain('CUTOVER_STATE" = "encrypted_only"')
    expect(deployScript).toContain('CUTOVER_STATE" = "unknown"')
    expect(deployScript).toMatch(/[Aa]utomatic rollback/)
  })

  // 2026-12-07: compilar en una A1 (arm64) para prod (x86_64) emulando Node con
  // QEMU no sirve: con 8.2 `node` se colgó dos horas y con 10.2 `next build`
  // murió por segfault. Node corre sólo en la plataforma que compila.
  it("ejecuta Node sólo en la plataforma que compila y deja los nativos en la de destino", () => {
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    const stage = (name: string) => {
      const start = dockerfile.search(new RegExp(`^FROM .* AS ${name}$`, "m"))
      expect(start, `falta la etapa ${name}`).toBeGreaterThanOrEqual(0)
      const next = dockerfile.slice(start + 1).search(/^FROM /m)
      return next < 0 ? dockerfile.slice(start) : dockerfile.slice(start, start + 1 + next)
    }

    // Las etapas que corren npm, next build y esbuild son nativas.
    expect(stage("deps-target")).toMatch(/^FROM --platform=\$BUILDPLATFORM node:\S+ AS deps-target$/m)
    expect(stage("build-base")).toMatch(/^FROM --platform=\$BUILDPLATFORM node:\S+ AS build-base$/m)
    // `bundles` y `build` salen de `build-base`: nativas y en paralelo.
    expect(stage("bundles")).toMatch(/^FROM build-base AS bundles$/m)
    expect(stage("build")).toMatch(/^FROM build-base AS build$/m)
    expect(dockerfile).not.toContain("FROM dev AS build")
    // `deps-target` resuelve los binarios del destino sin ejecutarlos.
    expect(stage("deps-target")).toContain('npm ci --include=dev --ignore-scripts --os=linux --libc=musl --cpu="$cpu"')
    // `dev` y `prod` son de la plataforma de destino y no ejecutan Node.
    for (const name of ["dev", "prod"]) {
      const body = stage(name)
      expect(body).toMatch(new RegExp(`^FROM node:\\S+ AS ${name}$`, "m"))
      for (const run of body.replace(/\\\n/g, "").split("\n").filter((line) => line.startsWith("RUN "))) {
        expect(run, `la etapa ${name} ejecuta Node: ${run}`).not.toMatch(/(^|[\s;&|(])(npm|npx|node|tsx)(\s|$)/)
      }
    }
    expect(stage("dev")).toContain("COPY --from=deps-target /app/node_modules ./node_modules")
    // El standalone se cambia a la arquitectura de destino después de compilarlo.
    const build = stage("build")
    const retarget = build.indexOf('node scripts/retarget-native-modules.mjs --root .next/standalone --target-arch "$TARGETARCH"')
    expect(retarget).toBeGreaterThan(build.indexOf("npm run build"))
    expect(build.lastIndexOf("ARG TARGETARCH", retarget)).toBeGreaterThan(build.indexOf("npm run build"))
    // Y la imagen final revisa que ningún binario nativo sea de otra máquina.
    expect(stage("prod")).toContain("binarios de otra arquitectura en la imagen")
  })

  // 2026-11-30: el contexto de build pesaba 1,96 GB (32 s) y la imagen llevaba
  // 509 MB de snapshots de drizzle que el migrador no lee.
  it("deja fuera del contexto los snapshots de drizzle y el material local pesado", () => {
    const dockerignore = readFileSync(path.join(repoRoot, ".dockerignore"), "utf8")
    const migrate = readFileSync(path.join(repoRoot, "scripts/migrate.mjs"), "utf8")
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")

    expect(dockerignore).toMatch(/^db\/migrations\/meta\/\*_snapshot\.json$/m)
    // El migrador sólo necesita los .sql y el journal, que siguen entrando.
    expect(dockerignore).not.toMatch(/^[^#\n]*(_journal|\*\.sql|db\/migrations\/?$)/m)
    expect(migrate).not.toMatch(/snapshot/)
    expect(dockerfile).toContain("cp -a db/migrations db/seed /out/db/")
    expect(dockerfile).toContain("COPY --from=bundles /out/ ./")
    for (const heavy of ["/referencia-resolver-onway", "/*.xlsx", "/tools"]) {
      expect(dockerignore).toContain(heavy)
    }
  })

  it("construye la imagen bajo el lock del guardián de recursos", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    expect(deployScript).toContain(
      'run_timed "Compilando en esta máquina ($(pwd))" bash scripts/run-resource-guard.sh node scripts/build-image-artifacts.mjs',
    )
  })

  it("multiplexa las sesiones SSH, también las de rsync", () => {
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")

    expect(deployScript).toMatch(/prod_ssh_opts\+=\(-o ControlMaster=auto -o "ControlPath=[^"]+" -o ControlPersist=\d+\)/)
    expect(deployFunction(deployScript, "rsync_to_prod")).toContain('-e "$(rsync_ssh_command)"')
  })

  it("reconoce rsync 3 bajo pipefail aunque imprima mucho, y rechaza openrsync", () => {
    // 2026-12-14: `rsync --version | head -1 | grep -q` daba 141 (SIGPIPE) con
    // pipefail y el primer deploy:dev desde el Mac rechazó un rsync 3.5.2 sano.
    const deployScript = readFileSync(path.join(repoRoot, "scripts/deploy-prod.sh"), "utf8")
    const source = [
      "set -euo pipefail",
      deployFunction(deployScript, "rsync_is_v3"),
      `brew_rsync() { echo "rsync  version 3.5.2  protocol version 33"; for i in $(seq 1 5000); do echo "línea $i de la licencia"; done; }`,
      `openrsync() { echo "openrsync: protocol version 29"; echo "rsync version 2.6.9 compatible"; }`,
      `muerto() { return 1; }`,
      'for bin in brew_rsync openrsync muerto; do if rsync_is_v3 "$bin"; then echo "$bin=si"; else echo "$bin=no"; fi; done',
    ].join("\n\n")
    const result = spawnSync("bash", ["-c", source], { encoding: "utf8" })

    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain("brew_rsync=si")
    expect(result.stdout).toContain("openrsync=no")
    expect(result.stdout).toContain("muerto=no")
  })

  it("arma el -e de rsync con cada opción de ssh entera, ProxyCommand incluido", () => {
    // rsync parte el -e por espacios y respeta comillas simples (no `\\`): se
    // lee igual que un shell, así que `eval` reproduce cómo lo verá rsync.
    const result = shipHarness(`eval "parts=($(rsync_ssh_command))"; printf '<%s>\\n' "\${parts[@]}"`)

    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain("<ssh>\n<-o>\n<BatchMode=yes>\n<-i>\n</u/.ssh/id_ed25519_chome>")
    expect(result.stdout).toContain("<ProxyCommand=cloudflared access ssh --hostname %h>")
  })

  it("envía standalone, static, /out y el Dockerfile a su lugar en el servidor", () => {
    const result = shipHarness("ship_build_to_prod")
    const log = result.stdout.split("--- LOG")[1] ?? ""

    expect(result.status, result.stderr).toBe(0)
    expect(log).toContain("prod_run mkdir -p .cache/bodega-ship/plataforma/build/app/.next .cache/bodega-ship/plataforma/bundles/out .cache/bodega-ship/plataforma/empty")
    const dest = "[allopze@ssh.portalchome.cl:.cache/bodega-ship/plataforma"
    expect(log).toContain(`[/w/context/Dockerfile] ${dest}/Dockerfile]`)
    // Las carpetas con / final: rsync copia el contenido, y --delete quita lo
    // que el deploy anterior dejó y éste ya no trae.
    expect(log).toContain(`[/w/context/.next/standalone/] ${dest}/build/app/.next/standalone/]`)
    expect(log).toContain(`[/w/context/.next/static/] ${dest}/build/app/.next/static/]`)
    expect(log).toContain(`[/w/out/] ${dest}/bundles/out/]`)
    for (const line of log.split("\n").filter((entry) => entry.startsWith("rsync"))) {
      expect(line).toContain("[-a] [--delete] [--compress] [-e]")
    }
  })

  it("para seed-dev envía el contexto sin node_modules ni .next y las dependencias de linux", () => {
    const result = shipHarness("ship_seed_dev_to_prod")
    const log = result.stdout.split("--- LOG")[1] ?? ""

    expect(result.status, result.stderr).toBe(0)
    expect(log).toContain("[--exclude=/node_modules] [--exclude=/.next] [/w/context/] [allopze@ssh.portalchome.cl:.cache/bodega-ship/plataforma/context/]")
    expect(log).toContain("[/w/deps-target/app/node_modules/] [allopze@ssh.portalchome.cl:.cache/bodega-ship/plataforma/deps-target/app/node_modules/]")
  })

  it("arma la imagen allá reemplazando las etapas compiladas acá con --build-context", () => {
    const result = shipHarness(`build_image_on_prod prod ghcr.io/allopze/bodega:latest empty --build-context build=build --build-context bundles=bundles
build_image_on_prod dev ghcr.io/allopze/bodega-dev:latest-seed-dev context --build-context deps-target=deps-target`)
    const log = result.stdout.split("--- LOG")[1] ?? ""

    expect(result.status, result.stderr).toBe(0)
    expect(log).toContain(
      "prod_sh cd .cache/bodega-ship/plataforma && docker buildx build --builder default --target prod --tag ghcr.io/allopze/bodega:latest --load --progress=plain --build-context build=build --build-context bundles=bundles -f Dockerfile empty",
    )
    expect(log).toContain(
      "prod_sh cd .cache/bodega-ship/plataforma && docker buildx build --builder default --target dev --tag ghcr.io/allopze/bodega-dev:latest-seed-dev --load --progress=plain --build-context deps-target=deps-target -f Dockerfile context",
    )
    // Las etapas que se reemplazan existen con ese nombre en el Dockerfile.
    const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
    for (const stage of ["build", "bundles", "deps-target"]) {
      expect(dockerfile).toMatch(new RegExp(`^FROM .* AS ${stage}$`, "m"))
    }
    expect(dockerfile).toContain("COPY --from=build /app/.next/standalone ./")
    expect(dockerfile).toContain("COPY --from=deps-target /app/node_modules ./node_modules")
  })
})
