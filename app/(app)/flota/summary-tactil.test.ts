/**
 * Guarda de regresión — blanco táctil de los desplegables `<summary>`.
 *
 * La auditoría UI/UX 2026-12-03 (UIUX-65) midió cabezales de «Avanzado»,
 * «Ver más» o «Detalle técnico» de 16–19 px de alto en el teléfono: el pulgar
 * los falla. Mientras no exista un primitivo `Disclosure` en `components/ui/`,
 * cada `<summary>` de estas rutas declara su propio `min-h`.
 */
import { describe, it, expect } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const SCANNED_ROOTS = ["app/(app)/flota", "app/(app)/ti", "app/(app)/facturacion", "components/fleet"]

function scannedFiles(): string[] {
  return SCANNED_ROOTS.flatMap((root) =>
    readdirSync(path.join(ROOT, root), { recursive: true, encoding: "utf8" })
      .map((entry) => `${root}/${entry.split(path.sep).join("/")}`)
      .filter((rel) => rel.endsWith(".tsx") && !rel.endsWith(".test.tsx")),
  ).sort()
}

const files = scannedFiles()
const resumenes = files.flatMap((rel) =>
  readFileSync(path.join(ROOT, rel), "utf8")
    .split("\n")
    .map((line, index) => ({ rel, line, lineNumber: index + 1 }))
    .filter((entry) => entry.line.includes("<summary")),
)

describe("desplegables `<summary>` — blanco táctil", () => {
  it("encuentra los desplegables que hay que vigilar (el barrido no quedó vacío)", () => {
    expect(resumenes.length).toBeGreaterThanOrEqual(9)
  })

  it.each(resumenes)("$rel:$lineNumber declara alto táctil", ({ rel, line, lineNumber }) => {
    expect(line, `${rel}:${lineNumber} es un <summary> sin min-h-11 en el teléfono`).toMatch(/min-h-11|h-11/)
  })
})
