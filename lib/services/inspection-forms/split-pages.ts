import sharp from "sharp"

/**
 * Separa lo que sube el supervisor en páginas listas para leer y guardar.
 *
 * Una página = un reporte de un equipo y turno. Cada página sale como JPEG con
 * el lado mayor acotado: el lector local y la pantalla de revisión trabajan
 * sobre esa imagen, y una foto de celular de 12 MP sin acotar sólo gasta disco
 * y memoria sin mejorar la lectura de una tabla impresa.
 *
 * PDF de CamScanner: cada página trae el escaneo como UNA imagen incrustada
 * grande (y a veces una franja chica de «Escaneado con CamScanner»). Se
 * extrae esa imagen tal cual en vez de rasterizar la página: es el original,
 * sin remuestrear ni perder nitidez. Sólo si una página no trae imagen raster
 * (un PDF «impreso a PDF») se cae a renderizarla con pdfjs + canvas, como el
 * OCR de facturas.
 */

export interface SplitPage {
  /** 1-based, dentro del archivo. */
  pageNumber: number
  /** JPEG. */
  image: Buffer
  width: number
  height: number
}

/** Tope por archivo: un talonario diario real trae de 1 a 7 hojas. */
export const MAX_SPLIT_PAGES = 30
/** Lado mayor de la imagen guardada. */
export const MAX_PAGE_SIDE = 2600
const JPEG_QUALITY = 85
/** Escala y tope de píxeles del render de respaldo (mismos órdenes que invoice-ocr). */
const RASTER_SCALE = 2
const MAX_RASTER_PIXELS = 24_000_000

export function isPdfBuffer(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer.subarray(0, 4).toString("latin1") === "%PDF"
}

export async function splitUploadIntoPages(buffer: Buffer, mimeType: string): Promise<SplitPage[]> {
  if (mimeType === "application/pdf" || isPdfBuffer(buffer)) return splitPdf(buffer)
  if (!mimeType.startsWith("image/")) throw new Error("Formato no admitido: sube un PDF o una foto (JPG o PNG).")
  return [await normalizeImage(buffer, 1)]
}

/**
 * Una foto: se orienta según EXIF (el celular guarda la foto de lado y una
 * marca) y se acota. Sin esto el lector vería la hoja rotada 90°.
 */
async function normalizeImage(input: Buffer, pageNumber: number): Promise<SplitPage> {
  try {
    const { data, info } = await sharp(input, { failOn: "none" })
      .rotate()
      // El JPEG no lleva transparencia: un PNG con alfa saldría con fondo negro.
      .flatten({ background: "#ffffff" })
      .resize({ width: MAX_PAGE_SIDE, height: MAX_PAGE_SIDE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY })
      .toBuffer({ resolveWithObject: true })
    return { pageNumber, image: data, width: info.width, height: info.height }
  } catch {
    throw new Error(pageNumber === 1 ? "No se pudo leer la imagen." : `No se pudo leer la imagen de la página ${pageNumber}.`)
  }
}

/** Imagen cruda de pdfjs (`kind`: 1 = gris 1 bit, 2 = RGB, 3 = RGBA). */
interface PdfRawImage {
  width: number
  height: number
  kind?: number
  data?: Uint8Array | Uint8ClampedArray
  bitmap?: unknown
}

function toSharpInput(image: PdfRawImage): { buffer: Buffer; raw: { width: number; height: number; channels: 1 | 3 | 4 } } | null {
  const { width, height, data } = image
  if (!data || width < 1 || height < 1) return null
  if (image.kind === 1) {
    // 1 bit por píxel, filas alineadas al byte: se expande a gris de 8 bits.
    const rowBytes = Math.ceil(width / 8)
    if (data.length < rowBytes * height) return null
    const gray = Buffer.alloc(width * height)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const bit = (data[y * rowBytes + (x >> 3)]! >> (7 - (x & 7))) & 1
        gray[y * width + x] = bit ? 255 : 0
      }
    }
    return { buffer: gray, raw: { width, height, channels: 1 } }
  }
  const channels = Math.round(data.length / (width * height))
  if (channels !== 1 && channels !== 3 && channels !== 4) return null
  return { buffer: Buffer.from(data.buffer, data.byteOffset, data.byteLength), raw: { width, height, channels } }
}

async function splitPdf(buffer: Buffer): Promise<SplitPage[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs")
  let document: Awaited<ReturnType<typeof pdfjs.getDocument>["promise"]>
  try {
    document = await pdfjs.getDocument({ data: new Uint8Array(buffer), disableFontFace: true }).promise
  } catch {
    throw new Error("No se pudo abrir el PDF: está dañado o protegido con clave.")
  }
  try {
    if (document.numPages > MAX_SPLIT_PAGES) {
      throw new Error(`El PDF tiene ${document.numPages} páginas; el máximo por archivo es ${MAX_SPLIT_PAGES}. Divídelo y súbelo en partes.`)
    }
    const pages: SplitPage[] = []
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number)
      try {
        const embedded = await largestEmbeddedImage(pdfjs, page)
        pages.push(embedded
          ? await normalizeImage(embedded, number)
          : await normalizeImage(await rasterizePage(page), number))
      } finally {
        page.cleanup()
      }
    }
    return pages
  } finally {
    // Igual que `invoice-ocr.ts`: el tipo del proxy no declara `destroy`, aunque existe.
    try { await (document as unknown as { destroy?: () => Promise<void> }).destroy?.() } catch { /* mejor esfuerzo */ }
  }
}

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs")
type PdfPage = Awaited<ReturnType<Awaited<ReturnType<PdfJs["getDocument"]>["promise"]>["getPage"]>>

/**
 * La imagen incrustada de mayor área de la página, como JPEG intermedio, o
 * `null` si no hay (o la página va rotada: ahí la orientación manda el
 * renderizado, no los píxeles crudos).
 */
async function largestEmbeddedImage(pdfjs: PdfJs, page: PdfPage): Promise<Buffer | null> {
  if (page.rotate % 360 !== 0) return null
  const operators = await page.getOperatorList()
  let best: { buffer: Buffer; raw: { width: number; height: number; channels: 1 | 3 | 4 }; area: number } | null = null
  for (let index = 0; index < operators.fnArray.length; index++) {
    if (operators.fnArray[index] !== pdfjs.OPS.paintImageXObject) continue
    const name = operators.argsArray[index]?.[0] as string | undefined
    if (!name) continue
    const raw = await new Promise<PdfRawImage | null>((resolve) => {
      // Las imágenes grandes viven en `objs`; las compartidas, en `commonObjs`.
      const store = name.startsWith("g_") ? page.commonObjs : page.objs
      store.get(name, (value: unknown) => resolve((value as PdfRawImage | null) ?? null))
    })
    if (!raw) continue
    const input = toSharpInput(raw)
    if (!input) continue
    const area = input.raw.width * input.raw.height
    if (!best || area > best.area) best = { ...input, area }
  }
  if (!best) return null
  return sharp(best.buffer, { raw: best.raw }).jpeg({ quality: 92 }).toBuffer()
}

/** Respaldo: renderiza la página completa (PDF sin imagen raster). */
async function rasterizePage(page: PdfPage): Promise<Buffer> {
  // El binario nativo no debe entrar al bundle: mismo truco que `invoice-ocr`.
  const canvasModule = "@napi-rs/canvas"
  const canvas = await import(/* webpackIgnore: true */ canvasModule)
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(RASTER_SCALE, Math.sqrt(MAX_RASTER_PIXELS / (base.width * base.height)))
  const viewport = page.getViewport({ scale })
  const surface = canvas.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
  await page.render({ canvas: surface as never, canvasContext: surface.getContext("2d") as never, viewport }).promise
  return surface.toBuffer("image/png")
}
