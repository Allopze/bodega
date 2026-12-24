/**
 * El servicio de Peajes corre en su propia imagen, con dependencias y arranque aparte de la
 * aplicación. Nada de eso se ejecuta en CI, así que esto vigila lo que se rompería en silencio.
 */
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8")
const dockerfile = read("Dockerfile").replace(/\\\n/g, "")
const stage = /^FROM \S+ AS peajes$([\s\S]*?)(?=^FROM )/m.exec(dockerfile)?.[1] ?? ""

describe("imagen del servicio de Peajes", () => {
  it("instala las mismas versiones de navegador con las que se prueba el código", () => {
    const service = JSON.parse(read("services/peajes/package.json")) as { dependencies: Record<string, string> }
    const packages = (file: string) => (JSON.parse(read(file)) as { packages: Record<string, { version?: string }> }).packages
    const root = packages("package-lock.json")
    const locked = packages("services/peajes/package-lock.json")
    for (const [name, version] of Object.entries(service.dependencies)) {
      expect(root[`node_modules/${name}`]?.version, `${name} en la raíz`).toBe(version)
      expect(locked[`node_modules/${name}`]?.version, `${name} en services/peajes`).toBe(version)
    }
  })

  it("junta en la etapa bundles los archivos que después usa", () => {
    const assemble = dockerfile.split("\n").find((line) => line.startsWith("RUN mkdir -p /out/peajes")) ?? ""
    const files = [...assemble.matchAll(/ ((?:lib|scripts|services)\/\S+)/g)].map((match) => match[1]!)
    expect(files.length).toBeGreaterThan(6)
    for (const file of files) expect(existsSync(path.join(process.cwd(), file)), file).toBe(true)
    for (const script of read("services/peajes/entrypoint.sh").matchAll(/\S+\.(?:mjs|py)\b/g))
      expect(assemble).toContain(`/${script[0]}`)
    expect(stage).toContain("COPY --from=bundles /out/peajes/ ./")
  })

  it("comprueba los navegadores y los resolvers antes de reemplazar la imagen anterior", () => {
    expect(stage).toMatch(/^USER node$[\s\S]*^RUN .*worker\.mjs --comprobar/m)
  })

  it("trae lo que piden las salidas de respaldo, con cloudflared verificado", () => {
    expect(stage).toMatch(/apt-get install .*\bopenssh-client\b/)
    expect(stage).toMatch(/cloudflared\/releases\/download\/[\d.]+\/cloudflared-linux-amd64 &&\s+echo "[0-9a-f]{64} {2}\S+cloudflared" \| sha256sum -c -/)
  })

  it("no deja a `peajes` como la imagen que se arma por defecto", () => {
    expect([...dockerfile.matchAll(/^FROM .* AS (\S+)$/gm)].at(-1)?.[1]).toBe("prod")
  })
})

function deploy({ enabled = "1", running = [false, true], freeMb = 8000, builds = true, starts = true } = {}) {
  const source = /^deploy_peajes\(\) \{[\s\S]*?^\}/m.exec(read("scripts/deploy-prod.sh"))?.[0]
  if (!source) throw new Error("No se encontró deploy_peajes en scripts/deploy-prod.sh")
  const result = spawnSync("bash", ["-c", [
    "set -u -o pipefail",
    'LOG="$(mktemp)"; STATE="$(mktemp -d)"',
    `PEAJES_DEPLOY='${enabled}'; DEPLOY_LABEL=producción; PEAJES_MIN_FREE_MB=4096; PEAJES_SETTLE_SECONDS=0`,
    "IMAGE=ghcr.io/allopze/bodega:latest",
    `prod_sh() { echo ${freeMb}; }`,
    `build_image_on_prod() { echo "build $*" >> "$LOG"; return ${builds ? 0 : 1}; }`,
    `run_in_prod() {
  echo "$*" >> "$LOG"
  case "$*" in
    *"ps -q"*)
      n=$(( $(cat "$STATE/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$STATE/n"
      if [ "$n" = 1 ]; then ${running[0] ? "echo c0ffee" : "true"}; else ${running[1] ? "echo c0ffee" : "true"}; fi ;;
    *"up -d peajes"*) return ${starts ? 0 : 1} ;;
  esac
}`,
    source,
    'deploy_peajes; echo "status=$?"; echo "--- LOG"; cat "$LOG"',
  ].join("\n")], { encoding: "utf8", timeout: 20_000 })
  const [out = "", log = ""] = result.stdout.split("--- LOG")
  return { status: Number(/status=(\d+)/.exec(out)?.[1] ?? -1), built: log.includes("build peajes"), started: log.includes("up -d peajes"), log }
}

describe("deploy del servicio de Peajes", () => {
  it("arma la imagen que levanta el Compose", () => {
    const { status, log } = deploy()
    expect(status).toBe(0)
    expect(log).toContain("build peajes ghcr.io/allopze/bodega:latest-peajes empty --build-context bundles=bundles")
    expect(read("docker-compose.yml")).toContain("image: ghcr.io/${GITHUB_REPOSITORY:-chome/bodega}:${IMAGE_TAG:-latest}-peajes")
  })

  it("no lo toca en dev ni cuando falta memoria", () => {
    expect(deploy({ enabled: "0" })).toMatchObject({ status: 0, built: false, started: false })
    expect(deploy({ freeMb: 2000 })).toMatchObject({ status: 1, built: false, started: false })
    // Si ya está corriendo, su memoria ya está tomada.
    expect(deploy({ freeMb: 2000, running: [true, true] })).toMatchObject({ status: 0, started: true })
    expect(read("scripts/deploy-dev.sh")).toContain('export PEAJES_DEPLOY="${DEV_PEAJES:-0}"')
  })

  it("deja la versión anterior si la imagen no se arma y avisa si no queda en pie", () => {
    expect(deploy({ builds: false })).toMatchObject({ status: 1, started: false })
    expect(deploy({ starts: false }).status).toBe(1)
    expect(deploy({ running: [false, false] }).status).toBe(1)
  })

  it("corre después de publicar la release y sin revertirla", () => {
    const script = read("scripts/deploy-prod.sh")
    const call = script.indexOf('if ! run_timed "Servicio de Peajes (imagen y servicio)" deploy_peajes; then')
    expect(call).toBeGreaterThan(script.indexOf('run_timed "Lector de letra manuscrita (modelo y servicio)" deploy_paper_reader'))
  })
})
