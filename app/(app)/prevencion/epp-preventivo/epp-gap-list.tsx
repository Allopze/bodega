"use client"

import * as React from "react"
import { countOf, formatDate, todayInChile } from "@/lib/utils"
import Link from "next/link"
import { HardHat } from "@phosphor-icons/react"
import { useSafeShellHeader } from "@/components/layout/header-context"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Pagination } from "@/components/ui/pagination"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { useOperation } from "@/lib/hooks/use-operation"
import { OperationMessage } from "@/components/prevention/operation-message"
import { EmptyState } from "@/components/ui/empty-state"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import {
  EPP_CAPA_SUGGESTED_DAYS,
  EPP_ENFORCEMENT_LABELS,
  EPP_GAP_GROUPING_LABELS,
  EPP_GAP_TYPE_LABELS,
  eppEnforcementLabel,
  paginateEppGaps,
  suggestedEppCapaDate,
  type EppCoverageGap,
  type EppGapGrouping,
} from "@/lib/prevention/epp"
import { escalateBlockingEppGapsAction } from "./actions"

const ENFORCEMENT_LABELS: Record<string, string> = EPP_ENFORCEMENT_LABELS

/** Filas por página: la brecha de una dotación completa pasa de mil filas. */
export const GAP_PAGE_SIZE = 25

interface Props {
  gaps: EppCoverageGap[]
  canEscalate: boolean
}

/**
 * PER-21: qué hace «Escalar» dicho antes de confirmar, con un plazo sugerido que
 * se puede cambiar. El plazo NO es un plazo legal: es una sugerencia de la
 * plataforma [BP].
 */
function EscalateDialog({ open, onOpenChange, count }: { open: boolean; onOpenChange: (open: boolean) => void; count: number }) {
  const today = todayInChile()
  const suggested = suggestedEppCapaDate(today)
  const [targetDate, setTargetDate] = React.useState(suggested)
  const operation = useOperation()

  function confirm() {
    operation.run(() => escalateBlockingEppGapsAction({ targetDate }), () => onOpenChange(false))
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) setTargetDate(suggested); onOpenChange(value) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Escalar brechas a acciones correctivas</DialogTitle>
          <DialogDescription>
            Abre una acción correctiva (CAPA) por persona y tipo de EPP para {countOf(count, "brecha que exige regularizar", "brechas que exigen regularizar")}.
            Cada acción pide entregar el EPP con acuse. Escalar no entrega el EPP ni cierra la brecha, y las brechas que ya tienen una acción abierta no se duplican.
          </DialogDescription>
        </DialogHeader>
        <Field
          label="Plazo de las acciones"
          hint={`Sugerencia de la plataforma: ${EPP_CAPA_SUGGESTED_DAYS} días desde hoy (${formatDate(suggested)}) [BP]. No es un plazo legal: cámbialo si el riesgo lo pide.`}
        >
          <DatePicker value={targetDate} onChange={setTargetDate} min={today} ariaLabel="Plazo de las acciones correctivas" />
        </Field>
        <OperationMessage operation={operation} />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button type="button" variant="destructive" disabled={operation.pending || !targetDate} onClick={confirm}>Escalar a CAPA</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function GapGroupHeader({ label, count, grouping }: { label: string; count: number; grouping: EppGapGrouping }) {
  return (
    <>
      <span className="text-sm font-semibold text-[var(--color-text)]">{grouping === "position" ? `Cargo: ${label}` : label}</span>
      <span className="ml-2 text-xs text-[var(--color-text-subtle)]">{countOf(count, "brecha", "brechas")}</span>
    </>
  )
}

export function EppGapList({ gaps, canEscalate }: Props) {
  const { searchQuery } = useSafeShellHeader()
  // Filtros client-side en la URL (shareables + sobreviven refresh) vía useUrlFilters.
  const { getFilter, setFilters, clearFilters: clearUrlFilters } = useUrlFilters()
  const enforcement = getFilter("exigibilidad") || "all"
  const gapType = getFilter("tipo") || "all"
  const rawGrouping = getFilter("agrupar")
  const grouping: EppGapGrouping = rawGrouping === "position" || rawGrouping === "none" ? rawGrouping : "worksite"
  const [confirmOpen, setConfirmOpen] = React.useState(false)

  const query = searchQuery.trim().toLocaleLowerCase("es-CL")
  const filtered = gaps.filter((gap) => {
    if (enforcement !== "all" && gap.enforcement !== enforcement) return false
    if (gapType !== "all" && gap.gapType !== gapType) return false
    if (!query) return true
    return `${gap.workerName} ${gap.eppTypeLabel} ${gap.position ?? ""} ${gap.worksiteName}`.toLocaleLowerCase("es-CL").includes(query)
  })

  // La página vuelve a la primera al cambiar cualquier filtro, sin efecto: la
  // página guardada sólo vale mientras la firma de los filtros sea la misma.
  const filterSignature = `${enforcement}|${gapType}|${grouping}|${query}`
  const [pageState, setPageState] = React.useState({ signature: filterSignature, page: 1 })
  const requestedPage = pageState.signature === filterSignature ? pageState.page : 1
  const view = paginateEppGaps(filtered, { grouping, page: requestedPage, pageSize: GAP_PAGE_SIZE })

  const blockingCount = gaps.filter((gap) => gap.enforcement === "blocking").length

  const GAP_TYPE_LABELS = EPP_GAP_TYPE_LABELS as Record<string, string>
  // Los dos filtros tienen su select a la vista: sus chips no se repiten bajo la barra (`inBar`), pero siguen contando
  // para «Limpiar filtros».
  const activeChips: ActiveFilterChip[] = []
  if (enforcement !== "all") activeChips.push({ key: "exigibilidad", label: "Exigibilidad", value: enforcement, displayValue: ENFORCEMENT_LABELS[enforcement] ?? enforcement, inBar: true })
  if (gapType !== "all") activeChips.push({ key: "tipo", label: "Tipo", value: gapType, displayValue: GAP_TYPE_LABELS[gapType] ?? gapType, inBar: true })
  function handleRemoveChip(key: string) {
    setFilters({ [key]: null })
  }
  function clearFilters() {
    clearUrlFilters()
  }

  return (
    <div className="space-y-4">
      {blockingCount > 0 && (
        <Callout tone="danger" title={countOf(blockingCount, "brecha que exige regularizar", "brechas que exigen regularizar")}>
          <p className="text-xs">
            Estas personas no tienen vigente el EPP que exige su cargo o faena: hay que entregarlo o regularizar el registro.
            La plataforma no impide asignarles tareas; escalar abre una acción correctiva por persona y tipo de EPP con un plazo, y no cierra la brecha por sí mismo.
          </p>
          {canEscalate && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="destructive" className="max-sm:min-h-11" onClick={() => setConfirmOpen(true)}>
                Escalar brechas a CAPA
              </Button>
              <Button size="sm" variant="secondary" className="max-sm:min-h-11" asChild>
                <Link href="/solicitudes/nueva?reposicion=1">Crear solicitud de reposición</Link>
              </Button>
            </div>
          )}
          <EscalateDialog open={confirmOpen} onOpenChange={setConfirmOpen} count={blockingCount} />
        </Callout>
      )}

      <ListingToolbar
        activeChips={activeChips}
        onRemoveChip={handleRemoveChip}
        onClearAll={clearUrlFilters}
        hasActiveFilters={enforcement !== "all" || gapType !== "all"}
      >
        <Select value={enforcement} onValueChange={(value) => setFilters({ exigibilidad: value === "all" ? null : value })}>
          <SelectTrigger className="w-52" aria-label="Exigibilidad"><SelectValue placeholder="Exigibilidad" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Toda exigibilidad</SelectItem>
            <SelectItem value="blocking">{EPP_ENFORCEMENT_LABELS.blocking}</SelectItem>
            <SelectItem value="warning">{EPP_ENFORCEMENT_LABELS.warning}</SelectItem>
          </SelectContent>
        </Select>
        <Select value={gapType} onValueChange={(value) => setFilters({ tipo: value === "all" ? null : value })}>
          <SelectTrigger className="w-52" aria-label="Tipo de brecha"><SelectValue placeholder="Tipo de brecha" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todo tipo</SelectItem>
            {Object.entries(EPP_GAP_TYPE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <SegmentedControl
          ariaLabel="Agrupar las brechas"
          variant="segmented"
          items={(Object.keys(EPP_GAP_GROUPING_LABELS) as EppGapGrouping[]).map((key) => ({
            key,
            label: EPP_GAP_GROUPING_LABELS[key],
            active: grouping === key,
            onClick: () => setFilters({ agrupar: key === "worksite" ? null : key }),
          }))}
        />
      </ListingToolbar>

      {view.total === 0 ? (
        <EmptyState
          icon={<HardHat size={20} />}
          title={gaps.length === 0 ? "Sin brechas de cobertura de EPP" : "No hay brechas con estos filtros"}
          description={gaps.length === 0
            ? "Toda la dotación activa alcanzada por un requisito vigente tiene el EPP entregado y vigente. Si esperabas ver brechas, revisa que existan requisitos declarados, y que la persona tenga su cargo del catálogo (una persona sin cargo sólo recibe los requisitos de su faena y generales)."
            : "Ajusta los filtros o el texto del buscador superior."}
          action={gaps.length === 0
            ? undefined
            : <Button type="button" variant="secondary" onClick={clearFilters}>Ver todas</Button>}
        />
      ) : (
        <>
          <p className="text-xs text-[var(--color-text-subtle)]">
            {countOf(view.total, "brecha", "brechas")}
            {grouping !== "none" && ` en ${countOf(view.groupCount, grouping === "worksite" ? "faena" : "cargo", grouping === "worksite" ? "faenas" : "cargos")}`}
          </p>
          <TableRoot className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Persona trabajadora</TableHead>
                  <TableHead>EPP exigido</TableHead>
                  <TableHead>Tipo de brecha</TableHead>
                  <TableHead>Exigibilidad</TableHead>
                  <TableHead>Última entrega</TableHead>
                  <TableHead>Fundamento</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.rows.map(({ gap, groupStart }) => (
                  <React.Fragment key={`${gap.workerId}-${gap.requirementId}`}>
                    {groupStart && (
                      <TableRow className="bg-[var(--color-surface-2)]">
                        <TableCell colSpan={6}><GapGroupHeader label={groupStart.label} count={groupStart.count} grouping={grouping} /></TableCell>
                      </TableRow>
                    )}
                    <TableRow>
                      <TableCell>
                        <Link href={`/prevencion/trabajador/${gap.workerId}`} className="text-sm font-medium underline-offset-2 hover:underline">
                          {gap.workerName}
                        </Link>
                        <span className="block text-xs text-[var(--color-text-subtle)]">{gap.position ?? "Sin cargo"}{grouping === "position" ? ` · ${gap.worksiteName}` : ""}</span>
                      </TableCell>
                      <TableCell className="text-sm">{gap.eppTypeLabel}</TableCell>
                      <TableCell className="text-sm">{EPP_GAP_TYPE_LABELS[gap.gapType]}</TableCell>
                      <TableCell>
                        <MetaBadge meta={{ label: eppEnforcementLabel(gap.enforcement), variant: gap.enforcement === "blocking" ? "danger" : "warning" }} />
                      </TableCell>
                      <TableCell className="text-sm tabular-nums">{gap.lastDeliveredAt ? formatDate(gap.lastDeliveredAt) : "Nunca entregado"}</TableCell>
                      <TableCell className="max-w-md text-xs text-[var(--color-text-subtle)]">{gap.reason}</TableCell>
                    </TableRow>
                  </React.Fragment>
                ))}
              </TableBody>
            </Table>
          </TableRoot>

          {/* En terreno la brecha se revisa desde el teléfono: una tarjeta por
              persona y EPP, con los mismos datos que la fila de escritorio. */}
          <div className="space-y-2 md:hidden">
            {view.rows.map(({ gap, groupStart }) => (
              <React.Fragment key={`${gap.workerId}-${gap.requirementId}`}>
                {groupStart && <h3 className="pt-2"><GapGroupHeader label={groupStart.label} count={groupStart.count} grouping={grouping} /></h3>}
                <ul>
                  <li className="rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={`/prevencion/trabajador/${gap.workerId}`} className="-my-1 flex min-h-11 items-center break-words text-sm font-medium text-[var(--color-primary-ink)] hover:underline">
                          {gap.workerName}
                        </Link>
                        <span className="block text-xs text-[var(--color-text-subtle)]">{gap.position ?? "Sin cargo"}</span>
                      </div>
                      <MetaBadge meta={{ label: eppEnforcementLabel(gap.enforcement), variant: gap.enforcement === "blocking" ? "danger" : "warning" }} />
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                      <div>
                        <dt className="text-[var(--color-text-subtle)]">EPP exigido</dt>
                        <dd className="text-[var(--color-text-muted)]">{gap.eppTypeLabel}</dd>
                      </div>
                      <div>
                        <dt className="text-[var(--color-text-subtle)]">Tipo de brecha</dt>
                        <dd className="text-[var(--color-text-muted)]">{EPP_GAP_TYPE_LABELS[gap.gapType]}</dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-[var(--color-text-subtle)]">Última entrega</dt>
                        <dd className="tabular-nums text-[var(--color-text-muted)]">{gap.lastDeliveredAt ? formatDate(gap.lastDeliveredAt) : "Nunca entregado"}</dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-[var(--color-text-subtle)]">Fundamento</dt>
                        <dd className="text-[var(--color-text-muted)]">{gap.reason}</dd>
                      </div>
                    </dl>
                  </li>
                </ul>
              </React.Fragment>
            ))}
          </div>
          <Pagination
            page={view.page}
            total={view.total}
            perPage={GAP_PAGE_SIZE}
            onPage={(page) => setPageState({ signature: filterSignature, page })}
          />
        </>
      )}
    </div>
  )
}
