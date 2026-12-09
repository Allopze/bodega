import sharp from "sharp"
import { describe, expect, it } from "vitest"
import { isPdfBuffer, MAX_SPLIT_PAGES, splitUploadIntoPages } from "./split-pages"

/**
 * PDF mínimo hecho a mano. Cada página es `{ image: {w,h} | null }`: con imagen
 * pinta un XObject RGB sin comprimir (lo que pdfjs entrega como imagen cruda);
 * sin imagen queda en blanco y obliga al respaldo de renderizado.
 */
function buildPdf(pages: ({ w: number; h: number; extra?: { w: number; h: number } } | null)[]): Buffer {
  const objects: (string | Buffer)[] = []
  const add = (body: string | Buffer) => { objects.push(body); return objects.length }
  const catalog = add("")
  const pagesRoot = add("")
  const kids: number[] = []
  for (const spec of pages) {
    const xobjects: string[] = []
    let content = ""
    const addImage = (name: string, w: number, h: number, color: number) => {
      const data = Buffer.alloc(w * h * 3, color)
      const id = add(Buffer.concat([
        Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${data.length} >>\nstream\n`, "latin1"),
        data,
        Buffer.from("\nendstream", "latin1"),
      ]))
      xobjects.push(`/${name} ${id} 0 R`)
      content += `q 100 0 0 100 10 10 cm /${name} Do Q\n`
    }
    if (spec) {
      addImage("Im0", spec.w, spec.h, 120)
      // La franja chica de «Escaneado con CamScanner»: debe perder contra la grande.
      if (spec.extra) addImage("Im1", spec.extra.w, spec.extra.h, 30)
    }
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}endstream`)
    const page = add(`<< /Type /Page /Parent ${pagesRoot} 0 R /MediaBox [0 0 200 300] /Contents ${stream} 0 R /Resources << /XObject << ${xobjects.join(" ")} >> >> >>`)
    kids.push(page)
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesRoot} 0 R >>`
  objects[pagesRoot - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`

  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")]
  const offsets: number[] = []
  let length = parts[0]!.length
  objects.forEach((body, index) => {
    offsets.push(length)
    const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, "latin1"), Buffer.isBuffer(body) ? body : Buffer.from(body, "latin1"), Buffer.from("\nendobj\n", "latin1")])
    parts.push(chunk)
    length += chunk.length
  })
  const xref = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`, ...offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)].join("")
  parts.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${length}\n%%EOF`, "latin1"))
  return Buffer.concat(parts)
}

const isJpeg = (buffer: Buffer) => buffer[0] === 0xff && buffer[1] === 0xd8

describe("splitUploadIntoPages", () => {
  it("una foto grande sale como una página JPEG de lado mayor acotado", async () => {
    const photo = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: "#808080" } }).png().toBuffer()
    const pages = await splitUploadIntoPages(photo, "image/png")
    expect(pages).toHaveLength(1)
    expect(pages[0]!.pageNumber).toBe(1)
    expect(isJpeg(pages[0]!.image)).toBe(true)
    expect(Math.max(pages[0]!.width, pages[0]!.height)).toBe(2600)
    expect(pages[0]!.width).toBeGreaterThan(pages[0]!.height)
  })

  it("respeta la orientación EXIF de la foto del celular", async () => {
    // Guardada de lado (300x200) con la marca «girar 90°»: la página queda vertical.
    const sideways = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#aaaaaa" } })
      .jpeg().withMetadata({ orientation: 6 }).toBuffer()
    const [page] = await splitUploadIntoPages(sideways, "image/jpeg")
    expect(page!.width).toBe(200)
    expect(page!.height).toBe(300)
  })

  it("un archivo que no es PDF ni imagen se rechaza con un mensaje claro", async () => {
    await expect(splitUploadIntoPages(Buffer.from("hola"), "text/plain")).rejects.toThrow(/PDF o una foto/)
    await expect(splitUploadIntoPages(Buffer.from("no es una imagen"), "image/jpeg")).rejects.toThrow(/No se pudo leer la imagen/)
  })

  it("un PDF se separa en una página por hoja y toma la imagen incrustada de mayor área", async () => {
    const pdf = buildPdf([{ w: 80, h: 120, extra: { w: 50, h: 5 } }, { w: 60, h: 90 }])
    expect(isPdfBuffer(pdf)).toBe(true)
    const pages = await splitUploadIntoPages(pdf, "application/pdf")
    expect(pages.map((page) => page.pageNumber)).toEqual([1, 2])
    expect(pages.every((page) => isJpeg(page.image))).toBe(true)
    // Las dimensiones son las de la imagen incrustada, no las de la franja ni las de la hoja.
    expect([pages[0]!.width, pages[0]!.height]).toEqual([80, 120])
    expect([pages[1]!.width, pages[1]!.height]).toEqual([60, 90])
  })

  it("una página sin imagen raster se renderiza como respaldo", async () => {
    const pages = await splitUploadIntoPages(buildPdf([null]), "application/pdf")
    expect(pages).toHaveLength(1)
    // 200x300 pt a escala 2.
    expect([pages[0]!.width, pages[0]!.height]).toEqual([400, 600])
  })

  it(`un PDF de más de ${MAX_SPLIT_PAGES} páginas se rechaza antes de procesarlo`, async () => {
    const pdf = buildPdf(Array.from({ length: MAX_SPLIT_PAGES + 1 }, () => ({ w: 4, h: 4 })))
    await expect(splitUploadIntoPages(pdf, "application/pdf")).rejects.toThrow(/máximo por archivo es 30/)
  })

  it("un PDF dañado da un mensaje legible", async () => {
    await expect(splitUploadIntoPages(Buffer.from("%PDF-1.4 basura"), "application/pdf")).rejects.toThrow(/No se pudo abrir el PDF/)
  })
})
