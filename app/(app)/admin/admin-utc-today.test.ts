/**
 * Guarda de UIUX-30 en Administración: «hoy» no se pregunta a UTC.
 *
 * La regla `no-restricted-syntax` de eslint.config.mjs sólo calza el patrón
 * encadenado (`new Date().toISOString().slice(0,10)`), así que el equivalente
 * sobre una variable (`const d = new Date(); d.setUTCDate(...)`) se le escapa.
 * Entre las 20:00 y la medianoche chilenas UTC ya está en el día siguiente: una
 * ventana o una fecha por defecto calculada así arranca un día corrida.
 *
 * En `/admin` no hay casos vivos al 2026-12-05 (los tres citados por el
 * hallazgo están en Bodega, Reportes y Prevención). Esta prueba evita que
 * entren cuando se toque un listado con fechas.
 */
import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const ADMIN_ROOT = "app/(app)/admin"

const FILES = readdirSync(path.join(ROOT, ADMIN_ROOT), { recursive: true, encoding: "utf8" })
  .map((entry) => `${ADMIN_ROOT}/${entry.split(path.sep).join("/")}`)
  .filter((rel) => /\.(ts|tsx)$/.test(rel) && !/\.test\.[jt]sx?$/.test(rel))
  .sort()

/**
 * Lo que se marca es la fecha civil deducida de UTC sin normalizar antes:
 * `toISOString().slice(0,10)` o `split("T")[0]`, más `getUTC*`/`setUTC*` cuando
 * el archivo no parte de un `Date.UTC(...)`.
 */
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

describe("«hoy» sale de todayInChile() en Administración (UIUX-30)", () => {
  it("encuentra archivos que escanear (el glob no quedó vacío)", () => {
    expect(FILES.length).toBeGreaterThan(50)
  })

  it("ningún archivo de /admin deduce el día civil de UTC", () => {
    expect(HITS).toEqual([])
  })
})
