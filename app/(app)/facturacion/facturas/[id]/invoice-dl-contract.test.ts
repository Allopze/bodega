/**
 * Guarda de regresión — `dlitem` de axe en la ficha de factura.
 *
 * La auditoría UI/UX 2026-12-03 (UIUX-178) encontró 8 nodos `dlitem` (axe
 * serious): los `<Amount>` devuelven `<div><dt/><dd/></div>` y el bloque de
 * montos los agrupaba en un `<div>`, no en un `<dl>`. Sin la lista de
 * definiciones el lector de pantalla no asocia cada etiqueta con su monto.
 */
import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"

const SOURCE = readFileSync(path.join(process.cwd(), "app/(app)/facturacion/facturas/[id]/page.tsx"), "utf8")

/** Bloques `<dl>…</dl>` del archivo; la ficha no anida listas de definiciones. */
const DL_BLOCKS = /<dl[^>]*>[\s\S]*?<\/dl>/g

describe("ficha de factura — listas de definiciones", () => {
  it("todos los bloques de montos viven dentro de un <dl>", () => {
    const total = (SOURCE.match(/<Amount\b/g) ?? []).length
    expect(total).toBeGreaterThanOrEqual(3)

    const dentro = (SOURCE.match(DL_BLOCKS) ?? []).reduce(
      (acc, block) => acc + (block.match(/<Amount\b/g) ?? []).length,
      0,
    )
    expect(dentro).toBe(total)
  })
})
