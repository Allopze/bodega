/**
 * Guarda de UIUX-30 en Bodega y en la exportación de rotación: «hoy» no se
 * pregunta a UTC.
 *
 * La regla `no-restricted-syntax` de eslint.config.mjs sólo calza el patrón
 * encadenado (`new Date().toISOString().slice(0,10)`), así que el equivalente
 * sobre una variable (`const d = new Date(); d.setUTCDate(...)`) se le escapa.
 * Entre las 20:00 y la medianoche chilenas UTC ya está en el día siguiente: la
 * ventana de movimientos arrancaba un día corrida y el corte de stock muerto
 * quedaba desplazado.
 */
import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"

const ROOT = process.cwd()

const FILES = [
  "app/(app)/bodega/page.tsx",
  "lib/reports/export-module/bodega-rotacion.ts",
]

const UTC_DAY = [
  /\.toISOString\(\)\.slice\(0,\s*10\)/,
  /\.toISOString\(\)\.split\("T"\)\[0\]/,
  /\.getUTCFullYear\(\)/,
  /\.getUTCMonth\(\)/,
  /\.setUTCDate\(/,
]

function utcDayLines(relPath: string): string[] {
  return readFileSync(path.join(ROOT, relPath), "utf8")
    .split("\n")
    .map((line, index) => ({ line, index: index + 1 }))
    .filter(({ line }) => UTC_DAY.some((pattern) => pattern.test(line)))
    .map(({ line, index }) => `${relPath}:${index}: ${line.trim()}`)
}

const HITS = FILES.flatMap(utcDayLines)

describe("«hoy» sale de todayInChile() en Bodega y rotación (UIUX-30)", () => {
  it("encuentra los archivos que escanea (las rutas no quedaron vacías)", () => {
    for (const rel of FILES) expect(() => readFileSync(path.join(ROOT, rel), "utf8")).not.toThrow()
  })

  it("ninguno de los dos deduce el día civil de UTC", () => {
    expect(HITS).toEqual([])
  })

  it("la ventana se calcula desde el día civil chileno, no desde el UTC", () => {
    // 02:00 UTC del 4 de diciembre = 23:00 del 3 de diciembre en Chile.
    const utcLate = new Date("2026-12-04T02:00:00Z")
    expect(todayInChile(utcLate)).toBe("2026-12-03")
    expect(addDaysToPlainDate(todayInChile(utcLate), -30)).toBe("2026-11-03")
  })
})
