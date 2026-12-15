"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { UserPlus, X } from "@phosphor-icons/react"
import { assignWorkOrdersAction, type AssignWorkOrdersActionState } from "@/app/(app)/mantencion/ot/actions"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useOperation } from "@/lib/hooks/use-operation"
import { MAX_ASSIGN_BATCH } from "@/lib/mantencion/work-order-schemas"
import { toast } from "@/lib/toast"
import { cn } from "@/lib/utils"
import { AssignDialog } from "./ot-action-dialogs/assign-dialog"
import { MechanicPicker, type MechanicOption } from "./ot-action-dialogs/mechanic-picker"
import { ErrorLine, Footer } from "./ot-action-dialogs/parts"

/**
 * Asignar desde «Por asignar» sin abrir cada ficha (crítica 2026-12-01, P1). La tabla (`OtTable`) es un componente de
 * servidor que dibuja la tabla y las tarjetas a la vez; la selección y los diálogos viven aquí, en un contexto, como en
 * `record-selection.tsx`: cada casilla y cada «Asignar» de cualquiera de los dos árboles leen el mismo estado, y hay UN
 * diálogo por pantalla, no uno por fila.
 *
 * Sin proveedor (quien no asigna, u otra pestaña) no se dibujan casillas ni botones. Lo que se ofrece por fila
 * (`canAssign`) lo decide el servidor con la misma regla que la ficha; la acción la vuelve a exigir bajo bloqueo.
 */

export interface AssignableRow {
  id: string
  folio: string
  version: number
  /** Faena actual del equipo: sus mecánicos van primero en el diálogo. */
  worksiteId: string
  worksiteName: string
  canAssign: boolean
  /** Quien pidió la OT desde la app (MEC-OT-REQ, D26): el diálogo de una sola OT lo trae elegido. */
  suggestedMechanicId?: string | null
}

interface AssignContextValue {
  assignable: AssignableRow[]
  selected: ReadonlySet<string>
  toggle: (id: string, on: boolean) => void
  setAll: (on: boolean) => void
  clear: () => void
  openOne: (id: string, trigger: HTMLElement | null) => void
  openMany: () => void
  /** Resultado del último lote con fallas: se queda en la barra hasta cerrarlo. */
  outcome: BatchOutcome | null
  setOutcome: (outcome: BatchOutcome | null) => void
}

const AssignContext = React.createContext<AssignContextValue | null>(null)

/** El foco tras asignar una fila que desaparece: el «Asignar» de la fila siguiente, o el de la anterior, o la pestaña. */
function nextFocusTarget(trigger: HTMLElement | null): HTMLElement | null {
  const scope = trigger?.closest<HTMLElement>("[data-ot-assign-scope]")
  if (trigger && scope) {
    const buttons = [...scope.querySelectorAll<HTMLElement>("[data-ot-assign]")]
    const index = buttons.indexOf(trigger)
    const neighbor = buttons[index + 1] ?? buttons[index - 1]
    if (neighbor) return neighbor
  }
  return document.querySelector<HTMLElement>('nav[aria-label="Estado de las órdenes de trabajo"] [aria-current="page"]')
}

export function OtAssignProvider({ rows, mechanics, children }: { rows: AssignableRow[]; mechanics: MechanicOption[]; children: React.ReactNode }) {
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set())
  const [single, setSingle] = React.useState<{ row: AssignableRow; trigger: HTMLElement | null } | null>(null)
  const [many, setMany] = React.useState(false)
  const [outcome, setOutcome] = React.useState<BatchOutcome | null>(null)
  const focusAfter = React.useRef<HTMLElement | null>(null)
  const assignable = React.useMemo(() => rows.filter((row) => row.canAssign), [rows])
  // Lo que ya no está en la página (se asignó, cambió de pestaña) sale solo de la selección.
  const effective = React.useMemo(() => new Set(assignable.filter((row) => selected.has(row.id)).map((row) => row.id)), [assignable, selected])

  const value = React.useMemo<AssignContextValue>(() => ({
    assignable,
    selected: effective,
    toggle: (id, on) => setSelected((current) => {
      const next = new Set(current)
      if (on) next.add(id); else next.delete(id)
      return next
    }),
    setAll: (on) => setSelected(on ? new Set(assignable.map((row) => row.id)) : new Set()),
    clear: () => setSelected(new Set()),
    openOne: (id, trigger) => {
      const row = assignable.find((candidate) => candidate.id === id)
      if (row) setSingle({ row, trigger })
    },
    openMany: () => {
      setOutcome(null)
      setMany(true)
    },
    outcome,
    setOutcome,
  }), [assignable, effective, outcome])

  const targets = assignable.filter((row) => effective.has(row.id))

  return (
    <AssignContext.Provider value={value}>
      {children}
      {single && (
        <AssignDialog
          key={single.row.id}
          open
          onOpenChange={(open) => { if (!open) setSingle(null) }}
          base={{ workOrderId: single.row.id, expectedVersion: single.row.version }}
          folio={single.row.folio}
          mechanics={mechanics}
          currentUserId={null}
          suggestedMechanicId={single.row.suggestedMechanicId}
          worksite={{ id: single.row.worksiteId, name: single.row.worksiteName }}
          onAssigned={() => {
            focusAfter.current = nextFocusTarget(single.trigger)
            setSelected((current) => {
              const next = new Set(current)
              next.delete(single.row.id)
              return next
            })
          }}
          onCloseAutoFocus={(event) => {
            // Al asignar, la fila sale de la pestaña: el foco va a la fila siguiente en vez de perderse en <body>.
            const target = focusAfter.current
            focusAfter.current = null
            if (target?.isConnected) {
              event.preventDefault()
              target.focus()
            }
          }}
        />
      )}
      {many && targets.length > 0 && (
        <AssignManyDialog
          open
          onOpenChange={setMany}
          targets={targets}
          mechanics={mechanics}
          onOutcome={setOutcome}
          onDone={(assignedIds) => setSelected((current) => new Set([...current].filter((id) => !assignedIds.includes(id))))}
        />
      )}
    </AssignContext.Provider>
  )
}

/** La casilla de una fila. Sin proveedor, o si quien mira no puede asignar esa OT, no se dibuja. */
export function OtRowSelect({ id, folio }: { id: string; folio: string }) {
  const assign = React.useContext(AssignContext)
  if (!assign || !assign.assignable.some((row) => row.id === id)) return null
  return (
    <Checkbox
      label={`Elegir la OT ${folio}`}
      labelHidden
      checked={assign.selected.has(id)}
      onChange={(event) => assign.toggle(id, event.target.checked)}
    />
  )
}

/** «Elegir todas las de esta página», en la cabecera de la columna de casillas. */
export function OtSelectAll() {
  const assign = React.useContext(AssignContext)
  const ref = React.useRef<HTMLInputElement>(null)
  const total = assign?.assignable.length ?? 0
  const count = assign?.selected.size ?? 0
  const all = total > 0 && count === total
  React.useEffect(() => {
    if (ref.current) ref.current.indeterminate = count > 0 && !all
  }, [count, all])
  if (!assign || total < 2) return null
  return <Checkbox ref={ref} label="Elegir todas las órdenes de esta página" labelHidden checked={all} onChange={(event) => assign.setAll(event.target.checked)} />
}

/** «Asignar» en la fila: abre el mismo diálogo que la ficha, sin salir de la lista. */
export function OtAssignRowButton({ id, folio, card = false }: { id: string; folio: string; card?: boolean }) {
  const assign = React.useContext(AssignContext)
  if (!assign || !assign.assignable.some((row) => row.id === id)) return null
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      data-ot-assign=""
      aria-label={`Asignar ${folio}`}
      className={cn(card && "min-h-11 w-full")}
      onClick={(event) => assign.openOne(id, event.currentTarget)}
    >
      <UserPlus className="h-4 w-4 shrink-0" aria-hidden />
      Asignar
    </Button>
  )
}

// ── Lote ────────────────────────────────────────────────────────────────────

type BatchData = NonNullable<AssignWorkOrdersActionState["data"]>

/** «OT-1, OT-2 y OT-3»; con muchas, las primeras y «y N más». */
export function foliosText(folios: readonly string[], max = 4): string {
  if (folios.length <= 1) return folios[0] ?? ""
  if (folios.length > max) return `${folios.slice(0, max).join(", ")} y ${folios.length - max} más`
  return `${folios.slice(0, -1).join(", ")} y ${folios.at(-1)}`
}

const ordersText = (count: number) => (count === 1 ? "1 orden" : `${count} órdenes`)

export interface BatchOutcome {
  /** Ninguna falló. */
  done: boolean
  headline: string
  failed: Array<{ folio: string; message: string }>
}

/** Lo que dice el resultado de un lote: cuántas quedaron y, de las que no, cuál y por qué. */
export function batchOutcome(targets: ReadonlyArray<Pick<AssignableRow, "id" | "folio">>, data: BatchData, mechanicName: string): BatchOutcome {
  const folioOf = new Map(targets.map((target) => [target.id, target.folio]))
  const assigned = data.assigned.length
  const total = assigned + data.failed.length
  const failed = data.failed.map((failure) => ({ folio: folioOf.get(failure.workOrderId) ?? "Una orden", message: failure.message }))
  if (failed.length === 0) return { done: true, headline: `${assigned === 1 ? "1 orden asignada" : `${assigned} órdenes asignadas`} a ${mechanicName}.`, failed }
  if (assigned === 0) return { done: false, headline: `No se asignó ninguna de las ${ordersText(total)}.`, failed }
  return { done: false, headline: `Se asignaron ${assigned} de ${total} órdenes a ${mechanicName}. ${failed.length === 1 ? "Ésta sigue" : "Éstas siguen"} por asignar:`, failed }
}

/**
 * La barra del lote: abajo y fija mientras haya algo elegido, como la de líneas de notas de pedido. Sin diálogo de
 * confirmación (asignar no es destructivo: se puede reasignar). El resultado de un lote con fallas se queda en la barra
 * hasta cerrarlo, con cada OT que no quedó y su motivo; las que fallaron siguen elegidas para reintentar.
 */
export function OtAssignBulkBar() {
  const assign = React.useContext(AssignContext)
  if (!assign) return null
  const { outcome, setOutcome } = assign
  const count = assign.selected.size
  const tooMany = count > MAX_ASSIGN_BATCH
  const announce = outcome
    ? [outcome.headline, ...outcome.failed.map((failure) => `${failure.folio}: ${failure.message}`)].join(" ")
    : count > 0 ? `${ordersText(count)} ${count === 1 ? "elegida" : "elegidas"}` : ""

  return (
    <>
      {/* El aviso vive en un nodo que permanece montado: una región en vivo recién montada no se anuncia. */}
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
      {(count > 0 || outcome) && (
        <div
          role="region"
          aria-label="Acciones sobre las órdenes elegidas"
          className="sticky bottom-0 z-30 -mx-4 mt-2 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 shadow-[var(--shadow-lg)] md:-mx-8"
        >
          <div className="mx-auto flex max-w-440 flex-col gap-2">
            {outcome && <OutcomeBlock outcome={outcome} onDismiss={() => setOutcome(null)} />}
            {count > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-[var(--color-text)]">
                  <span className="font-mono font-semibold tabular-nums">{count}</span> {count === 1 ? "orden elegida" : "órdenes elegidas"}
                  {tooMany && <span className="ml-2 text-[var(--color-danger-ink)]">Elige hasta {MAX_ASSIGN_BATCH} por vez.</span>}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={assign.clear}>
                    <X size={14} aria-hidden />
                    Quitar selección
                  </Button>
                  <Button type="button" variant="primary" size="sm" onClick={assign.openMany} disabled={tooMany}>
                    <UserPlus className="h-4 w-4 shrink-0" aria-hidden />
                    Asignar a…
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}

function OutcomeBlock({ outcome, onDismiss }: { outcome: BatchOutcome; onDismiss: () => void }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="max-h-40 min-w-0 overflow-y-auto text-sm">
        <p className={outcome.done ? "font-medium text-[var(--color-text)]" : "font-medium text-[var(--color-danger-ink)]"}>{outcome.headline}</p>
        {outcome.failed.length > 0 && (
          <ul aria-label="Órdenes que no se asignaron" className="mt-1 flex flex-col gap-0.5 text-xs text-[var(--color-danger-ink)]">
            {outcome.failed.map((failure) => (
              <li key={failure.folio}><span className="font-mono font-semibold">{failure.folio}</span>: {failure.message}</li>
            ))}
          </ul>
        )}
      </div>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Cerrar el resultado" onClick={onDismiss}><X size={14} /></Button>
    </div>
  )
}

/**
 * «Asignar a…» con varias OT elegidas: un mecánico para todas. Cada OT pasa por la misma regla, auditoría y aviso que la
 * de a una (`assignWorkOrdersAction` → `assignWorkOrder` OT por OT). Lo enviado es lo elegido al abrir.
 */
function AssignManyDialog({
  open, onOpenChange, targets, mechanics, onOutcome, onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  targets: AssignableRow[]
  mechanics: MechanicOption[]
  /** Un lote con fallas deja su resultado en la barra. */
  onOutcome: (outcome: BatchOutcome) => void
  onDone: (assignedIds: string[]) => void
}) {
  const router = useRouter()
  const [frozen] = React.useState(targets)
  const [mechanicId, setMechanicId] = React.useState("")
  const op = useOperation()
  const worksites = [...new Map(frozen.map((target) => [target.worksiteId, { id: target.worksiteId, name: target.worksiteName }])).values()]
    .sort((a, b) => a.name.localeCompare(b.name, "es"))

  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!mechanicId) return
    const mechanicName = mechanics.find((mechanic) => mechanic.id === mechanicId)?.name ?? "el mecánico"
    op.run(
      () => assignWorkOrdersAction({
        assignedToUserId: mechanicId,
        workOrders: frozen.map((target) => ({ workOrderId: target.id, expectedVersion: target.version })),
      }),
      (result) => {
        const data = result.data as BatchData | undefined
        const outcome = data ? batchOutcome(frozen, data, mechanicName) : { done: true, headline: result.message ?? "Órdenes asignadas.", failed: [] }
        if (outcome.done) toast.success(outcome.headline)
        else onOutcome(outcome)
        onDone(data ? data.assigned.map((item) => item.workOrderId) : frozen.map((target) => target.id))
        onOpenChange(false)
        router.refresh()
      },
      (result) => {
        // Ninguna quedó: cada una con su motivo, dentro del diálogo.
        const data = result.data as BatchData | undefined
        if (data && data.failed.length > 0) {
          const outcome = batchOutcome(frozen, data, mechanicName)
          op.setMessage([outcome.headline, ...outcome.failed.map((failure) => `${failure.folio}: ${failure.message}`)].join(" "), "error")
          router.refresh()
        }
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!op.pending) onOpenChange(next) }}>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Asignar {ordersText(frozen.length)}</DialogTitle>
            <DialogDescription>{foliosText(frozen.map((target) => target.folio))}. Todas al mismo mecánico; le avisamos por la app.</DialogDescription>
          </DialogHeader>
          <MechanicPicker mechanics={mechanics} worksites={worksites} value={mechanicId} onChange={setMechanicId} disabled={op.pending} />
          <ErrorLine message={op.message} />
          <Footer pending={op.pending} onCancel={() => onOpenChange(false)} submitLabel={`Asignar ${ordersText(frozen.length)}`} disabled={!mechanicId} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
