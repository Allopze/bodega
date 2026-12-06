import { describe, expect, it } from "vitest"
import { getFileIcon } from "../file-icon"

/**
 * UIUX-142: el ícono de archivo devolvía `color` en `oklch()` literal, un color
 * distinto por extensión, fuera de la paleta. Ahora tiene que devolver un token
 * del tema.
 */
describe("getFileIcon", () => {
  const cases = [
    { mimeType: "application/pdf", fileName: "acta.pdf" },
    { mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", fileName: "informe.docx" },
    { mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fileName: "matriz.xlsx" },
    { mimeType: "image/png", fileName: "foto.png" },
    { mimeType: "text/css", fileName: "estilo.css" },
    { mimeType: "application/typescript", fileName: "tipo.ts" },
    { mimeType: null, fileName: "respaldo.zip" },
    { mimeType: null, fileName: null },
  ]

  it("devuelve siempre un token del tema, nunca un color literal", () => {
    for (const input of cases) {
      const { color } = getFileIcon(input)
      expect(color).toMatch(/^var\(--color-[a-z0-9-]+\)$/)
    }
  })

  it("agrupa los tipos en pocas familias en vez de un color por extensión", () => {
    // UIUX-142: cuatro familias de archivo (hoja, documento, imagen, otro) más
    // los colores semánticos que ya existían (PDF, PowerPoint, Markdown). Lo
    // que la prueba impide es volver al color propio por extensión (.css,
    // .ts, .js, .tsx tenían cada uno el suyo): con 30 extensiones el techo son
    // 7 tonos, no 30.
    const families = new Set(cases.map((input) => getFileIcon(input).color))
    expect(families.size).toBeLessThanOrEqual(7)
  })

  it("conserva el rótulo del tipo de archivo", () => {
    expect(getFileIcon({ mimeType: "application/pdf" }).label).toBe("PDF")
    expect(getFileIcon({ fileName: "matriz.xlsx" }).label).toBe("Excel")
    expect(getFileIcon({}).label).toBe("Archivo")
  })
})
