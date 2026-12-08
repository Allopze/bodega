/**
 * Guarda de regresión — UIUX-76 y el orden del DOM (revisión 2026-12-08).
 *
 * En la ficha de OC el rail derecho (`aside`) reúne el estado, «Registrar
 * llegada a oficina», «Adjuntar factura» y las acciones. La rejilla se colapsa
 * a una columna por debajo de `lg`, así que el rail tiene que ir antes que las
 * pestañas: si no, varias pantallas de desplazamiento para llegar a la única
 * acción esperada.
 *
 * La primera corrección lo hizo con `order-1`/`order-2`: se veía bien, pero la
 * lectura y el Tab seguían el DOM (pestañas primero) y el foco saltaba hacia
 * arriba. Ahora el rail va primero en el DOM y desde `lg` cada bloque se coloca
 * en su columna (`col-start`), sin reordenar.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const SOURCE = readFileSync(path.join(process.cwd(), "app/(app)/compras/[id]/page.tsx"), "utf8")

const ASIDE = SOURCE.match(/<aside className="([^"]+)"/)
const BODY = SOURCE.match(/<div className="(min-w-0 lg:col-start-1[^"]*)"/)

describe("ficha de OC — orden en móvil", () => {
  it("el rail de estado y próximo paso va antes que las pestañas, también en el DOM", () => {
    expect(ASIDE, "no se encontró el <aside> del rail").not.toBeNull()
    expect(BODY, "no se encontró el cuerpo con las pestañas").not.toBeNull()
    expect(ASIDE!.index!).toBeLessThan(BODY!.index!)
    expect(SOURCE.indexOf("<OcDetailTabs")).toBeGreaterThan(ASIDE!.index!)
  })

  it("sin reordenar con `order-*`: lo que se ve es lo que se lee", () => {
    expect(ASIDE![1]).not.toMatch(/\border-/)
    expect(BODY![1]).not.toMatch(/\border-/)
  })

  it("desde `lg` el rail vuelve a la columna derecha y conserva su anclaje", () => {
    expect(ASIDE![1]).toMatch(/\blg:col-start-2\b/)
    expect(ASIDE![1]).toMatch(/\blg:row-start-1\b/)
    expect(ASIDE![1]).toMatch(/\blg:sticky\b/)
    expect(BODY![1]).toMatch(/\blg:col-start-1\b/)
    expect(BODY![1]).toMatch(/\blg:row-start-1\b/)
  })
})
