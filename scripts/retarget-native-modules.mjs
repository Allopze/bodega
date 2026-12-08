#!/usr/bin/env node
// Deja los paquetes nativos de un árbol `node_modules` en la arquitectura de
// destino de la imagen.
//
// Por qué: la etapa `build` del Dockerfile corre en la máquina que compila
// (`$BUILDPLATFORM`), porque Node emulado con QEMU se cuelga o se cae. Desde
// 2026-12 esa máquina es una Ampere A1 (arm64) y producción es x86_64, así que
// el tracer de Next copia al standalone los binarios de sharp y canvas para
// arm64. Este script cambia cada paquete de plataforma de la máquina que
// compila por su par de la arquitectura de destino:
//
//   @img/sharp-linuxmusl-arm64        -> @img/sharp-linuxmusl-x64
//   @napi-rs/canvas-linux-arm64-musl  -> @napi-rs/canvas-linux-x64-musl
//
// El par sale del lockfile, con su versión y su hash: `npm pack` lo descarga y
// el script rechaza cualquier tarball cuyo hash no sea el del lockfile. Al
// final revisa todos los ELF del árbol y falla si queda uno de otra máquina.
// Cuando ambas arquitecturas son la misma (compilar en x86 para x86), sólo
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
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

/** `TARGETARCH` de Docker -> `process.arch` / campo `cpu` de npm. */
export const DOCKER_ARCH_TO_NPM_CPU = Object.freeze({ amd64: "x64", arm64: "arm64" })

/** Campo `e_machine` del encabezado ELF por arquitectura de npm. */
export const ELF_MACHINE_BY_CPU = Object.freeze({ x64: 0x3e, arm64: 0xb7 })

/**
 * Nombre del par de otra arquitectura: cambia el segmento de CPU delimitado por
 * `-` (o el inicio del nombre sin scope). `null` si el nombre no lo trae.
 */
export function counterpartName(name, fromCpu, toCpu) {
  const pattern = new RegExp(`(^|[-/])${fromCpu}(?=$|-)`)
  if (!pattern.test(name)) return null
  return name.replace(pattern, `$1${toCpu}`)
}

/**
 * Paquetes con campo `cpu` bajo un `node_modules`, incluidos los scoped y los
 * `node_modules` anidados. Los enlaces simbólicos no se siguen.
 */
export function findPlatformPackages(nodeModulesDir) {
  const found = []
  const visitPackage = (pkgDir) => {
    const manifestPath = join(pkgDir, "package.json")
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
      if (Array.isArray(manifest.cpu) && manifest.cpu.length > 0 && manifest.name) {
        found.push({ dir: pkgDir, name: manifest.name, version: manifest.version, cpu: manifest.cpu })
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

/** Archivos ELF bajo `root` cuya máquina no es la de `targetCpu`. */
export function findForeignElf(root, targetCpu) {
  const expected = ELF_MACHINE_BY_CPU[targetCpu]
  if (expected === undefined) throw new Error(`Arquitectura sin código ELF conocido: ${targetCpu}`)
  const foreign = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const entryPath = join(dir, entry.name)
      if (entry.isDirectory()) walk(entryPath)
      else if (entry.isFile()) {
        const machine = elfMachine(entryPath)
        if (machine !== null && machine !== expected) foreign.push(entryPath)
      }
    }
  }
  walk(root)
  return foreign
}

/**
 * Plan de reemplazos: por cada paquete de la CPU que compila que no sirve en el
 * destino, su par en el lockfile. Lanza si algún par no está en el lockfile.
 */
export function planReplacements(packages, lockPackages, buildCpu, targetCpu) {
  if (buildCpu === targetCpu) return []
  const plan = []
  for (const pkg of packages) {
    // `cpu` que ya incluye el destino (o ninguno de los dos, como sharp-wasm32): se queda.
    if (pkg.cpu.includes(targetCpu) || !pkg.cpu.includes(buildCpu)) continue
    const target = counterpartName(pkg.name, buildCpu, targetCpu)
    const lockEntry = target ? lockPackages[`node_modules/${target}`] : undefined
    if (!target || !lockEntry?.version || !lockEntry.integrity) {
      throw new Error(
        `No hay par ${targetCpu} para ${pkg.name} en package-lock.json` +
          (target ? ` (se buscó ${target})` : "") +
          ". Sin él la imagen llevaría un binario que no corre en el destino.",
      )
    }
    const nodeModulesDir = pkg.dir.slice(0, pkg.dir.length - pkg.name.length - 1)
    plan.push({
      from: pkg.name,
      fromDir: pkg.dir,
      to: target,
      toDir: join(nodeModulesDir, target),
      version: lockEntry.version,
      integrity: lockEntry.integrity,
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

  const buildCpu = process.arch
  const lockPackages = JSON.parse(readFileSync(lockfile, "utf8")).packages ?? {}
  const plan = planReplacements(findPlatformPackages(join(root, "node_modules")), lockPackages, buildCpu, targetCpu)

  for (const step of plan) {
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

  const foreign = findForeignElf(root, targetCpu)
  if (foreign.length > 0) {
    console.error(`[retarget] binarios que no son ${targetCpu} en ${relative(process.cwd(), root) || "."}:`)
    for (const file of foreign) console.error(`  ${relative(root, file)}`)
    process.exit(1)
  }
  console.log(
    `[retarget] ${buildCpu} -> ${targetCpu}: ${plan.length} paquete(s) reemplazado(s); ningún binario de otra arquitectura.`,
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
