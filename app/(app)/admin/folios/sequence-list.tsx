"use client"

import * as React from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { PencilSimple, Warning } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { EmptyState } from "@/components/ui/empty-state"
import { TableRow, TableCell } from "@/components/ui/table"
import { toast } from "@/lib/toast"
import { INITIAL_STATE } from "@/lib/form-state"
import { generateCode, isContinuousCodePrefix } from "@/lib/id"
import { correctCodeSequenceAction } from "./actions"
import { folioDocumentName } from "./folio-names"

export interface SequenceRow {
  prefix: string
  year: number
  nextValue: number
  /** Una SEQUENCE nativa no registra cuándo se tocó: la lista ya no pinta esta fecha. */
  updatedAt?: string
}

/**
 * UIUX-72: el código que se muestra es el que emite el sistema.
 *
 * Antes había un `formatCode` local que sólo omitía el año para SOL, así que la
 * serie de guías internas se leía «GDI-0-0063» cuando el emisor produce
 * «GDI-000063». La fuente única es `generateCode` de `lib/id.ts`.
 */
function codeFor(row: SequenceRow): string {
  return generateCode(row.prefix, row.nextValue, row.year)
}

/** Un prefijo de serie continua no tiene año: la columna lo dice, no pone «0». */
function yearLabel(row: SequenceRow): string {
  return isContinuousCodePrefix(row.prefix) ? "Serie continua" : String(row.year)
}

/** Lo que hay que escribir para confirmar: el prefijo solo en las series continuas. */
function confirmationFor(row: SequenceRow): string {
  return isContinuousCodePrefix(row.prefix) ? row.prefix : `${row.prefix}-${row.year}`
}

const COLUMNS = [
  { key: "documentName", label: "Documento", sortable: true, accessor: (row: SequenceRow) => folioDocumentName(row.prefix) ?? row.prefix },
  { key: "prefix", label: "Prefijo", sortable: true, width: "w-28" },
  { key: "year", label: "Año", sortable: true, width: "w-32" },
  { key: "nextValue", label: "Próximo folio", sortable: true, numeric: true, width: "w-32" },
  { key: "code", label: "Próximo código", sortable: false, width: "w-44" },
  { key: "", label: "", sortable: false, width: "w-28" },
]

export function SequenceList({ rows }: { rows: SequenceRow[] }) {
  const [sheetOpen, setSheetOpen] = React.useState(false)
  const [editSeq, setEditSeq] = React.useState<SequenceRow | null>(null)
  const [confirmText, setConfirmText] = React.useState("")
  const [state, formAction, , fieldError] = useFormAction(correctCodeSequenceAction, { initialState: INITIAL_STATE })
  /*
   * El resultado de `useActionState` vive mientras viva la lista: el rechazo de
   * una serie reaparecía al abrir otra. Al abrir el diálogo se marca el estado
   * vigente como visto, y sólo un envío nuevo vuelve a pintar el aviso.
   */
  const [seenState, setSeenState] = React.useState(state)
  const rejection = state !== seenState && !state.ok && !state.fieldErrors ? state.message : undefined

  // Un solo aviso por resultado: el éxito cierra el diálogo y lo dice el toast;
  // el rechazo queda dentro del diálogo, junto a lo que hay que corregir.
  React.useEffect(() => {
    if (state.ok && state.message) {
      toast.success(state.message)
      setSheetOpen(false)
      setEditSeq(null)
      setConfirmText("")
    }
  }, [state])
  function openEdit(seq: SequenceRow) {
    setSeenState(state)
    setEditSeq(seq)
    setConfirmText("")
    setSheetOpen(true)
  }
  function closeSheet() {
    setSheetOpen(false)
    setEditSeq(null)
    setConfirmText("")
  }
  const dataRows = rows as (SequenceRow & Record<string, unknown>)[]

  return (
    <>
      <div className="mb-4 flex items-start gap-2 rounded-[var(--radius)] border border-[var(--color-warning)] bg-[var(--color-surface-2)] p-3 text-xs text-[var(--color-text)]">
        <Warning size={16} className="mt-0.5 shrink-0 text-[var(--color-warning-ink)]" aria-hidden />
        <span>
          Usa esto sólo para corregir desincronizaciones de folio. No modifica documentos ya emitidos.
          Para confirmar la corrección hay que escribir exactamente el código de la serie.
        </span>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          title="Sin series de folios"
          description="Cada serie aparece aquí cuando se emite su primer documento."
          className="rounded-[var(--radius)] border border-dashed border-[var(--color-border)] bg-[var(--color-surface-2)]"
        />
      ) : (
        <DataTable
          caption="Secuencias de folios"
          columns={COLUMNS}
          rows={dataRows}
          searchKeys={["prefix", "year", "documentName"]}
          pageSize={20}
          emptyTitle="Sin resultados"
          emptyDescription="Ninguna serie coincide con la búsqueda."
          renderMobileCard={(row) => {
            const r = row as SequenceRow
            return (
              <ResponsiveDataListCard
                title={folioDocumentName(r.prefix) ?? r.prefix}
                description={<>Próximo código a emitir: <span className="font-mono">{codeFor(r)}</span></>}
                actions={<Button type="button" variant="secondary" size="sm" aria-label={`Corregir ${codeFor(r)}`} onClick={() => openEdit(r)}><PencilSimple size={15} />Corregir</Button>}
              >
                <ResponsiveDataListField label="Prefijo"><span className="font-mono">{r.prefix}</span></ResponsiveDataListField>
                <ResponsiveDataListField label="Año"><span className="font-mono tabular-nums text-[var(--color-text)]">{yearLabel(r)}</span></ResponsiveDataListField>
                <ResponsiveDataListField label="Próximo folio"><MetaBadge meta={{ label: String(r.nextValue), variant: "default" }} /></ResponsiveDataListField>
              </ResponsiveDataListCard>
            )
          }}
          renderRow={(row) => {
            const r = row as SequenceRow
            return (
              <React.Fragment key={`${r.prefix}-${r.year}`}>
                <TableRow>
                  <TableCell className="font-medium">{folioDocumentName(r.prefix) ?? <span className="text-[var(--color-text-subtle)]">—</span>}</TableCell>
                  <TableCell className="font-mono text-xs">{r.prefix}</TableCell>
                  <TableCell className="text-right">{yearLabel(r)}</TableCell>
                  <TableCell className="text-right font-mono">
                    <MetaBadge meta={{ label: String(r.nextValue), variant: "default" }} />
                  </TableCell>
                  <TableCell className="font-mono text-xs whitespace-nowrap">
                    {codeFor(r)}
                  </TableCell>
                  <TableCell>
                    {/* TB4: la única acción de la fila va como botón directo y con su tamaño normal (antes, un ícono diminuto). */}
                    <Button type="button" variant="secondary" size="sm" aria-label={`Corregir ${codeFor(r)}`} onClick={() => openEdit(r)}>
                      <PencilSimple size={15} />Corregir
                    </Button>
                  </TableCell>
                </TableRow>
              </React.Fragment>
            )
          }}
        />
      )}
      <Dialog open={sheetOpen} onOpenChange={(open) => { if (!open) closeSheet() }}>
        <DialogContent>
          {editSeq && (
            <form action={formAction} noValidate className="space-y-4">
              <DialogHeader>
                <DialogTitle>Corregir folio {codeFor(editSeq)}</DialogTitle>
                <DialogDescription>
                  {folioDocumentName(editSeq.prefix) ? `${folioDocumentName(editSeq.prefix)}. ` : ""}Valor actual: {editSeq.nextValue}. El cambio fija el próximo folio de la serie; los documentos ya emitidos no se modifican.
                </DialogDescription>
              </DialogHeader>
              <input type="hidden" name="prefix" value={editSeq.prefix} />
              <input type="hidden" name="year" value={editSeq.year} />
              {rejection && (
                <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{rejection}</p>
              )}
              <Field label="Nuevo próximo folio" htmlFor="seq-next" required error={fieldError("nextValue")}>
                <Input
                  id="seq-next"
                  name="nextValue"
                  type="number"
                  min={1}
                  step={1}
                  defaultValue={editSeq.nextValue}
                  required
                  aria-required="true"
                  error={!!fieldError("nextValue")}
                  className="w-40"
                />
              </Field>
              <Field
                label={`Confirma escribiendo ${confirmationFor(editSeq)}`}
                htmlFor="seq-conf"
                required
                error={fieldError("confirmation")}
              >
                <Input
                  id="seq-conf"
                  name="confirmation"
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.currentTarget.value)}
                  autoComplete="off"
                  required
                  aria-required="true"
                  error={!!fieldError("confirmation")}
                />
              </Field>
              <DialogFooter>
                <Button type="button" variant="secondary" onClick={closeSheet}>Cancelar</Button>
                <SubmitButton
                  label="Aplicar corrección"
                  loadingLabel="Aplicando..."
                  disabled={confirmText !== confirmationFor(editSeq)}
                />
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
