"use client"

import * as React from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import {useEffect} from "react"
import { PencilSimple, Plus, ToggleLeft, ToggleRight } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { TableRow, TableCell } from "@/components/ui/table"
import { pluralize } from "@/lib/utils"
import { toast } from "@/lib/toast"
import { INITIAL_STATE } from "@/lib/form-state"
import { setDeviationStatusAction } from "./actions"
import { DeviationForm } from "./deviation-form"

export interface DeviationRow {
  id: string
  label: string
  danoPotencial: string
  /** La criticidad que producirá el hallazgo, para que no quede implícita. */
  criticality: string
  /** En cuántas plantillas de inspección se ofrece hoy. */
  offeredBy: number
  isActive: boolean
}

/* La consecuencia, no el adjetivo: quien califica una desviación está fijando
 * el plazo de la acción correctiva, y ese plazo conviene que se vea. */
export const DANO_LABELS: Record<string, string> = {
  leve: "Leve → hallazgo bajo · 30 días",
  moderado: "Moderado → hallazgo medio · 15 días",
  grave: "Grave → hallazgo alto · 7 días",
  fatal: "Fatal → hallazgo crítico · 3 días y detención",
}

const COLUMNS = [
  { key: "label", label: "Desviación", sortable: true },
  { key: "danoPotencial", label: "Gravedad", sortable: true, width: "w-64" },
  { key: "offeredBy", label: "Plantillas", sortable: true, width: "w-32" },
  { key: "isActive", label: "Estado", sortable: true, width: "w-28" },
  { key: "", label: "", sortable: false, width: "w-12" },
]

export function DeviationListView({ deviations }: { deviations: DeviationRow[] }) {
  const [sheetOpen, setSheetOpen] = React.useState(false)
  const [editRow, setEditRow] = React.useState<DeviationRow | null>(null)
  const [confirmRetire, setConfirmRetire] = React.useState<DeviationRow | null>(null)
  const toggleFormRef = React.useRef<HTMLFormElement>(null)

  const [toggleState, toggleAction] = useFormAction(setDeviationStatusAction, { initialState: INITIAL_STATE })
  useEffect(() => {
    if (toggleState.message) {
      (toggleState.ok ? toast.success : toast.error).call(null, toggleState.message)
    }
  }, [toggleState])

  const rows = deviations as (DeviationRow & Record<string, unknown>)[]

  /* Retirar del maestro apaga la desviación en todas las plantillas de inspección
   * que la ofrecían de una vez. Es el mecanismo correcto para sacar algo de
   * circulación, pero no debería sorprender a nadie: por eso se avisa en
   * cuántos, y sólo cuando hay alguno. Reactivar no pregunta. */
  function requestToggle(row: DeviationRow) {
    if (row.isActive && row.offeredBy > 0) {
      setConfirmRetire(row)
      return
    }
    submitToggle(row, !row.isActive)
  }

  function submitToggle(row: DeviationRow, isActive: boolean) {
    const form = toggleFormRef.current
    if (!form) return
    ;(form.elements.namedItem("id") as HTMLInputElement).value = row.id
    ;(form.elements.namedItem("isActive") as HTMLInputElement).value = String(isActive)
    form.requestSubmit()
  }

  const rowActions = (d: DeviationRow) => (
    <RowActions
      label={`desviación ${d.label}`}
      actions={[
        { label: "Editar", icon: <PencilSimple size={15} />, onSelect: () => { setEditRow(d); setSheetOpen(true) } },
        {
          label: d.isActive ? "Retirar" : "Reactivar",
          icon: d.isActive ? <ToggleRight size={17} /> : <ToggleLeft size={17} />,
          onSelect: () => requestToggle(d),
        },
      ]}
    />
  )

  return (
    <>
      <form ref={toggleFormRef} action={toggleAction} className="hidden">
        <input type="hidden" name="id" />
        <input type="hidden" name="isActive" />
      </form>

      <DataTable
        caption="Catálogo maestro de desviaciones"
        columns={COLUMNS}
        rows={rows}
        searchKeys={["label"]}
        pageSize={25}
        emptyTitle="Sin desviaciones"
        emptyDescription="Crea la primera para que las plantillas de inspección puedan ofrecerla."
        renderMobileCard={(row) => {
          const d = row as DeviationRow
          return (
            <ResponsiveDataListCard
              title={d.label}
              description={DANO_LABELS[d.danoPotencial] ?? d.danoPotencial}
              status={d.isActive
                ? <MetaBadge meta={{ label: "Vigente", variant: "success" }} />
                : <MetaBadge meta={{ label: "Retirada", variant: "default" }} />}
              actions={rowActions(d)}
            >
              <ResponsiveDataListField label="Plantillas">
                <span className="font-mono tabular-nums">{d.offeredBy}</span>
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        }}
        renderRow={(row) => {
          const d = row as DeviationRow
          return (
            <TableRow key={d.id}>
              <TableCell className="font-medium">
                <span className={d.isActive ? undefined : "text-[var(--color-text-subtle)] line-through"}>
                  {d.label}
                </span>
              </TableCell>
              <TableCell className="text-[var(--color-text-muted)]">
                {DANO_LABELS[d.danoPotencial] ?? d.danoPotencial}
              </TableCell>
              <TableCell>
                {d.offeredBy > 0
                  ? <span className="font-mono tabular-nums">{d.offeredBy}</span>
                  : <span className="text-xs text-[var(--color-text-subtle)]">Ninguna</span>}
              </TableCell>
              <TableCell>
                {d.isActive
                  ? <MetaBadge meta={{ label: "Vigente", variant: "success" }} />
                  : <MetaBadge meta={{ label: "Retirada", variant: "default" }} />}
              </TableCell>
              <TableCell className="text-right">{rowActions(d)}</TableCell>
            </TableRow>
          )
        }}
      />

      <ConfirmDialog
        open={confirmRetire !== null}
        onOpenChange={(value) => { if (!value) setConfirmRetire(null) }}
        title="Retirar del catálogo maestro"
        description={confirmRetire
          ? `«${confirmRetire.label}» se dejará de ofrecer a la vez en ${confirmRetire.offeredBy} ${pluralize(confirmRetire.offeredBy, "plantilla")} de inspección. Los hallazgos ya levantados no cambian: su gravedad explica el plazo que tuvo su acción correctiva.`
          : ""}
        confirmLabel="Retirar"
        variant="warning"
        onConfirm={() => {
          if (confirmRetire) submitToggle(confirmRetire, false)
          setConfirmRetire(null)
        }}
      />

      <DeviationForm
        key={editRow?.id ?? "nueva"}
        open={sheetOpen}
        onClose={() => { setSheetOpen(false); setEditRow(null) }}
        editRow={editRow}
      />
    </>
  )
}

/** Botón "Nueva desviación" del header, que abre el mismo sheet en modo alta. */
export function DeviationActions() {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button type="button" size="sm" onClick={() => setOpen(true)}><Plus size={14} />Nueva desviación</Button>
      <DeviationForm open={open} onClose={() => setOpen(false)} editRow={null} />
    </>
  )
}
