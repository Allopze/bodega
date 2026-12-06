/**
 * UIUX-41 · el opt-in `warehouse:export` no se esquiva por la puerta genérica.
 *
 * Los exports de bodega (`bodega_valorizacion`, `bodega_rotacion`) son el
 * inventario valorizado: cantidad × precio de cada faena. `/api/bodega/**` ya
 * exigía `warehouse:view_stock` **y** `warehouse:export`; esta ruta los ofrecía
 * con UNO de los dos, así que revocar el opt-in de exportación no impedía
 * descargarlos desde Reportes.
 *
 * El test lee la tabla de permisos de la ruta y exige que los dos tipos de
 * bodega estén en la lista de «todos los permisos» y pidan ambos.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const SOURCE = readFileSync(path.join(process.cwd(), "app/api/reportes/export/route.ts"), "utf8")

function permissionsFor(tipo: string): string[] {
  const match = new RegExp(`^\\s*${tipo}:\\s*\\[([^\\]]+)\\]`, "m").exec(SOURCE)
  if (!match) throw new Error(`Tipo ${tipo} no declarado en TYPE_PERMISSIONS`)
  return [...match[1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!)
}

function requiresAll(tipo: string): boolean {
  const block = /const TYPE_REQUIRES_ALL_PERMISSIONS = new Set\(\[([\s\S]*?)\]\)/.exec(SOURCE)
  if (!block) throw new Error("TYPE_REQUIRES_ALL_PERMISSIONS no encontrado")
  return new RegExp(`"${tipo}"`).test(block[1]!)
}

describe("export de reportes · permisos de bodega (UIUX-41)", () => {
  it.each(["bodega_valorizacion", "bodega_rotacion"])("%s exige ver stock Y exportar", (tipo) => {
    expect(permissionsFor(tipo).sort()).toEqual(["warehouse:export", "warehouse:view_stock"])
    expect(requiresAll(tipo)).toBe(true)
  })

  it("los tipos de bodega ya no se conforman con reports:view", () => {
    for (const tipo of ["bodega_valorizacion", "bodega_rotacion"]) {
      expect(permissionsFor(tipo)).not.toContain("reports:view")
    }
  })

  it("la cartera de cobranza sigue exigiendo todos sus permisos", () => {
    expect(requiresAll("facturacion_cobranza")).toBe(true)
  })
})
