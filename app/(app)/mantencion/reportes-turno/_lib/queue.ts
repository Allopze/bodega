import type {
  IngestUploadResult,
  IntakePageStatus,
  IntakePageSummary,
} from "@/lib/services/prevention-inspections/paper-intake-types"

/** Ruta de la cola y de la revisión. */
export const QUEUE_PATH = "/mantencion/reportes-turno"

export function reviewHref(pageId: string, date?: string | null): string {
  const base = `${QUEUE_PATH}/${pageId}`
  return date ? `${base}?fecha=${encodeURIComponent(date)}` : base
}

/** Imagen de una página (GET autenticado). La misma que `IntakePageReview.imageUrl`; la cola la usa de miniatura. */
export function pageImageUrl(pageId: string): string {
  return `/api/prevencion/inspecciones/intake/${pageId}/imagen`
}

/** Las tres pestañas de la cola. Pendientes es la que abre la lista (sin parámetro en la URL). */
export const QUEUE_TABS = [
  { value: "", status: "pending", label: "Pendientes" },
  { value: "registrados", status: "registered", label: "Registrados" },
  { value: "descartados", status: "discarded", label: "Descartados" },
] as const satisfies readonly { value: string; status: IntakePageStatus; label: string }[]

export function statusOfTab(value: string | undefined): IntakePageStatus {
  return QUEUE_TABS.find((tab) => tab.value === (value ?? ""))?.status ?? "pending"
}

export interface QueueNotice {
  key: string
  label: string
  /**
   * `danger` sólo para lo que el papel reportó como falla; `info`, lo que la máquina todavía está leyendo o
   * decidiendo; `neutral`, cómo se registró.
   */
  tone: "danger" | "warning" | "info" | "neutral"
}

function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** Los avisos de una página pendiente: lo que conviene saber antes de abrirla. */
export function pageNotices(page: Pick<IntakePageSummary, "tableFound" | "fallaRows" | "undecidedRows" | "headerRead" | "detailRead" | "autoRegister">): QueueNotice[] {
  if (!page.tableFound) return [{ key: "table", label: "Tabla no reconocida", tone: "warning" }]
  const notices: QueueNotice[] = []
  // Equipo, fecha, turno, horómetros, operador, área, control y observaciones llegan propuestos cuando
  // terminan las dos lecturas de la página (encabezado y detalle).
  if (page.headerRead === "pending" || page.detailRead === "pending") notices.push({ key: "reading", label: "Leyendo la letra", tone: "info" })
  // Ya leída: en segundos se registra sola si está limpia, o queda acá para revisar.
  else if (page.autoRegister.state === "waiting") notices.push({ key: "auto", label: "Comprobando si se registra sola", tone: "info" })
  if (page.fallaRows > 0) notices.push({ key: "falla", label: countLabel(page.fallaRows, "fila en falla", "filas en falla"), tone: "danger" })
  if (page.undecidedRows > 0) notices.push({ key: "undecided", label: countLabel(page.undecidedRows, "fila por revisar", "filas por revisar"), tone: "warning" })
  return notices
}

/** Cómo se registró una página: las que se registraron solas lo dicen. */
export function registeredNotices(page: Pick<IntakePageSummary, "autoRegister">): QueueNotice[] {
  return page.autoRegister.state === "registered" ? [{ key: "auto", label: "Se registró sola", tone: "neutral" }] : []
}

/** «reporte-14-12-2026.pdf · pág. 3». */
export function pageTitle(page: Pick<IntakePageSummary, "sourceFileName" | "pageNumber">): string {
  const file = page.sourceFileName?.trim() || "Archivo sin nombre"
  return `${file} · pág. ${page.pageNumber}`
}

/** Pestañas con su contador, a partir de la lista completa de la cola. */
export function tabCounts(pages: readonly Pick<IntakePageSummary, "status">[]): Record<IntakePageStatus, number> {
  const counts: Record<IntakePageStatus, number> = { pending: 0, registered: 0, discarded: 0 }
  for (const page of pages) counts[page.status] += 1
  return counts
}

/* ── Subida ───────────────────────────────────────────────────────────────── */

/** Igual que el límite de la ruta de subida: avisar antes ahorra una espera inútil en terreno. */
export const MAX_UPLOAD_MB = 25
export const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const
export const ACCEPT_ATTRIBUTE = "application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"

/** Por qué un archivo no se puede subir, o `null` si está bien. */
export function uploadFileProblem(file: { name: string; type: string; size: number }): string | null {
  const byExtension = /\.(pdf|jpe?g|png)$/i.test(file.name)
  const byType = (ACCEPTED_TYPES as readonly string[]).includes(file.type)
  if (!byType && !byExtension) return `«${file.name}» no es un PDF ni una foto JPG o PNG.`
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return `«${file.name}» supera el máximo de ${MAX_UPLOAD_MB} MB.`
  if (file.size === 0) return `«${file.name}» está vacío.`
  return null
}

export interface UploadTotals {
  created: IntakePageSummary[]
  duplicates: number
  failed: { file: string; pageNumber: number | null; reason: string }[]
}

export const EMPTY_TOTALS: UploadTotals = { created: [], duplicates: 0, failed: [] }

/** Suma el resultado de un archivo al acumulado de la subida. */
export function addUploadResult(totals: UploadTotals, file: string, result: IngestUploadResult): UploadTotals {
  return {
    created: [...totals.created, ...result.created],
    duplicates: totals.duplicates + result.duplicates.length,
    failed: [...totals.failed, ...result.failed.map((item) => ({ file, pageNumber: item.pageNumber, reason: item.reason }))],
  }
}

export function addUploadFailure(totals: UploadTotals, file: string, reason: string): UploadTotals {
  return { ...totals, failed: [...totals.failed, { file, pageNumber: null, reason }] }
}

/** Resumen en una frase: «3 páginas nuevas, 1 duplicada, 1 con error». */
export function uploadSummary(totals: UploadTotals): string {
  const parts = [countLabel(totals.created.length, "página nueva", "páginas nuevas")]
  if (totals.duplicates > 0) parts.push(countLabel(totals.duplicates, "duplicada", "duplicadas"))
  if (totals.failed.length > 0) parts.push(countLabel(totals.failed.length, "con error", "con error"))
  return parts.join(", ")
}

/** Una subida limpia (sin duplicadas ni errores) lleva directo a revisar la primera página. */
export function isCleanUpload(totals: UploadTotals): boolean {
  return totals.created.length > 0 && totals.duplicates === 0 && totals.failed.length === 0
}
