import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  counterpartName,
  elfMachine,
  findForeignElf,
  findPlatformPackages,
  planReplacements,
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

describe("retarget-native-modules", () => {
  it("nombra el par de otra arquitectura sólo en el segmento de CPU", () => {
    expect(counterpartName("@img/sharp-linuxmusl-arm64", "arm64", "x64")).toBe("@img/sharp-linuxmusl-x64")
    expect(counterpartName("@img/sharp-libvips-linuxmusl-arm64", "arm64", "x64")).toBe("@img/sharp-libvips-linuxmusl-x64")
    expect(counterpartName("@napi-rs/canvas-linux-arm64-musl", "arm64", "x64")).toBe("@napi-rs/canvas-linux-x64-musl")
    expect(counterpartName("@napi-rs/canvas-linux-x64-gnu", "x64", "arm64")).toBe("@napi-rs/canvas-linux-arm64-gnu")
    expect(counterpartName("@esbuild/linux-arm64", "arm64", "x64")).toBe("@esbuild/linux-x64")
    expect(counterpartName("@img/sharp-wasm32", "arm64", "x64")).toBeNull()
    expect(counterpartName("notarm64thing", "arm64", "x64")).toBeNull()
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
      "node_modules/@img/sharp-linuxmusl-x64": { version: "0.35.5", integrity: "sha512-sharp" },
      "node_modules/@napi-rs/canvas-linux-x64-musl": { version: "1.0.3", integrity: "sha512-canvas" },
    }

    expect(planReplacements(packages, lock, "arm64", "x64")).toEqual([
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
    // Misma arquitectura: nada que cambiar.
    expect(planReplacements(packages, lock, "x64", "x64")).toEqual([])
  })

  it("falla si el lockfile no trae el par, en vez de dejar un binario que no corre", () => {
    const packages = [{ dir: "/x/node_modules/@img/sharp-linuxmusl-arm64", name: "@img/sharp-linuxmusl-arm64", version: "0.35.5", cpu: ["arm64"] }]
    expect(() => planReplacements(packages, {}, "arm64", "x64")).toThrow(/No hay par x64 para @img\/sharp-linuxmusl-arm64/)
    expect(() =>
      planReplacements(packages, { "node_modules/@img/sharp-linuxmusl-x64": { version: "0.35.5" } }, "arm64", "x64"),
    ).toThrow(/No hay par x64/)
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
    expect(findForeignElf(root, "x64")).toEqual([path.join(root, "a/b/arm.so.1")])
    expect(findForeignElf(root, "arm64")).toEqual([path.join(root, "a/x64.node")])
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
