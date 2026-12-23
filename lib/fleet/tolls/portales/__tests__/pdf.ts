const cadena = (texto: string) => `(${texto.replace(/[()\\]/g, "\\$&")}) Tj`

/** PDF mínimo de una página con una línea de texto por elemento. */
export const crearPdf = (lineas: string[]) => armarPdf(`14 TL 40 780 Td\n${lineas.map((l) => `${cadena(l)} T*`).join("\n")}`)

/** PDF mínimo con cada texto centrado, más o menos, en su posición: para leer tablas por columnas. */
export const crearPdfConPosiciones = (textos: readonly (readonly [x: number, y: number, texto: string])[]) =>
  armarPdf(textos.map(([x, y, texto]) => `1 0 0 1 ${x - texto.length * 2.7} ${y} Tm ${cadena(texto)}`).join("\n"))

function armarPdf(contenido: string): Buffer {
  const flujo = `BT /F1 10 Tf\n${contenido}\nET`
  const objetos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(flujo, "latin1")} >>\nstream\n${flujo}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ]
  let pdf = "%PDF-1.4\n"
  const posiciones = objetos.map((o, i) => {
    const posicion = Buffer.byteLength(pdf, "latin1")
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`
    return posicion
  })
  const xref = Buffer.byteLength(pdf, "latin1")
  pdf += `xref\n0 6\n0000000000 65535 f \n${posiciones.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}`
  pdf += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf, "latin1")
}
