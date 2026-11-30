/** Carga del libro: quita los dibujos que ExcelJS no puede leer antes de abrirlo. */

import ExcelJS from "exceljs"
import JSZip from "jszip"
import { loadXlsxTolerant } from "@/lib/reports/xlsx-normalize"

/** Tope del XML descomprimido (el consolidado real pesa 3,2 MB comprimido y 26 MB inflado). */
const MAX_UNCOMPRESSED_BYTES = 120 * 1024 * 1024

const MAX_ENTRIES = 2000

/* ── Carga del libro ─────────────────────────────────────────────────────── */

/**
 * El consolidado trae gráficos (hoja RESUMEN) y ExcelJS falla al leer ese dibujo
 * («Cannot read properties of undefined (reading 'anchors')»): `loadXlsxTolerant` lo reintenta y
 * tampoco puede. Nada de lo que se importa está en los dibujos, así que se quitan del paquete antes
 * de cargar. `null` si no es un zip válido.
 */
export async function stripDrawings(input: ArrayBuffer | Uint8Array): Promise<Uint8Array | null> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(input)
  } catch {
    return null
  }
  const entries = Object.values(zip.files)
  if (entries.length > MAX_ENTRIES) return null
  let inflated = 0
  for (const entry of entries) inflated += (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0
  if (inflated > MAX_UNCOMPRESSED_BYTES) return null
  const drawingSheets = new Set<string>()
  for (const entry of entries) {
    const match = /^\/?xl\/worksheets\/_rels\/(.+)\.rels$/.exec(entry.name)
    if (match && /relationships\/drawing"/.test(await entry.async("string"))) drawingSheets.add(match[1]!)
  }
  if (!drawingSheets.size && !entries.some((entry) => /^\/?xl\/(drawings|charts)\//.test(entry.name))) return input instanceof Uint8Array ? input : new Uint8Array(input)
  for (const entry of entries) {
    const name = entry.name.replace(/^\/+/, "")
    if (/^xl\/(drawings|charts)\//.test(name)) zip.remove(entry.name)
    else if (/^xl\/worksheets\/_rels\/.+\.rels$/.test(name)) {
      // Sólo se quita la relación al dibujo; si la hoja tiene otras (tablas, enlaces) se conservan.
      const xml = await entry.async("string")
      zip.file(entry.name, xml.replace(/<Relationship\b[^>]*relationships\/drawing"[^>]*\/>/g, ""))
    } else if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
      const xml = await entry.async("string")
      if (/<(?:\w+:)?drawing\b/.test(xml)) zip.file(entry.name, xml.replace(/<(?:\w+:)?drawing\b[^>]*\/>/g, ""))
    } else if (name === "[Content_Types].xml") {
      const xml = await entry.async("string")
      zip.file(entry.name, xml.replace(/<Override\b[^>]*PartName="\/xl\/(?:drawings|charts)\/[^"]*"[^>]*\/>/g, ""))
    }
  }
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" })
}

export async function loadConsolidated(buffer: ArrayBuffer | Uint8Array): Promise<ExcelJS.Workbook | null> {
  const stripped = await stripDrawings(buffer)
  if (!stripped) return null
  return loadXlsxTolerant(stripped)
}
