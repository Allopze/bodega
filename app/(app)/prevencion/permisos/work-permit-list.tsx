"use client"

import * as React from "react"
import Link from "next/link"
import { navTransition } from "@/lib/navigation/transition-types"
import { useRouter } from "next/navigation"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { RowActions } from "@/components/ui/row-actions"
import { Textarea } from "@/components/ui/textarea"
import { OperationMessage } from "@/components/prevention/operation-message"
import { useOperation } from "@/lib/hooks/use-operation"
import { transitionWorkPermitAction } from "./actions"
import { FilterToolbar, type ActiveFilterChip } from "@/components/ui/filter-toolbar"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { TableCell, TableRow } from "@/components/ui/table"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { PERMIT_STATUS_LABELS, permitStatusMeta, stopWorkDescription } from "@/lib/prevention/permits"
import { permitNeedsAttention } from "@/lib/prevention/permit-list-filters"
import { cn, formatDateTime } from "@/lib/utils"
import { NewPermitDialog, PermitTypeDialog, type PtsOptionItem } from "./permit-dialogs"

interface PermitTypeItem {
  id: string
  code: string
  name: string
  requiresIsolation: boolean
  requiresMeasurement: boolean
  requiresJsa: boolean
  requiresCrewAcknowledgement: boolean
  maxDurationHours: number
  category?: string
  minimumControls?: string[]
}

interface WorkerOption {
  id: string
  name: string
  position: string | null
  worksiteId: string
}

type PermitItem = {
  id: string
  code: string
  /** Código aleatorio previo a la serie PT-AAAA-NNNN: el buscador también lo encuentra. */
  legacyCode: string | null
  status: string
  taskDescription: string
  location: string
  plannedStartAt: string
  plannedEndAt: string
  extendedUntilAt: string | null
  suspensionReason: string | null
  /** Versión del permiso, para la transición «Detener trabajo» desde la lista. */
  version: number
  worksiteId: string
  worksiteName: string
  typeName: string
  crewCount: number
  acknowledgedCount: number
  openIsolationCount: number
}

interface Props {
  permits: PermitItem[]
  canManage: boolean
  canRequest: boolean
  /** `prevention:permits:suspend`: ofrece «Detener trabajo» en las tarjetas de un permiso activo. */
  canSuspend?: boolean
  /** `prevention:permits:activate`: quien reanuda un permiso detenido. Cambia lo que dice el diálogo de detener (F83). */
  canActivate?: boolean
  types: PermitTypeItem[]
  worksites: { id: string; name: string }[]
  workers: WorkerOption[]
  supervisors: { id: string; name: string; worksiteIds: string[] }[]
  currentUserId: string
  ptsOptions?: PtsOptionItem[]
}

/**
 * Columnas. LOTO no es una columna: en 95 % de las filas valía «—» (TB2,
 * UIUX-114). Cuando hay energías bloqueadas sin retirar, la insignia aparece en
 * la celda de estado, que es donde se mira si el permiso está en regla.
 */
const COLUMNS = [
  { key: "code", label: "Código / tarea", sortable: true },
  { key: "typeName", label: "Tipo", sortable: true },
  { key: "worksiteName", label: "Faena / lugar", sortable: true },
  { key: "status", label: "Estado", sortable: true },
  { key: "plannedStartAt", label: "Ventana", sortable: true },
  { key: "acknowledgedCount", label: "Acuses", sortable: true, numeric: true },
]

const ATTENTION_VIEW = "atencion"

export function WorkPermitList({ permits, canManage, canRequest, canSuspend = false, canActivate = false, types, worksites, workers, supervisors, currentUserId, ptsOptions = [] }: Props) {
  const router = useRouter()
  const [stopping, setStopping] = React.useState<PermitItem | null>(null)
  const { getFilter, setFilters, clearFilters: clearUrlFilters } = useUrlFilters()
  const status = getFilter("status") || "all"
  const worksite = getFilter("worksite") || "all"
  const vista = getFilter("vista") || ""
  const soloAtencion = vista === ATTENTION_VIEW
  const permitWorksites = React.useMemo(() => {
    const map = new Map(permits.map((item) => [item.worksiteId, item.worksiteName]))
    return [...map].map(([id, name]) => ({ id, name }))
  }, [permits])
  const scopedByWorksite = worksite === "all" ? permits : permits.filter((item) => item.worksiteId === worksite)
  const attentionCount = scopedByWorksite.filter(permitNeedsAttention).length
  const filtered = scopedByWorksite.filter((item) => {
    if (status !== "all" && item.status !== status) return false
    if (soloAtencion && !permitNeedsAttention(item)) return false
    return true
  })
  const rows = filtered

  // Una dimensión, una representación (A5): el estado se elige aquí y en ningún
  // otro control de la pantalla. Antes había cuatro tiles por estado y además un
  // `Select` con los mismos estados (UIUX-114).
  const statusTabs = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of scopedByWorksite) counts.set(item.status, (counts.get(item.status) ?? 0) + 1)
    const present = Object.keys(PERMIT_STATUS_LABELS).filter((value) => (counts.get(value) ?? 0) > 0 || value === status)
    return [
      { value: "all", label: "Todos", count: scopedByWorksite.length },
      ...present.map((value) => ({ value, label: PERMIT_STATUS_LABELS[value as keyof typeof PERMIT_STATUS_LABELS], count: counts.get(value) ?? 0 })),
    ]
  }, [scopedByWorksite, status])
  const STATUS_LABELS = PERMIT_STATUS_LABELS as Record<string, string>
  // `inBar`: el estado y la faena se leen en sus controles de la barra.
  const activeChips: ActiveFilterChip[] = []
  if (soloAtencion) activeChips.push({
    key: "vista",
    label: "Vista",
    value: ATTENTION_VIEW,
    displayValue: "Requiere tu atención",
  })
  if (status !== "all") activeChips.push({ key: "status", label: "Estado", value: status, displayValue: STATUS_LABELS[status] ?? status, inBar: true })
  if (worksite !== "all") {
    const ws = permitWorksites.find((w) => w.id === worksite)
    if (ws) activeChips.push({ key: "worksite", label: "Faena", value: worksite, displayValue: ws.name, inBar: true })
  }
  function handleRemoveChip(key: string) {
    setFilters({ [key]: null })
  }
  return (
    <div className="space-y-4">
      <div className="flex max-w-full items-end gap-0 overflow-x-auto border-b border-[var(--color-border)]" role="group" aria-label="Filtrar por estado del permiso">
        <button
          type="button"
          onClick={() => setFilters({ vista: soloAtencion ? null : ATTENTION_VIEW })}
          aria-pressed={soloAtencion}
          className={cn(
            "-mb-px shrink-0 whitespace-nowrap px-3.5 pb-2.5 pt-1 text-sm font-medium",
            "border-b-2 transition-[color,border-color] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
            soloAtencion
              ? "border-[var(--color-signal)] text-[var(--color-signal-ink)]"
              : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:border-[var(--color-border-strong)]",
          )}
        >
          Requiere tu atención
          <span className={cn("ml-1.5 font-mono text-xs tabular-nums", soloAtencion ? "opacity-80" : "text-[var(--color-text-faint)]")}>{attentionCount}</span>
        </button>
        {statusTabs.map((tab) => {
          const active = status === tab.value
          return (
            <button
              key={tab.value}
              type="button"
              onClick={() => setFilters({ status: tab.value === "all" ? null : tab.value })}
              aria-pressed={active}
              className={cn(
                "-mb-px shrink-0 whitespace-nowrap px-3.5 pb-2.5 pt-1 text-sm font-medium",
                "border-b-2 transition-[color,border-color] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
                active
                  ? "border-[var(--color-text)] text-[var(--color-text)]"
                  : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:border-[var(--color-border-strong)]",
              )}
            >
              {tab.label}
              <span className={cn("ml-1.5 font-mono text-xs tabular-nums", active ? "opacity-80" : "text-[var(--color-text-faint)]")}>{tab.count}</span>
            </button>
          )
        })}
      </div>

      <FilterToolbar
        activeChips={activeChips}
        onRemoveChip={handleRemoveChip}
        onClearAll={clearUrlFilters}
        hasActiveFilters={status !== "all" || worksite !== "all" || soloAtencion}
      >
        <Select value={worksite} onValueChange={(value) => setFilters({ worksite: value === "all" ? null : value })}>
          <SelectTrigger className="w-52" aria-label="Faena"><SelectValue placeholder="Faena" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las faenas</SelectItem>
            {permitWorksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </FilterToolbar>

      <DataTable
        caption="Permisos de trabajo"
        columns={COLUMNS}
        rows={rows}
        searchKeys={["code", "legacyCode", "typeName", "taskDescription", "location", "worksiteName"]}
        emptyTitle={permits.length === 0 ? "Aún no hay permisos de trabajo" : "No hay permisos con estos filtros"}
        emptyDescription={permits.length === 0 ? "Un permiso autoriza una tarea crítica sólo cuando su AST está escrito, los controles verificados, las energías aisladas y toda la cuadrilla habilitada." : "Ajusta los filtros o el texto del buscador superior."}
        emptyAction={permits.length > 0 ? <Button type="button" variant="secondary" onClick={() => clearUrlFilters()}>Ver todos</Button> : canRequest && types.length > 0 && worksites.length > 0 ? <NewPermitDialog types={types} worksites={worksites} workers={workers} supervisors={supervisors} currentUserId={currentUserId} ptsOptions={ptsOptions} /> : canManage ? <PermitTypeDialog /> : undefined}
        renderMobileCard={(item) => {
          return (
            <ResponsiveDataListCard
              title={<Link href={`/prevencion/permisos/${item.id}`} transitionTypes={navTransition("avanzar")} className="font-mono hover:underline">{item.code}</Link>}
              description={item.taskDescription}
              actions={(
                <RowActions
                  label={`permiso ${item.code}`}
                  actions={[
                    { label: "Abrir permiso", onSelect: () => router.push(`/prevencion/permisos/${item.id}`, { transitionTypes: navTransition("avanzar") }) },
                    { label: "Detener trabajo", tone: "danger", hidden: !(canSuspend && item.status === "active"), onSelect: () => setStopping(item) },
                  ]}
                />
              )}
              status={
                <span className="flex flex-wrap items-center gap-1.5">
                  <MetaBadge meta={permitStatusMeta(item)} />
                  {item.openIsolationCount > 0 && <MetaBadge meta={{ label: "LOTO abierto", variant: "warning" }} />}
                </span>
              }
            >
              <ResponsiveDataListField label="Tipo">{item.typeName}</ResponsiveDataListField>
              <ResponsiveDataListField label="Faena / lugar">{item.worksiteName} · {item.location}</ResponsiveDataListField>
              <ResponsiveDataListField label="Ventana">
                {formatDateTime(item.plannedStartAt)} hasta {formatDateTime(item.extendedUntilAt ?? item.plannedEndAt)}
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Acuses de la cuadrilla (leyeron el AST)">
                <span className="font-mono tabular-nums text-[var(--color-text)]">{item.acknowledgedCount} / {item.crewCount}</span>
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        }}
        renderRow={(item) => {
          return (
            <TableRow key={item.id}>
              <TableCell>
                <Link href={`/prevencion/permisos/${item.id}`} transitionTypes={navTransition("avanzar")} className="hover:underline">
                  <span className="font-mono text-xs">{item.code}</span>
                  <span className="block max-w-sm text-sm font-medium">{item.taskDescription}</span>
                </Link>
              </TableCell>
              <TableCell className="text-sm">{item.typeName}</TableCell>
              <TableCell className="text-sm">
                {item.worksiteName}
                <span className="block text-xs text-[var(--color-text-subtle)]">{item.location}</span>
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1.5">
                  <MetaBadge meta={permitStatusMeta(item)} />
                  {item.openIsolationCount > 0 && <MetaBadge meta={{ label: "LOTO abierto", variant: "warning" }} />}
                </div>
                {item.suspensionReason && (
                  <span className="mt-1 block max-w-xs text-xs text-[var(--color-text-subtle)]">{item.suspensionReason}</span>
                )}
              </TableCell>
              <TableCell className="text-sm tabular-nums">
                {formatDateTime(item.plannedStartAt)}
                <span className="block text-xs text-[var(--color-text-subtle)]">
                  hasta {formatDateTime(item.extendedUntilAt ?? item.plannedEndAt)}
                  {item.extendedUntilAt && " (extendido)"}
                </span>
              </TableCell>
              <TableCell className="text-right font-mono text-sm tabular-nums">
                {item.acknowledgedCount} / {item.crewCount}
              </TableCell>
            </TableRow>
          )
        }}
      />
      <StopWorkDialog permit={stopping} canActivate={canActivate} onClose={() => setStopping(null)} onDone={() => router.refresh()} />
    </div>
  )
}

/** «Detener trabajo»: la transición `suspended` con su motivo, sin salir de la lista (CTL-24). */
function StopWorkDialog({ permit, canActivate, onClose, onDone }: { permit: PermitItem | null; canActivate: boolean; onClose: () => void; onDone: () => void }) {
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!permit) return
    const form = new FormData(event.currentTarget)
    operation.run(() => transitionWorkPermitAction({
      permitId: permit.id,
      toStatus: "suspended",
      reason: form.get("reason"),
      expectedVersion: permit.version,
    }), () => { onClose(); onDone() })
  }
  return (
    <Dialog open={permit !== null} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Detener trabajo · {permit?.code}</DialogTitle>
            <DialogDescription>{stopWorkDescription(canActivate)}</DialogDescription>
          </DialogHeader>
          <Field label="Motivo" hint="Mínimo 10 caracteres.">
            <Textarea name="reason" required minLength={10} maxLength={3000} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" variant="destructive" className="min-h-11 sm:min-h-0" disabled={operation.pending}>Detener trabajo</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}