"use client"

/** Lo que no calza («Diferencias») y lo que falta completar («Por resolver»). */
import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { OptionSelect } from "@/components/ui/option-select"
import { RowActions } from "@/components/ui/row-actions"
import { SubmitButton } from "@/components/ui/submit-button"
import { TableCell, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import type { TransferItemView } from "@/lib/integrations/talana/hr/hr-read"
import type { TransferReason } from "@/lib/integrations/talana/hr/hr-snapshot"
import { rutSearchText } from "@/lib/rut"
import { toast } from "@/lib/toast"
import { formatDate } from "@/lib/utils"
import { bringAbsenceAction, explainItemAction, withdrawExplanationAction } from "./actions"
import { PersonCell } from "./person-cell"

/** Se arreglan escribiendo en la ficha. */
const SOLVED_IN_FILE: readonly TransferReason[] = [
  "sin_jefatura", "jefatura_sin_contrato", "correo_empresa", "sin_correo", "progresivos_sin_anios_acreditados", "cambio_manual_en_chome",
]

type Row = TransferItemView & { rutSearch: string }

const COLUMNS: ColumnDef<Row>[] = [
  { key: "name", label: "Persona", sortable: true, width: "w-56" },
  { key: "worksiteName", label: "Faena", sortable: true, width: "w-48" },
  { key: "label", label: "Qué pasa" },
  { key: "actions", label: "" },
]

export function IssueList({ items, view }: { items: TransferItemView[]; view: "diferencias" | "por-resolver" }) {
  const { searchParams, setFilter } = useUrlFilters()
  const [explaining, setExplaining] = React.useState<TransferItemView | null>(null)
  const [open, setOpen] = React.useState(false)
  const close = React.useCallback(() => setOpen(false), [])

  const explained = items.filter((item) => item.explanation)
  const pending = items.filter((item) => !item.explanation)
  const showExplained = searchParams.get("ver") === "explicadas" && explained.length > 0
  const shown = showExplained ? explained : pending
  const reasons = new Map<string, { label: string; count: number }>()
  for (const { reason, label } of shown) if (reason) reasons.set(reason, { label, count: (reasons.get(reason)?.count ?? 0) + 1 })
  const chosen = searchParams.get("motivo") ?? ""
  const reason = reasons.has(chosen) ? chosen : ""
  const rows: Row[] = shown.filter((item) => !reason || item.reason === reason)
    .map((item) => ({ ...item, rutSearch: rutSearchText(item.rut) }))

  const actions = (item: TransferItemView) => (
    <IssueActions item={item} onExplain={() => { setExplaining(item); setOpen(true) }} />
  )

  const reasonOptions = [...reasons].map(([value, { label, count }]) => ({ value, label: `${label} (${count})` }))
  const toolbar = (
    <ListingToolbar
      views={explained.length > 0 && (
        <ListingViews
          ariaLabel="Ver diferencias"
          historyMode="replace"
          views={[
            { key: "pendientes", label: "Sin explicar", count: pending.length, active: !showExplained, params: { ver: null, motivo: null } },
            { key: "explicadas", label: "Explicadas", count: explained.length, active: showExplained, params: { ver: "explicadas", motivo: null } },
          ]}
        />
      )}
      hasActiveFilters={reason !== ""}
      onClearAll={() => setFilter("motivo", null)}
      // Con un solo motivo no hay selector: si la dirección igual lo trae, el chip es lo que lo dice.
      activeChips={reason ? [{ key: "motivo", label: "Motivo", value: reason, displayValue: reasons.get(reason)?.label ?? reason, inBar: reasons.size > 1 }] : []}
      onRemoveChip={(key) => setFilter(key, null)}
    >
      {reasons.size > 1 && (
        <OptionSelect
          aria-label="Filtrar por motivo"
          className="w-full sm:w-72"
          value={reason}
          onValueChange={(value) => setFilter("motivo", value)}
          emptyLabel="Todos los motivos"
          options={reasonOptions}
        />
      )}
    </ListingToolbar>
  )

  return (
    <>
      {items.some((item) => item.workerId && !item.hasFile) && (
        <p className="mb-3 text-sm text-[var(--color-text-subtle)]">Quien todavía no tiene ficha la recibe la primera vez que se aplica el traslado.</p>
      )}
      <DataTable
        toolbar={toolbar}
        caption={view === "diferencias" ? "Diferencias" : "Por resolver"}
        columns={COLUMNS}
        rows={rows}
        searchKeys={["name", "rutSearch", "worksiteName", "label", "subject", "detail"]}
        pageSize={25}
        explainEmptySearch
        emptyTitle={view === "diferencias" ? "No hay diferencias por revisar" : "No falta nada por completar"}
        emptyDescription={view === "diferencias"
          ? "Aquí aparece lo que no calza entre Chome y Talana."
          : "Aquí aparece lo que falta en las fichas o en los contratos."}
        renderRow={(item) => (
          <TableRow key={item.id}>
            <TableCell className="align-top"><PersonCell name={item.name} rut={item.rut} workerId={item.hasFile ? item.workerId : null} /></TableCell>
            <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{item.worksiteName ?? "Sin faena en Chome"}</TableCell>
            <TableCell className="align-top"><Issue item={item} /></TableCell>
            <TableCell className="align-top">{actions(item)}</TableCell>
          </TableRow>
        )}
        renderMobileCard={(item) => (
          <div className="space-y-2 rounded-[var(--radius-2xl)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
            <div><PersonCell name={item.name} rut={item.rut} workerId={item.hasFile ? item.workerId : null} /></div>
            <Issue item={item} />
            {actions(item)}
          </div>
        )}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Explicar por qué está bien</DialogTitle>
            <DialogDescription>
              {explaining && `${explaining.name}: ${explaining.label.toLowerCase()}.`} Deja de estar pendiente mientras no cambie nada.
            </DialogDescription>
          </DialogHeader>
          {open && explaining && <ExplainForm item={explaining} onSaved={close} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function Issue({ item }: { item: TransferItemView }) {
  // De la persona misma no hay nada que nombrar.
  const about = [item.entity !== "persona" && item.subject, item.detail].filter(Boolean).join(": ")
  return (
    <div className="max-w-[68ch] space-y-0.5 text-sm">
      <p className="font-medium text-[var(--color-text)]">{item.label}</p>
      {about && <p className="text-[var(--color-text-muted)]">{about}</p>}
      {item.explanation ? (
        <p className="text-[var(--color-text-muted)]">
          Explicada{item.explanation.by && ` por ${item.explanation.by}`} el {formatDate(item.explanation.at)}: {item.explanation.text}
        </p>
      ) : item.help && <p className="text-xs text-[var(--color-text-subtle)]">{item.help}</p>}
    </div>
  )
}

function IssueActions({ item, onExplain }: { item: TransferItemView; onExplain: () => void }) {
  const op = useOperation()
  const opensFile = item.hasFile && item.reason !== null && SOLVED_IN_FILE.includes(item.reason)
  return (
    <div className="flex flex-col items-start gap-1 md:items-end">
      <div className="flex items-center gap-1">
        {item.canBring && (
          <Button
            type="button" variant="secondary" size="sm" loading={op.pending} disabled={op.pending}
            aria-label={`Traer a Chome la ausencia de ${item.name}`}
            onClick={() => op.run(() => bringAbsenceAction(item.id), (result) => toast.success(result.message ?? "La ausencia quedó en Chome."))}
          >
            Traer a Chome
          </Button>
        )}
        {opensFile && (
          <Button asChild variant="secondary" size="sm">
            <Link href={`/rrhh/personas/${item.workerId}`} aria-label={`Abrir ficha de ${item.name}`}>Abrir ficha</Link>
          </Button>
        )}
        <RowActions
          label={`${item.label.toLowerCase()} de ${item.name}`}
          inlineLimit={item.canBring || opensFile || item.explanation ? 0 : 1}
          actions={[
            { label: item.explanation ? "Cambiar explicación" : "Explicar", hidden: !item.canExplain, onSelect: onExplain },
            {
              label: "Quitar explicación", hidden: !item.canExplain || !item.explanation, disabled: op.pending,
              onSelect: () => op.run(() => withdrawExplanationAction(item.id), (result) => toast.success(result.message ?? "Explicación quitada.")),
            },
          ]}
        />
      </div>
      {op.message && <p role="alert" className="max-w-xs text-xs text-[var(--color-danger-ink)]">{op.message}</p>}
    </div>
  )
}

function ExplainForm({ item, onSaved }: { item: TransferItemView; onSaved: () => void }) {
  const [state, action, pending] = useFormAction(explainItemAction)

  React.useEffect(() => {
    if (!state.ok) return
    toast.success(state.message ?? "Explicación guardada.")
    onSaved()
  }, [state, onSaved])

  return (
    <form onSubmit={submitWithoutReset(action)} className="space-y-4">
      <input type="hidden" name="itemId" value={item.id} />
      {!state.ok && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
      <Field label="Por qué está bien así" htmlFor="explanation" hint="La lee cualquiera que lleve el traslado: no escribas motivos de salud." required>
        <Textarea id="explanation" name="explanation" maxLength={500} defaultValue={item.explanation?.text} required />
      </Field>
      <DialogFooter>
        <SubmitButton label="Guardar explicación" pending={pending} />
      </DialogFooter>
    </form>
  )
}
