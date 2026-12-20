#!/usr/bin/env node
// Deja los paquetes nativos de un árbol `node_modules` en la plataforma de
// destino de la imagen (linux musl, la de node:22-alpine).
//
// Por qué: la etapa `build` del Dockerfile corre en la máquina que compila
// (`$BUILDPLATFORM`), y desde 2026-12-14 también fuera de Docker, en un Mac
// (scripts/build-image-artifacts.mjs). El tracer de Next copia al standalone los
// binarios de sharp y canvas de ESA máquina. Este script cambia cada paquete de
// plataforma de la máquina que compila por su par de la plataforma de destino:
//
//   @img/sharp-darwin-arm64           -> @img/sharp-linuxmusl-x64
//   @img/sharp-libvips-darwin-arm64   -> @img/sharp-libvips-linuxmusl-x64
//   @napi-rs/canvas-darwin-arm64      -> @napi-rs/canvas-linux-x64-musl
//   @img/sharp-linuxmusl-arm64        -> @img/sharp-linuxmusl-x64
//
// El par sale del lockfile: el paquete con el mismo nombre sin los segmentos de
// plataforma cuyo `os`/`cpu`/`libc` sirve en el destino, con su versión y su
// hash. `npm pack` lo descarga y el script rechaza cualquier tarball cuyo hash
// no sea el del lockfile. Al final revisa todo el árbol y falla si queda un ELF
// de otra máquina o un binario de macOS (Mach-O). Si nada hay que cambiar, sólo
// revisa.
//
// Uso: node scripts/retarget-native-modules.mjs --root .next/standalone --target-arch amd64

import { execFileSync } from "node:child_process"
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

/** `TARGETARCH` de Docker -> `process.arch` / campo `cpu` de npm. */
export const DOCKER_ARCH_TO_NPM_CPU = Object.freeze({ amd64: "x64", arm64: "arm64" })

/** Campo `e_machine` del encabezado ELF por arquitectura de npm. */
export const ELF_MACHINE_BY_CPU = Object.freeze({ x64: 0x3e, arm64: 0xb7 })

/** Segmentos de nombre que sólo dicen la plataforma (`@img/sharp-linuxmusl-x64` -> `@img/sharp`). */
const PLATFORM_SEGMENTS = new Set([
  "darwin", "linux", "linuxmusl", "win32", "freebsd", "openbsd", "netbsd", "sunos", "android", "aix",
  "x64", "arm64", "arm", "ia32", "x32", "wasm32", "s390x", "ppc64", "riscv64", "loong64", "mips64el", "universal",
  "musl", "gnu", "gnueabihf", "musleabihf", "gnux32", "msvc", "eabi", "androideabi",
])

/** El nombre sin sus segmentos de plataforma: dos paquetes con el mismo son pares. */
export function platformStem(name) {
  const slash = name.startsWith("@") ? name.indexOf("/") + 1 : 0
  return name.slice(0, slash) + name.slice(slash).split("-").filter((part) => !PLATFORM_SEGMENTS.has(part)).join("-")
}

/** libc que declara un paquete (`libc` del manifiesto o, si no lo trae, su nombre). */
function libcOf(name, libc) {
  if (Array.isArray(libc) && libc.length > 0) return libc[0]
  const parts = name.split(/[-/]/)
  if (parts.some((part) => part === "musl" || part === "linuxmusl" || part === "musleabihf")) return "musl"
  if (parts.some((part) => part === "gnu" || part === "gnueabihf" || part === "gnux32")) return "glibc"
  return null
}

/**
 * ¿Corre un paquete (`os`, `cpu`, `libc` del manifiesto o del lockfile) en
 * `platform`? Sin `platform.libc` la libc no se mira.
 */
export function fitsPlatform(name, meta, platform) {
  if (Array.isArray(meta.os) && meta.os.length > 0 && !meta.os.includes(platform.os)) return false
  if (Array.isArray(meta.cpu) && meta.cpu.length > 0 && !meta.cpu.includes(platform.cpu)) return false
  const libc = libcOf(name, meta.libc)
  return platform.os !== "linux" || !platform.libc || libc === null || libc === platform.libc
}

function describePlatform(platform) {
  return [platform.os, platform.cpu, platform.os === "linux" ? platform.libc : null].filter(Boolean).join("-")
}

/**
 * Paquetes con campo `cpu` u `os` bajo un `node_modules`, incluidos los scoped
 * y los `node_modules` anidados. Los enlaces simbólicos no se siguen. `lockKey`
 * es su clave en package-lock.json (el árbol replica el de `node_modules`).
 */
export function findPlatformPackages(nodeModulesDir) {
  const found = []
  const visitPackage = (pkgDir) => {
    const manifestPath = join(pkgDir, "package.json")
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
      const hasCpu = Array.isArray(manifest.cpu) && manifest.cpu.length > 0
      const hasOs = Array.isArray(manifest.os) && manifest.os.length > 0
      if ((hasCpu || hasOs) && manifest.name) {
        found.push({
          dir: pkgDir,
          name: manifest.name,
          version: manifest.version,
          cpu: hasCpu ? manifest.cpu : [],
          ...(hasOs ? { os: manifest.os } : {}),
          ...(manifest.libc ? { libc: manifest.libc } : {}),
          lockKey: `node_modules/${relative(nodeModulesDir, pkgDir).split(sep).join("/")}`,
        })
      }
    }
    const nested = join(pkgDir, "node_modules")
    if (existsSync(nested)) walk(nested)
  }
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue
      const entryPath = join(dir, entry.name)
      if (entry.name.startsWith("@")) {
        for (const scoped of readdirSync(entryPath, { withFileTypes: true })) {
          if (scoped.isDirectory()) visitPackage(join(entryPath, scoped.name))
        }
      } else {
        visitPackage(entryPath)
      }
    }
  }
  if (existsSync(nodeModulesDir)) walk(nodeModulesDir)
  return found
}

/** `e_machine` de un archivo ELF, o `null` si no es ELF. */
export function elfMachine(filePath) {
  const fd = openSync(filePath, "r")
  try {
    const header = Buffer.alloc(20)
    if (readSync(fd, header, 0, 20, 0) < 20) return null
    if (header[0] !== 0x7f || header[1] !== 0x45 || header[2] !== 0x4c || header[3] !== 0x46) return null
    // EI_DATA (byte 5): 1 = little endian, 2 = big endian.
    return header[5] === 2 ? header.readUInt16BE(18) : header.readUInt16LE(18)
  } finally {
    closeSync(fd)
  }
}

/**
 * ¿Es un binario de macOS (Mach-O)? Los de una sola arquitectura se reconocen
 * siempre; los universales (`cafebabe`) sólo en `.node`/`.dylib`, porque esa
 * misma firma abre los `.class` de Java.
 */
export function isMachO(filePath) {
  const fd = openSync(filePath, "r")
  try {
    const header = Buffer.alloc(4)
    if (readSync(fd, header, 0, 4, 0) < 4) return false
    const magic = header.toString("hex")
    if (["feedface", "feedfacf", "cefaedfe", "cffaedfe"].includes(magic)) return true
    return magic === "cafebabe" && /\.(node|dylib)$/.test(filePath)
  } finally {
    closeSync(fd)
  }
}

/** Binarios bajo `root` que no corren en `targetCpu`: ELF de otra máquina o Mach-O. */
export function findForeignBinaries(root, targetCpu) {
  const expected = ELF_MACHINE_BY_CPU[targetCpu]
  if (expected === undefined) throw new Error(`Arquitectura sin código ELF conocido: ${targetCpu}`)
  const foreign = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const entryPath = join(dir, entry.name)
      if (entry.isDirectory()) walk(entryPath)
      else if (entry.isFile()) {
        const machine = elfMachine(entryPath)
        if ((machine !== null && machine !== expected) || (machine === null && isMachO(entryPath))) foreign.push(entryPath)
      }
    }
  }
  walk(root)
  return foreign
}

/**
 * Plan de reemplazos: por cada paquete de la máquina que compila que no corre
 * en el destino, su par en el lockfile (mismo `platformStem`, `os`/`cpu`/`libc`
 * del destino). Un paquete opcional sin par (`fsevents`, que sólo existe para
 * macOS) se quita: es lo que npm haría al instalar en el destino (`to: null`).
 * Lanza si no hay par para uno obligatorio, o si hay más de uno.
 */
export function planReplacements(packages, lockPackages, build, target) {
  const candidates = Object.entries(lockPackages)
    .filter(([key, entry]) => key.startsWith("node_modules/") && !key.slice(13).includes("/node_modules/") && (entry.os || entry.cpu))
    .map(([key, entry]) => ({ name: key.slice(13), entry }))
    .filter(({ name, entry }) => fitsPlatform(name, entry, target))
  const plan = []
  for (const pkg of packages) {
    // Ya corre en el destino, o no es de la máquina que compila (sharp-wasm32): se queda.
    if (fitsPlatform(pkg.name, pkg, target) || !fitsPlatform(pkg.name, pkg, build)) continue
    const stem = platformStem(pkg.name)
    const pairs = candidates.filter((candidate) => platformStem(candidate.name) === stem)
    if (pairs.length === 0 && pkg.lockKey && lockPackages[pkg.lockKey]?.optional === true) {
      plan.push({ from: pkg.name, fromDir: pkg.dir, to: null })
      continue
    }
    // El npm 10.9.2 del Mac borra los `"libc"` del lockfile al instalar: sin ellos
    // @img/sharp-linux-x64 (glibc) también parece servir en musl. Entre varios,
    // vale el único que declara la libc del destino (en el lockfile o en el nombre).
    const declared = pairs.length > 1 && target.libc ? pairs.filter(({ name, entry }) => libcOf(name, entry.libc) === target.libc) : pairs
    const pair = declared.length === 1 ? declared[0] : pairs.length === 1 ? pairs[0] : undefined
    if (!pair?.entry.version || !pair.entry.integrity) {
      throw new Error(
        `No hay par ${describePlatform(target)} para ${pkg.name} en package-lock.json` +
          (pairs.length > 1 ? ` (hay ${pairs.length}: ${pairs.map((p) => p.name).join(", ")})` : "") +
          ". Sin él la imagen llevaría un binario que no corre en el destino.",
      )
    }
    const nodeModulesDir = pkg.dir.slice(0, pkg.dir.length - pkg.name.length - 1)
    plan.push({
      from: pkg.name,
      fromDir: pkg.dir,
      to: pair.name,
      toDir: join(nodeModulesDir, pair.name),
      version: pair.entry.version,
      integrity: pair.entry.integrity,
    })
  }
  return plan
}

/** Descarga `name@version` con npm, exige el hash del lockfile y devuelve la carpeta del paquete. */
function fetchPackage(name, version, integrity) {
  const workDir = mkdtempSync(join(tmpdir(), "retarget-"))
  const output = execFileSync("npm", ["pack", `${name}@${version}`, "--json", "--pack-destination", workDir], {
    cwd: workDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  })
  // npm 10 (el de la imagen) responde un arreglo; npm 12, un objeto por nombre.
  const parsed = JSON.parse(output)
  const packed = Array.isArray(parsed) ? parsed[0] : Object.values(parsed ?? {})[0]
  if (!packed || packed.integrity !== integrity) {
    throw new Error(`El tarball de ${name}@${version} no tiene el hash del lockfile (${packed?.integrity} ≠ ${integrity}).`)
  }
  const extractDir = join(workDir, "extract")
  mkdirSync(extractDir)
  execFileSync("tar", ["-xzf", join(workDir, packed.filename), "-C", extractDir])
  return join(extractDir, "package")
}

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]
    const value = argv[i + 1]
    if (!key?.startsWith("--") || value === undefined) throw new Error(`Argumento inválido: ${key}`)
    args[key.slice(2)] = value
  }
  return args
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const root = resolve(args.root ?? "")
  const targetCpu = DOCKER_ARCH_TO_NPM_CPU[args["target-arch"]]
  const lockfile = resolve(args.lockfile ?? "package-lock.json")
  if (!args.root || !existsSync(root)) throw new Error(`--root no existe: ${args.root}`)
  if (!targetCpu) throw new Error(`--target-arch no soportada: ${args["target-arch"]} (amd64 o arm64)`)

  // La imagen es node:22-alpine: linux con musl.
  const build = { os: process.platform, cpu: process.arch }
  const target = { os: "linux", cpu: targetCpu, libc: "musl" }
  const lockPackages = JSON.parse(readFileSync(lockfile, "utf8")).packages ?? {}
  const plan = planReplacements(findPlatformPackages(join(root, "node_modules")), lockPackages, build, target)

  for (const step of plan) {
    if (step.to === null) {
      rmSync(step.fromDir, { recursive: true, force: true })
      console.log(`[retarget] ${step.from} se quita (opcional y sin par: npm no lo instala en ${describePlatform(target)})`)
      continue
    }
    // Primero el reemplazo, verificado; recién después se quita el original.
    if (existsSync(step.toDir)) {
      console.log(`[retarget] ${step.from} -> ${step.to} (ya estaba)`)
    } else {
      const fetched = fetchPackage(step.to, step.version, step.integrity)
      mkdirSync(dirname(step.toDir), { recursive: true })
      renameSync(fetched, step.toDir)
      console.log(`[retarget] ${step.from} -> ${step.to}@${step.version}`)
    }
    rmSync(step.fromDir, { recursive: true, force: true })
  }

  const foreign = findForeignBinaries(root, targetCpu)
  if (foreign.length > 0) {
    console.error(`[retarget] binarios que no son ${describePlatform(target)} en ${relative(process.cwd(), root) || "."}:`)
    for (const file of foreign) console.error(`  ${relative(root, file)}`)
    process.exit(1)
  }
  console.log(
    `[retarget] ${describePlatform(build)} -> ${describePlatform(target)}: ${plan.length} paquete(s) reemplazado(s); ningún binario de otra arquitectura.`,
  )
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`[retarget] ${error instanceof Error ? error.message : error}`)
    process.exit(1)
  }
}
