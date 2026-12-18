import type { ReactNode } from "react"
import { Table, TableBody, TableCell, TableCellNum, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { FORMS_CUTOVER_DATE } from "@/lib/mantencion/forms-cutover"
import type { HistoricalPreview, HistoricalSummary } from "@/lib/services/mantencion/historical-import"
import { cn, formatDate } from "@/lib/utils"

/**
 * Cada caso de una importación se dice una vez: caso, cuántas filas y qué pasa con ellas, con un solo tono por fila.
 * Antes eran seis avisos en la vista previa y, al terminar, otros tantos párrafos con las mismas frases (SIM-HIS-6). La lista de
 * filas de cada caso va plegada en la misma celda, a un toque.
 */
interface OutcomeRow {
  key: string
  /** El caso, en pocas palabras. */
  label: string
  count: number
  /** Qué pasa con esas filas. */
  effect: string
  /** `warning`: algo que revisar o que no se guarda; `neutral`: lo normal. */
  tone: "neutral" | "warning"
  /** La lista de filas del caso, plegada; `summary` es lo que se lee en el desplegable. */
  details?: { summary: string; content: ReactNode }
}

const TONE_TEXT = { neutral: "text-[var(--color-text)]", warning: "text-[var(--color-warning-ink)]" } as const

const AFTER_CUTOVER = {
  label: `Del ${formatDate(FORMS_CUTOVER_DATE)} o posteriores`,
  effect: "Quedan en el historial, pero no cuentan en el Panel; desde esa fecha cuentan los registros firmados en la plataforma.",
}

const UNIDENTIFIED_EFFECT = "Se guardan con sus datos originales y los identificas después, desde cada trabajo."

/** Una lista de filas con hoja, número y mensaje; hasta donde llegue lo que trae el servicio. */
function RowList({ items, total, children }: { items: ReadonlyArray<{ key: string; text: string }>; total?: number; children?: ReactNode }) {
  return (
    <>
      <ul className="mt-1 max-h-40 space-y-1 overflow-auto text-xs">
        {items.map((item) => <li key={item.key}>{item.text}</li>)}
      </ul>
      {total !== undefined && total > items.length && <p className="mt-1 text-xs">Se muestran {items.length} de {total}.</p>}
      {children}
    </>
  )
}

/** Filas de la vista previa: lo que pasará al confirmar. Los casos sin filas no se dibujan, salvo los tres básicos. */
export function previewOutcomeRows(preview: HistoricalPreview): OutcomeRow[] {
  const { summary } = preview
  const rows: OutcomeRow[] = [
    { key: "created", label: "Nuevas", count: summary.created, effect: "Se guardan.", tone: "neutral" },
    { key: "unchanged", label: "Ya importadas", count: summary.unchanged, effect: "No cambian.", tone: "neutral" },
    { key: "relinked", label: "Por completar", count: summary.relinked, effect: "Ya estaban cargadas: se les completa el equipo o la faena.", tone: "neutral" },
  ]
  if (summary.differing > 0) {
    rows.push({ key: "differing", label: "Ya cargadas con contenido distinto", count: summary.differing, effect: "Se conserva lo cargado: no se sobrescriben; sólo se completan el equipo o la faena si faltaban.", tone: "neutral" })
  }
  if (summary.possibleDuplicates > 0) {
    rows.push({
      key: "duplicates", label: "Posibles duplicados", count: summary.possibleDuplicates, tone: "warning",
      effect: "Entran como nuevas, pero pueden estar repetidas.",
      details: { summary: "Ver las filas", content: <RowList items={preview.duplicates.map((row) => ({ key: `${row.sheet}-${row.rowNumber}`, text: `Fila ${row.rowNumber} de «${row.sheet}»: ${row.message}` }))} /> },
    })
  }
  if (summary.afterCutover > 0) {
    rows.push({ key: "after-cutover", ...AFTER_CUTOVER, count: summary.afterCutover, tone: "warning" })
  }
  if (summary.skipped > 0) {
    rows.push({
      key: "skipped", label: "Filas que no se importarán", count: summary.skipped, tone: "warning",
      effect: "Sin fecha de envío o correo, o repetidas en la planilla. No se guardan.",
      details: { summary: "Ver las filas", content: <RowList total={summary.skipped} items={preview.skipped.map((row) => ({ key: `${row.sheet}-${row.rowNumber}`, text: `Fila ${row.rowNumber} de «${row.sheet}»: ${row.reason}` }))} /> },
    })
  }
  if (summary.readWarnings > 0) {
    rows.push({
      key: "read-warnings", label: "Datos que no se entendieron", count: summary.readWarnings, tone: "warning",
      effect: "Horas que no se entienden. Se guardan sin ese dato, que queda vacío.",
      details: { summary: "Ver las filas", content: <RowList total={summary.readWarnings} items={preview.readWarnings.map((warning) => ({ key: `${warning.sheet}-${warning.rowNumber}`, text: `Fila ${warning.rowNumber} de «${warning.sheet}»: ${warning.message}` }))} /> },
    })
  }
  // El equipo o la faena sin identificar comparten la lista de filas (`pending`): va bajo el primero de los dos casos que exista.
  const pendingDetails = preview.pending.length > 0
    ? {
        summary: "Ver las filas",
        content: (
          <RowList items={preview.pending.map((row) => ({ key: `${row.sheet}-${row.rowNumber}`, text: `Fila ${row.rowNumber} de «${row.sheet}» (${row.equipment || "sin equipo"} · ${row.worksite || "sin faena"}): ${row.issue}` }))}>
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">Se muestran hasta 50 filas por completar.</p>
          </RowList>
        ),
      }
    : undefined
  const unidentifiedEquipment = summary.unmatched + summary.conflicts
  if (unidentifiedEquipment > 0) {
    rows.push({ key: "equipment", label: "Equipo sin identificar o dudoso", count: unidentifiedEquipment, effect: UNIDENTIFIED_EFFECT, tone: "warning", ...(pendingDetails ? { details: pendingDetails } : {}) })
  }
  if (summary.unresolvedWorksites > 0) {
    rows.push({ key: "worksite", label: "Faena sin identificar", count: summary.unresolvedWorksites, effect: UNIDENTIFIED_EFFECT, tone: "warning", ...(unidentifiedEquipment === 0 && pendingDetails ? { details: pendingDetails } : {}) })
  }
  return rows
}

/** Filas del resultado: lo que ya pasó. Lo que no tuvo filas no se dibuja, salvo lo guardado. */
export function doneOutcomeRows(summary: HistoricalSummary): OutcomeRow[] {
  const rows: OutcomeRow[] = [
    { key: "created", label: "Trabajos guardados", count: summary.created, effect: "Ya están en el historial.", tone: "neutral" },
    { key: "relinked", label: "Completados con equipo o faena", count: summary.relinked, effect: "Ya estaban cargados: se les agregó el equipo o la faena.", tone: "neutral" },
    { key: "unchanged", label: "Sin cambios", count: summary.unchanged, effect: "Ya estaban importados.", tone: "neutral" },
  ]
  if (summary.unmatched + summary.conflicts > 0) {
    rows.push({ key: "equipment", label: "Equipo sin identificar", count: summary.unmatched + summary.conflicts, effect: "Identifícalos desde cada trabajo.", tone: "warning" })
  }
  if (summary.unresolvedWorksites > 0) {
    rows.push({ key: "worksite", label: "Faena sin identificar", count: summary.unresolvedWorksites, effect: "Identifícalas desde cada trabajo.", tone: "warning" })
  }
  if (summary.differing > 0) {
    rows.push({ key: "differing", label: "Ya cargadas con contenido distinto", count: summary.differing, effect: "Se conservó lo cargado.", tone: "neutral" })
  }
  if (summary.possibleDuplicates > 0) {
    rows.push({ key: "duplicates", label: "Posibles duplicados", count: summary.possibleDuplicates, effect: "Se guardaron: revísalas en el historial.", tone: "warning" })
  }
  if (summary.completed > 0) {
    rows.push({ key: "completed", label: "Ya cargadas, completadas", count: summary.completed, effect: "Recibieron horas, tipo de acción o prueba donde estaban vacíos.", tone: "neutral" })
  }
  if (summary.skipped > 0) {
    rows.push({ key: "skipped", label: "Filas omitidas", count: summary.skipped, effect: "Sin fecha de envío o correo, o repetidas en la planilla. No se guardaron.", tone: "warning" })
  }
  if (summary.readWarnings > 0) {
    rows.push({ key: "read-warnings", label: "Datos que no se entendieron", count: summary.readWarnings, effect: "Horas que no se entienden: quedaron vacías.", tone: "warning" })
  }
  if (summary.afterCutover > 0) {
    rows.push({ key: "after-cutover", ...AFTER_CUTOVER, count: summary.afterCutover, tone: "warning" })
  }
  return rows
}

/** La tabla caso, cantidad y qué pasa, de la vista previa y del resultado de una importación del historial. */
export function HistoricalOutcomeTable({ rows, label }: { rows: readonly OutcomeRow[]; label: string }) {
  return (
    <TableRoot aria-label={label} framed={false}>
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Caso</TableHead>
            <TableHead className="text-right">Filas</TableHead>
            <TableHead>Qué pasa</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.key}>
              <TableCell className={cn("align-top font-medium", TONE_TEXT[row.tone])}>{row.label}</TableCell>
              <TableCellNum className={cn("align-top", TONE_TEXT[row.tone])}>{row.count}</TableCellNum>
              <TableCell className="align-top whitespace-normal text-[var(--color-text-muted)]">
                {row.effect}
                {row.details && (
                  <details className="mt-1">
                    {/* 44 px de alto en el teléfono; en escritorio, la línea de texto de siempre. */}
                    <summary className="flex min-h-11 w-fit cursor-pointer items-center text-xs font-medium text-[var(--color-primary-ink)] hover:underline sm:block sm:min-h-0">{row.details.summary}</summary>
                    {row.details.content}
                  </details>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableRoot>
  )
}
