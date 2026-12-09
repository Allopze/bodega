import { readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

/**
 * Guardián de referencias normativas obsoletas en texto que ve la persona
 * usuaria (auditoría de Prevención 2026-12-09: INC-08, PER-06, GOB-08, CTL-12,
 * CTL-13). Regla 6 de la skill /prevencion:
 * - DS 40/1969 y DS 54/1969 están derogados desde el 01-02-2025 (art. segundo
 *   del DS 44): se cita el DS 44 con su artículo.
 * - «ODI» / «Obligación de Informar» es hoy la información de los riesgos
 *   laborales del art. 15 del DS 44.
 * - El DS 47/2016 lo reemplazó el DS 2/2024; la Res. Ex. 149/2020 del ISP, la
 *   Res. Ex. E668/2025.
 *
 * Se ignoran comentarios (pueden explicar la derogación), tests, migraciones ya
 * aplicadas e identificadores en minúscula como el id JSON `odi` del RE-20, que
 * no se renombran porque viven en datos guardados. «DS 40/2022» es otro decreto
 * (del MTT, modifica el DS 298) y está permitido.
 */
const ROOT = path.resolve(__dirname, "../..")
const SCANNED_DIRS = ["app", "components", "lib", "scripts"]
const SKIPPED = /(__tests__|\.test\.|\.spec\.|node_modules|\/db\/migrations\/)/

const BANNED: Array<{ name: string; pattern: RegExp }> = [
  { name: "DS 40/1969", pattern: /\bD\.?\s?S\.?\s?(?:N[°º]\s?)?40\b(?!\s?\/\s?2022|\s+de\s+2022)/ },
  { name: "DS 54/1969", pattern: /\bD\.?\s?S\.?\s?(?:N[°º]\s?)?54\b/ },
  { name: "ODI", pattern: /\bODI\b/ },
  { name: "Obligación de Informar", pattern: /[Oo]bligaci[oó]n de [Ii]nformar/ },
  { name: "DS 47/2016", pattern: /\bD\.?\s?S\.?\s?(?:N[°º]\s?)?47\s?\/\s?2016/ },
  { name: "Res. Ex. 149/2020 ISP", pattern: /\b149\s?\/\s?2020\b/ },
]

function listSourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry)
    if (SKIPPED.test(full)) continue
    const stats = statSync(full)
    if (stats.isDirectory()) out.push(...listSourceFiles(full))
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full)
  }
  return out
}

/** Quita comentarios de bloque y de línea completa, conservando los saltos de línea. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/^\s*\/\/.*$/gm, "")
}

describe("referencias normativas obsoletas", () => {
  it("no aparecen en texto visible de la app", () => {
    const hits: string[] = []
    for (const dir of SCANNED_DIRS) {
      for (const file of listSourceFiles(path.join(ROOT, dir))) {
        const lines = stripComments(readFileSync(file, "utf8")).split("\n")
        lines.forEach((line, index) => {
          for (const banned of BANNED) {
            if (banned.pattern.test(line)) {
              hits.push(`${path.relative(ROOT, file)}:${index + 1} · ${banned.name} · ${line.trim().slice(0, 120)}`)
            }
          }
        })
      }
    }
    expect(hits, `Reemplazar por la referencia vigente (DS 44 con su artículo):\n${hits.join("\n")}`).toEqual([])
  })
})
