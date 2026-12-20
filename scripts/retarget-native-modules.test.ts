import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  elfMachine,
  findForeignBinaries,
  findPlatformPackages,
  fitsPlatform,
  isMachO,
  planReplacements,
  platformStem,
} from "./retarget-native-modules.mjs"

const script = path.join(process.cwd(), "scripts/retarget-native-modules.mjs")
const sandboxes: string[] = []

function sandbox() {
  const dir = mkdtempSync(path.join(tmpdir(), "retarget-test-"))
  sandboxes.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of sandboxes.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function writePackage(dir: string, manifest: Record<string, unknown>) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, "package.json"), JSON.stringify(manifest))
}

/** Encabezado ELF de 64 bits little endian con la máquina pedida. */
function writeElf(file: string, machine: number) {
  mkdirSync(path.dirname(file), { recursive: true })
  const header = Buffer.alloc(64)
  header.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1], 0)
  header.writeUInt16LE(3, 16)
  header.writeUInt16LE(machine, 18)
  writeFileSync(file, header)
}

const X64 = 0x3e
const ARM64 = 0xb7

const LINUX_ARM64 = { os: "linux", cpu: "arm64" }
const DARWIN_ARM64 = { os: "darwin", cpu: "arm64" }
const MUSL_X64 = { os: "linux", cpu: "x64", libc: "musl" }

describe("retarget-native-modules", () => {
  it("reconoce pares por el nombre sin sus segmentos de plataforma", () => {
    expect(platformStem("@img/sharp-linuxmusl-arm64")).toBe("@img/sharp")
    expect(platformStem("@img/sharp-darwin-arm64")).toBe("@img/sharp")
    expect(platformStem("@img/sharp-libvips-darwin-arm64")).toBe("@img/sharp-libvips")
    expect(platformStem("@img/sharp-libvips-linuxmusl-x64")).toBe("@img/sharp-libvips")
    expect(platformStem("@napi-rs/canvas-linux-x64-musl")).toBe("@napi-rs/canvas")
    expect(platformStem("@napi-rs/canvas-darwin-arm64")).toBe("@napi-rs/canvas")
    expect(platformStem("@esbuild/linux-arm64")).toBe("@esbuild/")
  })

  it("decide si un paquete corre en linux musl por os, cpu y libc (o por su nombre)", () => {
    expect(fitsPlatform("@img/sharp-linuxmusl-x64", { os: ["linux"], cpu: ["x64"], libc: ["musl"] }, MUSL_X64)).toBe(true)
    expect(fitsPlatform("@img/sharp-linux-x64", { os: ["linux"], cpu: ["x64"], libc: ["glibc"] }, MUSL_X64)).toBe(false)
    expect(fitsPlatform("@img/sharp-darwin-arm64", { os: ["darwin"], cpu: ["arm64"] }, MUSL_X64)).toBe(false)
    // canvas no declara libc: lo dice el nombre.
    expect(fitsPlatform("@napi-rs/canvas-linux-x64-musl", { os: ["linux"], cpu: ["x64"] }, MUSL_X64)).toBe(true)
    expect(fitsPlatform("@napi-rs/canvas-linux-x64-gnu", { os: ["linux"], cpu: ["x64"] }, MUSL_X64)).toBe(false)
    expect(fitsPlatform("multi", { cpu: ["x64", "arm64"] }, MUSL_X64)).toBe(true)
  })

  it("encuentra paquetes de plataforma con scope y anidados, sin los que no declaran cpu", () => {
    const root = sandbox()
    const nm = path.join(root, "node_modules")
    writePackage(path.join(nm, "@img/sharp-linuxmusl-arm64"), { name: "@img/sharp-linuxmusl-arm64", version: "0.35.5", cpu: ["arm64"] })
    writePackage(path.join(nm, "@img/sharp-wasm32"), { name: "@img/sharp-wasm32", version: "0.35.5", cpu: ["wasm32"] })
    writePackage(path.join(nm, "sharp"), { name: "sharp", version: "0.35.5" })
    writePackage(path.join(nm, "sharp/node_modules/@napi-rs/canvas-linux-arm64-musl"), {
      name: "@napi-rs/canvas-linux-arm64-musl",
      version: "1.0.3",
      cpu: ["arm64"],
    })

    const names = findPlatformPackages(nm).map((pkg: { name: string }) => pkg.name).sort()
    expect(names).toEqual(["@img/sharp-linuxmusl-arm64", "@img/sharp-wasm32", "@napi-rs/canvas-linux-arm64-musl"])
  })

  it("planea el par del lockfile junto al original y deja quieto lo que ya sirve o no es de CPU", () => {
    const nm = "/x/node_modules"
    const packages = [
      { dir: `${nm}/@img/sharp-linuxmusl-arm64`, name: "@img/sharp-linuxmusl-arm64", version: "0.35.5", cpu: ["arm64"] },
      { dir: `${nm}/sharp/node_modules/@napi-rs/canvas-linux-arm64-musl`, name: "@napi-rs/canvas-linux-arm64-musl", version: "1.0.3", cpu: ["arm64"] },
      { dir: `${nm}/@img/sharp-wasm32`, name: "@img/sharp-wasm32", version: "0.35.5", cpu: ["wasm32"] },
      { dir: `${nm}/multi`, name: "multi", version: "1.0.0", cpu: ["x64", "arm64"] },
    ]
    const lock = {
      "node_modules/@img/sharp-linuxmusl-x64": { version: "0.35.5", integrity: "sha512-sharp", os: ["linux"], cpu: ["x64"], libc: ["musl"] },
      "node_modules/@img/sharp-linux-x64": { version: "0.35.5", integrity: "sha512-glibc", os: ["linux"], cpu: ["x64"], libc: ["glibc"] },
      "node_modules/@napi-rs/canvas-linux-x64-musl": { version: "1.0.3", integrity: "sha512-canvas", os: ["linux"], cpu: ["x64"] },
      "node_modules/@napi-rs/canvas-linux-x64-gnu": { version: "1.0.3", integrity: "sha512-gnu", os: ["linux"], cpu: ["x64"] },
    }

    expect(planReplacements(packages, lock, LINUX_ARM64, MUSL_X64)).toEqual([
      {
        from: "@img/sharp-linuxmusl-arm64",
        fromDir: `${nm}/@img/sharp-linuxmusl-arm64`,
        to: "@img/sharp-linuxmusl-x64",
        toDir: `${nm}/@img/sharp-linuxmusl-x64`,
        version: "0.35.5",
        integrity: "sha512-sharp",
      },
      {
        from: "@napi-rs/canvas-linux-arm64-musl",
        fromDir: `${nm}/sharp/node_modules/@napi-rs/canvas-linux-arm64-musl`,
        to: "@napi-rs/canvas-linux-x64-musl",
        toDir: `${nm}/sharp/node_modules/@napi-rs/canvas-linux-x64-musl`,
        version: "1.0.3",
        integrity: "sha512-canvas",
      },
    ])
    // Misma plataforma: nada que cambiar.
    expect(planReplacements(packages, lock, LINUX_ARM64, { os: "linux", cpu: "arm64", libc: "musl" })).toEqual([])
  })

  it("desde un Mac cambia sharp, libvips y canvas de darwin por los de linux musl", () => {
    const nm = "/x/node_modules"
    const packages = [
      { dir: `${nm}/@img/sharp-darwin-arm64`, name: "@img/sharp-darwin-arm64", version: "0.35.5", os: ["darwin"], cpu: ["arm64"] },
      { dir: `${nm}/@img/sharp-libvips-darwin-arm64`, name: "@img/sharp-libvips-darwin-arm64", version: "1.3.4", os: ["darwin"], cpu: ["arm64"] },
      { dir: `${nm}/@napi-rs/canvas-darwin-arm64`, name: "@napi-rs/canvas-darwin-arm64", version: "1.0.3", os: ["darwin"], cpu: ["arm64"] },
    ]
    const lock = {
      "node_modules/@img/sharp-linuxmusl-x64": { version: "0.35.5", integrity: "sha512-a", os: ["linux"], cpu: ["x64"], libc: ["musl"] },
      "node_modules/@img/sharp-libvips-linuxmusl-x64": { version: "1.3.4", integrity: "sha512-b", os: ["linux"], cpu: ["x64"], libc: ["musl"] },
      "node_modules/@img/sharp-libvips-linux-x64": { version: "1.3.4", integrity: "sha512-c", os: ["linux"], cpu: ["x64"], libc: ["glibc"] },
      "node_modules/@napi-rs/canvas-linux-x64-musl": { version: "1.0.3", integrity: "sha512-d", os: ["linux"], cpu: ["x64"] },
      "node_modules/@napi-rs/canvas-linux-x64-gnu": { version: "1.0.3", integrity: "sha512-e", os: ["linux"], cpu: ["x64"] },
      "node_modules/sharp/node_modules/@img/sharp-linuxmusl-x64": { version: "9.9.9", integrity: "sha512-anidado", os: ["linux"], cpu: ["x64"] },
    }
    expect(planReplacements(packages, lock, DARWIN_ARM64, MUSL_X64).map((step) => `${step.from} -> ${step.to}@${step.version}`)).toEqual([
      "@img/sharp-darwin-arm64 -> @img/sharp-linuxmusl-x64@0.35.5",
      "@img/sharp-libvips-darwin-arm64 -> @img/sharp-libvips-linuxmusl-x64@1.3.4",
      "@napi-rs/canvas-darwin-arm64 -> @napi-rs/canvas-linux-x64-musl@1.0.3",
    ])
  })

  it("quita un paquete opcional que sólo existe para la máquina que compila (fsevents)", () => {
    const packages = [
      { dir: "/x/node_modules/fsevents", name: "fsevents", version: "2.3.3", cpu: [], os: ["darwin"], lockKey: "node_modules/fsevents" },
      {
        dir: "/x/node_modules/playwright/node_modules/fsevents",
        name: "fsevents",
        version: "2.3.2",
        cpu: [],
        os: ["darwin"],
        lockKey: "node_modules/playwright/node_modules/fsevents",
      },
    ]
    const lock = {
      "node_modules/fsevents": { version: "2.3.3", integrity: "sha512-f", os: ["darwin"], optional: true },
      "node_modules/playwright/node_modules/fsevents": { version: "2.3.2", integrity: "sha512-p", os: ["darwin"], optional: true },
    }
    expect(planReplacements(packages, lock, DARWIN_ARM64, MUSL_X64)).toEqual([
      { from: "fsevents", fromDir: "/x/node_modules/fsevents", to: null },
      { from: "fsevents", fromDir: "/x/node_modules/playwright/node_modules/fsevents", to: null },
    ])
    // Si no es opcional, el destino lo necesitaría: no se quita en silencio.
    expect(() =>
      planReplacements(packages, { "node_modules/fsevents": { version: "2.3.3", os: ["darwin"] } }, DARWIN_ARM64, MUSL_X64),
    ).toThrow(/No hay par linux-x64-musl para fsevents/)
  })

  it("falla si el lockfile no trae el par, en vez de dejar un binario que no corre", () => {
    const packages = [{ dir: "/x/node_modules/@img/sharp-linuxmusl-arm64", name: "@img/sharp-linuxmusl-arm64", version: "0.35.5", cpu: ["arm64"] }]
    expect(() => planReplacements(packages, {}, LINUX_ARM64, MUSL_X64)).toThrow(/No hay par linux-x64-musl para @img\/sharp-linuxmusl-arm64/)
    // Sin hash no se puede verificar el tarball: tampoco sirve.
    expect(() =>
      planReplacements(packages, { "node_modules/@img/sharp-linuxmusl-x64": { version: "0.35.5", os: ["linux"], cpu: ["x64"], libc: ["musl"] } }, LINUX_ARM64, MUSL_X64),
    ).toThrow(/No hay par linux-x64-musl/)
  })

  it("sin los libc del lockfile elige el par que dice musl en el nombre", () => {
    // El npm 10.9.2 del Mac borra los `"libc"` al instalar: sharp-linux-x64
    // (glibc) y sharp-linuxmusl-x64 quedaban como pares iguales y el deploy se cortaba.
    const packages = [{ dir: "/x/node_modules/@img/sharp-darwin-arm64", name: "@img/sharp-darwin-arm64", version: "0.35.5", os: ["darwin"], cpu: ["arm64"] }]
    const lock = {
      "node_modules/@img/sharp-linux-x64": { version: "0.35.5", integrity: "sha512-g", os: ["linux"], cpu: ["x64"] },
      "node_modules/@img/sharp-linuxmusl-x64": { version: "0.35.5", integrity: "sha512-m", os: ["linux"], cpu: ["x64"] },
    }
    expect(planReplacements(packages, lock, DARWIN_ARM64, MUSL_X64).map((step) => step.to)).toEqual(["@img/sharp-linuxmusl-x64"])
    // Si ninguno lo declara, sigue sin adivinar.
    const ambiguous = {
      "node_modules/@img/sharp-linux-x64": lock["node_modules/@img/sharp-linux-x64"],
      "node_modules/@img/sharp-x64": { version: "0.35.5", integrity: "sha512-o", os: ["linux"], cpu: ["x64"] },
    }
    expect(() => planReplacements(packages, ambiguous, DARWIN_ARM64, MUSL_X64)).toThrow(/hay 2/)
  })

  it("arma el plan del Mac con el package-lock.json real, traiga o no los libc", () => {
    const lock = JSON.parse(readFileSync(path.join(process.cwd(), "package-lock.json"), "utf8")).packages as Record<
      string,
      { version?: string; os?: string[]; cpu?: string[]; libc?: string[]; optional?: boolean }
    >
    const packages = Object.entries(lock)
      .filter(([key, entry]) => key.startsWith("node_modules/") && !key.slice(13).includes("/node_modules/") && (entry.os || entry.cpu))
      .map(([key, entry]) => ({ dir: `/x/${key}`, name: key.slice(13), version: entry.version, os: entry.os, cpu: entry.cpu ?? [], lockKey: key }))
      .filter((pkg) => fitsPlatform(pkg.name, pkg, DARWIN_ARM64))
    expect(packages.map((pkg) => pkg.name)).toContain("@img/sharp-darwin-arm64")
    const plan = planReplacements(packages, lock, DARWIN_ARM64, MUSL_X64)
    expect(plan.find((step) => step.from === "@img/sharp-darwin-arm64")?.to).toBe("@img/sharp-linuxmusl-x64")
  })

  it("lee la máquina de un ELF y separa los de otra arquitectura", () => {
    const root = sandbox()
    writeElf(path.join(root, "a/x64.node"), X64)
    writeElf(path.join(root, "a/b/arm.so.1"), ARM64)
    writeFileSync(path.join(root, "texto.js"), "module.exports = 1\n")
    writeFileSync(path.join(root, "corto"), "\x7fELF")

    expect(elfMachine(path.join(root, "a/x64.node"))).toBe(X64)
    expect(elfMachine(path.join(root, "a/b/arm.so.1"))).toBe(ARM64)
    expect(elfMachine(path.join(root, "texto.js"))).toBeNull()
    expect(elfMachine(path.join(root, "corto"))).toBeNull()
    expect(findForeignBinaries(root, "x64")).toEqual([path.join(root, "a/b/arm.so.1")])
    expect(findForeignBinaries(root, "arm64")).toEqual([path.join(root, "a/x64.node")])
  })

  it("marca los binarios de macOS que se colaron en el árbol", () => {
    const root = sandbox()
    mkdirSync(path.join(root, "m"), { recursive: true })
    writeFileSync(path.join(root, "m/sharp.node"), Buffer.from("cffaedfe0c000001", "hex"))
    writeFileSync(path.join(root, "m/libvips.dylib"), Buffer.from("cafebabe00000002", "hex"))
    // La misma firma universal abre los .class de Java: fuera de .node/.dylib no cuenta.
    writeFileSync(path.join(root, "m/Clase.class"), Buffer.from("cafebabe00000034", "hex"))
    writeElf(path.join(root, "m/ok.node"), X64)

    expect(isMachO(path.join(root, "m/sharp.node"))).toBe(true)
    expect(isMachO(path.join(root, "m/Clase.class"))).toBe(false)
    expect(findForeignBinaries(root, "x64").sort()).toEqual([path.join(root, "m/libvips.dylib"), path.join(root, "m/sharp.node")])
  })

  describe("de punta a punta (misma arquitectura: sólo revisa)", () => {
    const hostTarget = process.arch === "arm64" ? "arm64" : "amd64"
    const hostMachine = process.arch === "arm64" ? ARM64 : X64
    const otherMachine = process.arch === "arm64" ? X64 : ARM64

    function run(root: string, targetArch = hostTarget) {
      return spawnSync(process.execPath, [script, "--root", root, "--target-arch", targetArch], {
        encoding: "utf8",
        cwd: process.cwd(),
      })
    }

    it("pasa con binarios de la arquitectura de destino", () => {
      const root = sandbox()
      writeElf(path.join(root, "node_modules/@img/sharp-x/lib/sharp.node"), hostMachine)
      const result = run(root)
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain("0 paquete(s) reemplazado(s); ningún binario de otra arquitectura")
    })

    it("falla y nombra el archivo si queda un binario de otra arquitectura", () => {
      const root = sandbox()
      writeElf(path.join(root, "node_modules/@napi-rs/canvas/skia.node"), otherMachine)
      const result = run(root)
      expect(result.status).toBe(1)
      expect(result.stderr).toContain("node_modules/@napi-rs/canvas/skia.node")
    })

    it("rechaza una arquitectura de destino desconocida", () => {
      const result = run(sandbox(), "riscv64")
      expect(result.status).toBe(1)
      expect(result.stderr).toContain("--target-arch no soportada: riscv64")
    })
  })
})
