/**
 * Anti-regression guard for the build-breaking bug where a `"use client"`
 * component imported a value from a server-only barrel
 * (`@/lib/services/prevention-documents-library`) that transitively pulled
 * in `@/db` (postgres) and Node built-ins into the browser bundle.
 *
 * Statically scans every `"use client"` file under app/ and components/ for
 * value imports (not `import type`) of known server-only modules.
 */

import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const root = process.cwd()
const SCAN_DIRS = ["app", "components"]

// Modules that are safe to import as types, but must never be imported as
// values from client code because they carry Node/DB side effects.
const BANNED_SPECIFIERS = [
  "@/db",
  "@/lib/services/prevention-documents-library",
  "@/lib/services/sst",
  "@/lib/services/trazabilidad-consolidated",
  // El servicio de métricas importa `@/db`; los helpers puros del alcance del
  // dashboard viven en `operational-period-bounds` para que los Client
  // Components no arrastren el driver de PostgreSQL.
  "@/lib/services/operational-period-metrics",
  // Este módulo además genera códigos con `node:crypto`; la regla pura vive en
  // `lib/worker-positions/capability-code`.
  "@/lib/services/worker-positions/normalization",
  // El instalador de plantillas del PDTP arrastra `@/db` y `node:crypto`. Su
  // parte pura —el catálogo de instrumentos y el detector de cableado— vive en
  // `@/lib/prevention/inspection-wiring`, que es la que el catálogo de
  // inspecciones importa.
  "@/lib/services/pdtp-adapters/inspection-templates-2026",
  // La hoja de metadatos de las exportaciones lee los nombres de faena con
  // `@/db`. Por eso `lib/combustibles/xlsx-utils`, que también usa el cliente,
  // ya no la reexporta.
  "@/lib/reports/export-metadata",
  "@/lib/reports/export",
]

function findSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return findSourceFiles(full)
    if (!/\.(ts|tsx)$/.test(entry.name)) return []
    if (/\.test\.(ts|tsx)$/.test(entry.name)) return []
    return [full]
  })
}

function isClientFile(content: string): boolean {
  const firstStatement = content
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith("//"))
  return firstStatement === '"use client"' || firstStatement === "'use client'"
}

// Matches `import ... from "specifier"`, capturing whether the whole
// statement is a type-only import (`import type { X } from "..."`).
const IMPORT_RE = /^import\s+(type\s+)?[\s\S]*?\sfrom\s+["']([^"']+)["']/gm

function valueImportSpecifiers(content: string): string[] {
  return Array.from(content.matchAll(IMPORT_RE))
    .filter((match) => !match[1])
    .map((match) => match[2]!)
}

// Lo mismo, contando también lo que se reexporta y sin los que traen sólo tipos (`import { type X }`).
const LINK_RE = /^(?:import|export)\s+(type\s+)?((?:[^;"']*?\sfrom\s+)?)["']([^"']+)["']/gm

function linkedSpecifiers(content: string): string[] {
  return Array.from(content.matchAll(LINK_RE))
    .filter((match) => !match[1] && !/^\{(?:\s*type\s[^,}]+,?)+\s*\}\s*from\s+$/.test(match[2]!))
    .map((match) => match[3]!)
}

/** Archivo del repositorio al que apunta un import. Nulo si es un paquete. */
function resolveImport(from: string, specifier: string): string | null {
  if (!/^(@\/|\.)/.test(specifier)) return null
  const base = specifier.startsWith("@/") ? path.join(root, specifier.slice(2)) : path.resolve(path.dirname(from), specifier)
  return ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((end) => base + end).find((file) => fs.statSync(file, { throwIfNoEntry: false })?.isFile()) ?? null
}

/** Por dónde llega un archivo de cliente a un paquete. Se detiene en las acciones: el navegador recibe sólo su referencia. */
function chainTo(entry: string, pkg: string): string | null {
  const queue = [[entry]]
  const seen = new Set(queue[0])
  for (const trail of queue) {
    const content = fs.readFileSync(trail.at(-1)!, "utf-8")
    if (/^\s*["']use server["']/.test(content)) continue
    for (const specifier of linkedSpecifiers(content)) {
      if (specifier === pkg || specifier.startsWith(`${pkg}/`)) return [...trail.map((file) => path.relative(root, file)), pkg].join(" → ")
      const file = resolveImport(trail.at(-1)!, specifier)
      if (file && !seen.has(file)) { seen.add(file); queue.push([...trail, file]) }
    }
  }
  return null
}

describe("client/server import boundary", () => {
  // Se abre con el teléfono y mala señal: zod son 31 KB comprimidos en cada pantalla que lo toca. Sus reglas van sin él
  // (`lib/hr/absence-rules.ts`, `lib/validation/{civil-date,reason-rules}.ts`) y el servidor vuelve a validar.
  it("las pantallas del teléfono de cada trabajador no descargan zod", () => {
    const files = findSourceFiles(path.join(root, "app/(trabajador)"))
    const linked = files.flatMap((file) => linkedSpecifiers(fs.readFileSync(file, "utf-8")).map((specifier) => resolveImport(file, specifier)))
    const client = [...new Set([...files, ...linked])].filter((file) => file !== null && /\.tsx?$/.test(file) && isClientFile(fs.readFileSync(file, "utf-8")))
    expect(client.length).toBeGreaterThan(10)
    expect(client.map((file) => chainTo(file!, "zod")).filter(Boolean)).toEqual([])
  })


  it('no "use client" file imports a server-only module (@/db, node:*, or a mixed server barrel) as a value', () => {
    const violations: string[] = []

    for (const scanDir of SCAN_DIRS) {
      const dir = path.join(root, scanDir)
      if (!fs.existsSync(dir)) continue

      for (const file of findSourceFiles(dir)) {
        const content = fs.readFileSync(file, "utf-8")
        if (!isClientFile(content)) continue

        for (const specifier of valueImportSpecifiers(content)) {
          const banned = BANNED_SPECIFIERS.includes(specifier) || specifier.startsWith("node:")
          if (banned) violations.push(`${path.relative(root, file)} imports "${specifier}"`)
        }
      }
    }

    expect(violations).toEqual([])
  })
})
