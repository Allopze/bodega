// @vitest-environment jsdom
/**
 * UIUX-246: la descripción de página viaja al TopBar y se corta con «…» a
 * ~100 caracteres. Se fija el contrato que ya declara DESIGN.md (≤ ~90) para
 * las pantallas de Prevención que lo incumplían, leyendo la constante del
 * propio archivo: si alguien la vuelve a estirar, falla acá y no en una captura.
 */
import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const ROOT = process.cwd()

/** Longitud visible de la cadena: el texto se escribe de una línea en el JSX. */
function descriptionsIn(file: string): string[] {
  const source = readFileSync(join(ROOT, file), "utf8")
  return [...source.matchAll(/^ {8}description="([^"]+)"/gm)].map((match) => match[1]!)
}

const FILES = [
  "app/(app)/prevencion/pdtp/[programId]/cierres/page.tsx",
  "app/(app)/prevencion/epp-preventivo/page.tsx",
  "app/(app)/prevencion/permisos/page.tsx",
  "app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx",
]

describe("descripciones de página que se truncan en el TopBar (UIUX-246)", () => {
  it.each(FILES)("%s no pasa de 90 caracteres", (file) => {
    const descriptions = descriptionsIn(file)
    expect(descriptions.length).toBeGreaterThan(0)
    for (const description of descriptions) expect(description.length).toBeLessThanOrEqual(90)
  })
})
