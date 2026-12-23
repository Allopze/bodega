import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  ancestorLockfiles,
  contextFiles,
  dockerignoreMatcher,
  mapContainerPaths,
  rewriteBuildRoot,
  stageInstructions,
} from "./build-image-artifacts.mjs"

const repoRoot = process.cwd()
const dockerfile = readFileSync(path.join(repoRoot, "Dockerfile"), "utf8")
const sandboxes: string[] = []

function sandbox() {
  const dir = mkdtempSync(path.join(tmpdir(), "build-artifacts-test-"))
  sandboxes.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of sandboxes.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("build-image-artifacts", () => {
  describe(".dockerignore con la semántica de Docker", () => {
    const { excluded } = dockerignoreMatcher(
      ["# comentario", "node_modules", "*.md", "!db/seed/keep.md", "**/.DS_Store", "docs/", "/tools", "db/migrations/meta/*_snapshot.json", ".env*"].join("\n"),
    )

    it("ancla los patrones a la raíz del contexto, no a cualquier nivel", () => {
      expect(excluded("node_modules")).toBe(true)
      expect(excluded("node_modules/next/package.json")).toBe(true)
      // A diferencia de .gitignore, `node_modules` y `*.md` no alcanzan subcarpetas.
      expect(excluded("tools/typescript-native/node_modules/x.js")).toBe(true) // por /tools
      expect(excluded("lib/node_modules/x.js")).toBe(false)
      expect(excluded("README.md")).toBe(true)
      expect(excluded("lib/README.md")).toBe(false)
    })

    it("respeta **, carpetas, comodines y el ! que vuelve a incluir", () => {
      expect(excluded("a/b/.DS_Store")).toBe(true)
      expect(excluded("docs/deploy/guia.md")).toBe(true)
      expect(excluded("db/migrations/meta/0400_snapshot.json")).toBe(true)
      expect(excluded("db/migrations/meta/_journal.json")).toBe(false)
      expect(excluded("db/migrations/0400_x.sql")).toBe(false)
      expect(excluded(".env.local")).toBe(true)
      expect(excluded("db/seed/keep.md")).toBe(false)
    })
  })

  it("arma con el repo real el mismo contexto que recibiría Docker", () => {
    const files = new Set(contextFiles(repoRoot))

    for (const kept of ["Dockerfile", "package.json", "package-lock.json", "next.config.ts", "scripts/migrate.mjs", "db/migrations/meta/_journal.json"]) {
      expect(files.has(kept), kept).toBe(true)
    }
    for (const file of files) {
      expect(file, file).not.toMatch(/^(node_modules|\.next|\.git|docs|\.claude|tools)\//)
      expect(file, file).not.toMatch(/^\.env/)
      expect(file, file).not.toMatch(/^db\/migrations\/meta\/.*_snapshot\.json$/)
    }
  })

  it("la imagen, .nvmrc, engines y el CI usan la misma versión de Node", () => {
    const read = (file: string) => readFileSync(path.join(repoRoot, file), "utf8")
    const version = read(".nvmrc").trim()

    expect(version).toMatch(/^\d+\.\d+$/)
    // El servicio de Peajes usa Debian (Chrome no corre en Alpine), con el mismo Node.
    const images = new Set([...dockerfile.matchAll(/^FROM .*node:(\S+)/gm)].map((match) => match[1]))
    expect([...images].sort()).toEqual([`${version}-alpine`, `${version}-trixie-slim`])
    expect(JSON.parse(read("package.json")).engines.node).toMatch(new RegExp(`^>=${version.replace(".", "\\.")}\\.0 `))
    expect(/^ {2}NODE_VERSION: "(.+)"$/m.exec(read(".github/workflows/ci.yml"))?.[1]).toBe(version)
  })

  describe("RUN de las etapas del Dockerfile real", () => {
    it("bundles: los esbuild y el armado de /out, sin los RUN de build-base", () => {
      const { runs } = stageInstructions(dockerfile, "bundles")
      expect(runs.filter((run: string) => run.startsWith("./node_modules/.bin/esbuild ")).length).toBeGreaterThan(10)
      expect(runs.some((run: string) => run.startsWith("mkdir -p /out/tessdata"))).toBe(true)
      expect(runs.some((run: string) => /\bnpm ci\b|apk add/.test(run))).toBe(false)
    })

    it("bundles: todo esbuild ESM lleva el banner createRequire", () => {
      // Sin él, cualquier dependencia CJS que pida un builtin (web-push ->
      // https-proxy-agent -> debug -> require("tty")) revienta al cargar. El
      // 2026-12-15 tumbó el servicio migrate de prod justo después de migrar.
      const { runs } = stageInstructions(dockerfile, "bundles")
      const esm = runs.filter((run: string) => run.startsWith("./node_modules/.bin/esbuild ") && run.includes("--format=esm"))
      expect(esm.length).toBeGreaterThan(10)
      for (const run of esm) {
        expect(run, run.slice(0, 120)).toContain("const require=__cr(import.meta.url)")
      }
    })

    it("build: next build y el cambio de binarios nativos, sin --mount y con sus ARG", () => {
      const { runs, args } = stageInstructions(dockerfile, "build")
      expect(runs).toHaveLength(2)
      expect(runs[0]).toMatch(/^BODEGA_RESOURCE_GUARD=0 /)
      expect(runs[0]).toMatch(/ npm run build$/)
      expect(runs[1]).toBe('node scripts/retarget-native-modules.mjs --root .next/standalone --target-arch "$TARGETARCH"')
      for (const name of ["BODEGA_BUILD_SKIP_TYPECHECK", "NEXT_PUBLIC_MAP_STYLE_URL", "BODEGA_BUILD_SHA", "TARGETARCH"]) {
        expect(args, name).toHaveProperty(name)
      }
    })

    it("deps-target: npm ci para linux musl de la arquitectura pedida", () => {
      const { runs } = stageInstructions(dockerfile, "deps-target")
      expect(runs).toHaveLength(1)
      expect(runs[0]).toContain("npm ci --include=dev --ignore-scripts --os=linux --libc=musl")
    })

    it("falla si la etapa no existe", () => {
      expect(() => stageInstructions(dockerfile, "no-existe")).toThrow(/no-existe/)
    })
  })

  it("lleva /tmp/ y /out/ a la carpeta de trabajo sólo donde empiezan una ruta", () => {
    const mapping = { tmp: "/w/tmp", out: "/w/out" }
    expect(mapContainerPaths("esbuild x.ts --outfile=/tmp/a.mjs", mapping)).toBe("esbuild x.ts --outfile=/w/tmp/a.mjs")
    expect(mapContainerPaths("mkdir -p /out/db && cp -a /tmp/a.mjs /out/scripts/", mapping)).toBe(
      "mkdir -p /w/out/db && cp -a /w/tmp/a.mjs /w/out/scripts/",
    )
    expect(mapContainerPaths("cp node_modules/x/tmp/y /var/tmp/z", mapping)).toBe("cp node_modules/x/tmp/y /var/tmp/z")
  })

  it("cambia la raíz de esta máquina por /app en JS/JSON y devuelve las demás apariciones", () => {
    const root = sandbox()
    const buildRoot = "/Users/alguien/.cache/bodega-deploy/prod/context"
    writeFileSync(path.join(root, "server.js"), `const nextConfig = {"outputFileTracingRoot":"${buildRoot}","turbopack":{"root":"${buildRoot}"}}`)
    mkdirSync(path.join(root, ".next"))
    writeFileSync(path.join(root, ".next/required-server-files.json"), JSON.stringify({ config: { outputFileTracingRoot: buildRoot } }))
    writeFileSync(path.join(root, "limpio.js"), "module.exports = 1")
    writeFileSync(path.join(root, "binario.node"), Buffer.concat([Buffer.from([0x7f, 0x45]), Buffer.from(buildRoot)]))

    const { rewritten, leftover } = rewriteBuildRoot(root, buildRoot, "/app")

    expect(rewritten.map((file: string) => path.relative(root, file)).sort()).toEqual([".next/required-server-files.json", "server.js"])
    expect(readFileSync(path.join(root, "server.js"), "utf8")).toBe('const nextConfig = {"outputFileTracingRoot":"/app","turbopack":{"root":"/app"}}')
    expect(leftover).toEqual([path.join(root, "binario.node")])
  })

  it("encuentra lockfiles sobre la carpeta de trabajo (Next tomaría otra raíz)", () => {
    const root = sandbox()
    mkdirSync(path.join(root, "a/b/context"), { recursive: true })
    expect(ancestorLockfiles(path.join(root, "a/b/context"))).toEqual([])
    writeFileSync(path.join(root, "a/package-lock.json"), "{}")
    expect(ancestorLockfiles(path.join(root, "a/b/context"))).toEqual([path.join(root, "a/package-lock.json")])
  })
})
