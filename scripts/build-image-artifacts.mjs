#!/usr/bin/env node
// Compila en ESTA máquina, sin Docker, lo que el Dockerfile compila en sus
// etapas `bundles` y `build` (y `deps-target`, para la imagen `seed-dev`).
//
// Por qué: desde 2026-12-14 el desarrollo vive en un Mac sin Docker. El deploy
// compila acá y manda el resultado a SERVIDOR-CHOME, que sólo arma la etapa
// `prod` (apk, usuario, chequeo de binarios) con `--build-context`: las
// carpetas que deja este script reemplazan a las etapas `build` y `bundles`.
//
// El Dockerfile sigue siendo la única fuente: este script no repite ningún
// comando, ejecuta los `RUN` de cada etapa tal cual, con `/tmp/` y `/out/`
// apuntando a carpetas de trabajo (mismo truco que dockerfile-script-bundles.test.ts).
// El contexto se arma con las reglas de `.dockerignore`, así `next build` ve
// exactamente los archivos que vería dentro de Docker (sin `.env*`).
//
// Deja en --work:
//   context/                     el contexto de build, con node_modules y .next
//   out/                         lo que `bundles` juntaba en /out
//   deps-target/app/node_modules dependencias de linux para `seed-dev` (--target-deps)
//
// Uso: node scripts/build-image-artifacts.mjs --work ~/.cache/bodega-deploy/prod \
//        --target-arch amd64 [--target-deps] [--build-arg NOMBRE=valor ...]

import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

/** Instrucciones del Dockerfile con las continuaciones `\` unidas, como las ve Docker. */
export function dockerInstructions(dockerfile) {
  return dockerfile.replace(/\\\n/g, "").split("\n")
}

/**
 * Los `RUN` (sin sus `--mount=…`) y los `ARG` de una etapa, en orden. Las
 * etapas heredadas (`FROM build-base AS build`) no se incluyen: lo que hace
 * `build-base` (apk y `npm ci`) lo resuelve este script por su cuenta.
 */
export function stageInstructions(dockerfile, stage) {
  const runs = []
  const args = {}
  let current = null
  for (const line of dockerInstructions(dockerfile)) {
    const from = /^FROM\s.*\sAS\s+(\S+)\s*$/i.exec(line)
    if (from) {
      current = from[1]
      continue
    }
    if (current !== stage) continue
    const arg = /^ARG\s+([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/.exec(line)
    if (arg) args[arg[1]] = arg[2] ?? ""
    if (line.startsWith("RUN ")) runs.push(line.slice(4).replace(/^(?:--\S+\s+)+/, "").trim())
  }
  if (runs.length === 0) throw new Error(`El Dockerfile no tiene RUN en la etapa '${stage}'.`)
  return { runs, args }
}

/** Cambia las rutas absolutas de la imagen (`/tmp/…`, `/out/…`) por las de la carpeta de trabajo. */
export function mapContainerPaths(command, mapping) {
  return command.replace(/(^|[\s='"])\/(tmp|out)\//g, (match, before, dir) => {
    if (!(dir in mapping)) return match
    return `${before}${mapping[dir]}/`
  })
}

/** Un patrón de `.dockerignore` como expresión regular, con la semántica de moby/patternmatcher. */
function dockerPatternRegExp(pattern) {
  let source = "^"
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        i++
        if (pattern[i + 1] === "/") i++
        source += i + 1 >= pattern.length ? ".*" : "(.*/)?"
      } else {
        source += "[^/]*"
      }
    } else if (ch === "?") {
      source += "[^/]"
    } else if (ch === "\\" && i + 1 < pattern.length) {
      i++
      source += `\\${pattern[i]}`
    } else if (".+()|^${}".includes(ch)) {
      source += `\\${ch}`
    } else {
      source += ch
    }
  }
  return new RegExp(`${source}$`)
}

/**
 * Las reglas de `.dockerignore` como Docker las aplica: relativas a la raíz del
 * contexto (`*.md` excluye sólo los .md de la raíz), con `**`, con `!` para
 * volver a incluir y la última coincidencia ganando. Una ruta queda excluida
 * también si coincide una carpeta que la contiene.
 */
export function dockerignoreMatcher(text) {
  const rules = []
  for (const rawLine of text.split("\n")) {
    let line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const negate = line.startsWith("!")
    if (negate) line = line.slice(1).trim()
    const pattern = line.replace(/^\/+/, "").replace(/\/+$/, "").replace(/^(\.\/)+/, "")
    if (!pattern) continue
    rules.push({ negate, pattern, re: dockerPatternRegExp(pattern) })
  }

  const excluded = (relPath) => {
    const parts = relPath.split("/")
    let matched = false
    for (const rule of rules) {
      if (rule.negate !== matched) continue
      let match = rule.re.test(relPath)
      for (let i = 1; !match && i < parts.length; i++) match = rule.re.test(parts.slice(0, i).join("/"))
      if (match) matched = !rule.negate
    }
    return matched
  }
  // Una carpeta excluida se puede saltar entera salvo que un `!` apunte adentro.
  const mayReinclude = (relDir) =>
    rules.some((rule) => rule.negate && (rule.pattern.startsWith(`${relDir}/`) || /^[*?[]/.test(rule.pattern)))
  return { excluded, mayReinclude }
}

/** Rutas (relativas, con `/`) que Docker mandaría como contexto de build desde `srcDir`. */
export function contextFiles(srcDir) {
  const ignoreFile = join(srcDir, ".dockerignore")
  const { excluded, mayReinclude } = dockerignoreMatcher(existsSync(ignoreFile) ? readFileSync(ignoreFile, "utf8") : "")
  const files = []
  const walk = (relDir) => {
    for (const entry of readdirSync(join(srcDir, relDir), { withFileTypes: true })) {
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name
      const isExcluded = excluded(rel)
      if (entry.isDirectory()) {
        if (!isExcluded || mayReinclude(rel)) walk(rel)
      } else if (!isExcluded) {
        files.push(rel)
      }
    }
  }
  walk("")
  return files.sort()
}

/**
 * Deja `contextDir` igual al contexto de Docker. Conserva `node_modules` y
 * `.next` (las dependencias instaladas y la caché de Turbopack), que el
 * `.dockerignore` deja fuera del contexto y Docker tampoco recibe.
 */
export function syncContext(srcDir, contextDir, files = contextFiles(srcDir)) {
  const keep = new Set(["node_modules", ".next"])
  mkdirSync(contextDir, { recursive: true })
  for (const entry of readdirSync(contextDir)) {
    if (!keep.has(entry)) rmSync(join(contextDir, entry), { recursive: true, force: true })
  }
  for (const rel of files) {
    const from = join(srcDir, rel)
    const to = join(contextDir, rel)
    mkdirSync(dirname(to), { recursive: true })
    if (lstatSync(from).isSymbolicLink()) symlinkSync(readlinkSync(from), to)
    else copyFileSync(from, to)
  }
  return files.length
}

/** Archivos de lock que harían que Next/Turbopack tome otra carpeta como raíz del proyecto. */
export function ancestorLockfiles(dir) {
  const found = []
  for (let current = dirname(resolve(dir)); ; current = dirname(current)) {
    for (const name of ["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "bun.lock"]) {
      if (existsSync(join(current, name))) found.push(join(current, name))
    }
    if (dirname(current) === current) return found
  }
}

/**
 * Next anota la raíz del proyecto (`outputFileTracingRoot`, `turbopack.root`,
 * `repoRoot`) en server.js y required-server-files.json. Dentro de Docker esa
 * raíz es `/app`; acá es la carpeta de trabajo. Se reescribe en los archivos de
 * texto para dejar lo mismo que la imagen, y cualquier otra aparición (un
 * binario, un tipo de archivo no previsto) se devuelve para que el build falle.
 */
export function rewriteBuildRoot(root, from, to) {
  const needle = Buffer.from(from)
  const rewritten = []
  const leftover = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (entry.isFile()) {
        const content = readFileSync(file)
        if (!content.includes(needle)) continue
        if (/\.(js|mjs|cjs|json)$/.test(entry.name)) {
          writeFileSync(file, content.toString("utf8").split(from).join(to))
          rewritten.push(file)
        } else {
          leftover.push(file)
        }
      }
    }
  }
  walk(root)
  return { rewritten, leftover }
}

function sha256(...files) {
  const hash = createHash("sha256")
  for (const file of files) hash.update(readFileSync(file))
  hash.update(process.version)
  return hash.digest("hex")
}

function log(message) {
  console.log(`[build-image-artifacts] ${message}`)
}

/** Corre un comando de `RUN` con el entorno limpio de una etapa de Docker (sin el de esta sesión). */
function runShell(command, { cwd, env, label }) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("/bin/sh", ["-c", command], { cwd, env, stdio: ["ignore", "inherit", "inherit"] })
    child.on("error", reject)
    child.on("exit", (code, signal) => {
      if (code === 0) resolvePromise()
      else reject(new Error(`${label} falló (${signal ?? `código ${code}`}): ${command.slice(0, 160)}`))
    })
  })
}

async function runStage(dockerfile, stage, { cwd, work, baseEnv, buildArgs }) {
  const { runs, args } = stageInstructions(dockerfile, stage)
  const env = { ...baseEnv }
  for (const [name, fallback] of Object.entries(args)) env[name] = buildArgs[name] ?? fallback
  for (const [index, run] of runs.entries()) {
    await runShell(mapContainerPaths(run, { tmp: join(work, "tmp"), out: join(work, "out") }), {
      cwd,
      env,
      label: `${stage} RUN ${index + 1}/${runs.length}`,
    })
  }
}

function parseArgs(argv) {
  const options = { buildArgs: {}, targetDeps: false }
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    if (key === "--target-deps") options.targetDeps = true
    else if (key === "--build-arg") {
      const [name, ...value] = (argv[++i] ?? "").split("=")
      if (!name) throw new Error("--build-arg necesita NOMBRE=valor")
      options.buildArgs[name] = value.join("=")
    } else if (key === "--work" || key === "--src" || key === "--target-arch") {
      const value = argv[++i]
      if (!value) throw new Error(`Falta el valor de ${key}`)
      options[key.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = value
    } else throw new Error(`Argumento inválido: ${key}`)
  }
  return options
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const src = resolve(options.src ?? process.cwd())
  if (!options.work) throw new Error("Falta --work")
  if (!options.targetArch) throw new Error("Falta --target-arch (amd64 o arm64)")
  const work = resolve(options.work)
  const context = join(work, "context")
  const dockerfile = readFileSync(join(src, "Dockerfile"), "utf8")

  // La imagen compila con node:22.24: otra versión podría compilar distinto.
  const wanted = /^FROM\s.*node:(\d+\.\d+)-alpine\s+AS\s+build-base/m.exec(dockerfile)?.[1]
  if (wanted && !process.version.startsWith(`v${wanted}.`)) {
    throw new Error(`El Dockerfile compila con Node ${wanted} y esta sesión usa ${process.version}. Usa \`fnm use\` en el repo.`)
  }
  const lockfiles = ancestorLockfiles(context)
  if (lockfiles.length > 0) {
    throw new Error(`Hay lockfiles sobre ${context} y Next tomaría otra raíz de proyecto: ${lockfiles.join(", ")}. Usa otro --work.`)
  }

  // Entorno de una etapa de Docker: nada de la sesión del operador (DATABASE_URL,
  // NEXT_PUBLIC_*, NODE_ENV…) se cuela en la compilación.
  const baseEnv = { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? work }
  if (process.env.TMPDIR) baseEnv.TMPDIR = process.env.TMPDIR

  const started = Date.now()
  log(`contexto: ${syncContext(src, context)} archivos según .dockerignore -> ${context}`)

  const depsStamp = join(context, "node_modules", ".bodega-deps-sha256")
  const depsSum = sha256(join(context, "package.json"), join(context, "package-lock.json"))
  if (!existsSync(depsStamp) || readFileSync(depsStamp, "utf8").trim() !== depsSum) {
    log("npm ci --include=dev (cambió el lockfile o no había dependencias)")
    await runShell("npm ci --include=dev --no-audit --no-fund", { cwd: context, env: baseEnv, label: "npm ci" })
    writeFileSync(depsStamp, `${depsSum}\n`)
  } else {
    log("dependencias al día (mismo lockfile)")
  }

  // Docker arranca cada build con /tmp y /out vacíos y sin .next (sólo la caché montada).
  for (const dir of ["tmp", "out"]) rmSync(join(work, dir), { recursive: true, force: true })
  mkdirSync(join(work, "tmp"), { recursive: true })
  if (existsSync(join(context, ".next"))) {
    for (const entry of readdirSync(join(context, ".next"))) {
      if (entry !== "cache") rmSync(join(context, ".next", entry), { recursive: true, force: true })
    }
  }

  const buildArgs = { ...options.buildArgs, TARGETARCH: options.targetArch }
  const stageOptions = { cwd: context, work, baseEnv, buildArgs }
  // `bundles` y `build` son etapas hermanas que BuildKit corría en paralelo.
  const jobs = [runStage(dockerfile, "bundles", stageOptions), runStage(dockerfile, "build", stageOptions)]

  if (options.targetDeps) {
    // `deps-target`: `npm ci --os=linux --libc=musl --cpu=…` sobre package*.json.
    const app = join(work, "deps-target", "app")
    mkdirSync(app, { recursive: true })
    for (const file of ["package.json", "package-lock.json"]) copyFileSync(join(context, file), join(app, file))
    const stamp = join(work, "deps-target", ".bodega-deps-sha256")
    const sum = sha256(join(app, "package.json"), join(app, "package-lock.json")) + options.targetArch
    if (!existsSync(stamp) || readFileSync(stamp, "utf8").trim() !== sum) {
      jobs.push(
        runStage(dockerfile, "deps-target", { ...stageOptions, cwd: app }).then(() => writeFileSync(stamp, `${sum}\n`)),
      )
    } else {
      log("deps-target al día (mismo lockfile)")
    }
  }

  const results = await Promise.allSettled(jobs)
  const failed = results.filter((result) => result.status === "rejected")
  if (failed.length > 0) throw new Error(failed.map((result) => result.reason?.message ?? result.reason).join("\n"))

  for (const required of [join(context, ".next/standalone/server.js"), join(context, ".next/static"), join(work, "out/scripts")]) {
    if (!existsSync(required)) throw new Error(`Falta ${required} después de compilar.`)
  }
  const leftovers = []
  for (const dir of [join(context, ".next/standalone"), join(context, ".next/static"), join(work, "out")]) {
    const { rewritten, leftover } = rewriteBuildRoot(dir, context, "/app")
    if (rewritten.length > 0) log(`raíz ${context} -> /app en ${rewritten.length} archivo(s) de ${dir.slice(work.length + 1)}`)
    leftovers.push(...leftover)
  }
  if (leftovers.length > 0) {
    throw new Error(`La ruta de esta máquina quedó en archivos que no se pueden reescribir:\n  ${leftovers.join("\n  ")}`)
  }
  const du = spawnSync("du", ["-sh", join(context, ".next/standalone"), join(context, ".next/static"), join(work, "out")], {
    encoding: "utf8",
  })
  log(`listo en ${Math.round((Date.now() - started) / 1000)} s\n${du.stdout.trimEnd()}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[build-image-artifacts] ${error instanceof Error ? error.message : error}`)
    process.exit(1)
  })
}
