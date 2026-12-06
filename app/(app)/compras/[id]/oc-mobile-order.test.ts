/**
 * Guarda de regresión — UIUX-76.
 *
 * En la ficha de OC el rail derecho (`aside`) reúne el estado, «Registrar
 * llegada a oficina», «Adjuntar factura» y las acciones. La rejilla se colapsa
 * a una columna por debajo de `lg`, así que sin orden explícito el rail caía
 * después de las pestañas: varias pantallas de desplazamiento para llegar a la
 * única acción esperada. La corrección es de orden visual, sin duplicar el
 * bloque: el `aside` declara `order-1` en móvil y el cuerpo `order-2`, ambos
 * devueltos a su lugar desde `lg`.
 */
import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

const SOURCE = readFileSync(path.join(process.cwd(), "app/(app)/compras/[id]/page.tsx"), "utf8")

function classOf(tag: "aside" | "div"): string {
  const match = tag === "aside"
    ? SOURCE.match(/<aside className="([^"]+)"/)
    : SOURCE.match(/<div className="(order-2[^"]*)"/)
  expect(match, `no se encontró el contenedor <${tag}> esperado`).not.toBeNull()
  return match![1]!
}

describe("ficha de OC — orden en móvil", () => {
  it("el rail de estado y próximo paso va antes que las pestañas en una columna", () => {
    expect(classOf("aside")).toMatch(/\border-1\b/)
    expect(classOf("aside")).toMatch(/lg:order-2\b/)
    expect(classOf("div")).toMatch(/\border-2\b/)
    expect(classOf("div")).toMatch(/lg:order-1\b/)
  })

  it("el rail conserva el anclaje de escritorio", () => {
    expect(classOf("aside")).toMatch(/lg:sticky\b/)
  })
})
