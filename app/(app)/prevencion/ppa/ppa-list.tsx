"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import * as React from "react"
import Link from "next/link"
import { navTransition } from "@/lib/navigation/transition-types"
import { useRouter } from "next/navigation"
import { MagnifyingGlass } from "@phosphor-icons/react"
import { MetaBadge, StateBadge } from "@/components/states/state-badge"
import { Input } from "@/components/ui/input"
import {
  TableRoot, Table, TableHeader, TableBody, TableRow, TableHead, TableCell,
} from "@/components/ui/table"
import { EmptyState } from "@/components/ui/empty-state"
import { DateRangePicker } from "@/components/ui/date-range-picker"
import { WorksiteSelect } from "@/components/ui/worksite-select"
import { Pagination } from "@/components/ui/pagination"
import { cn, formatDateTime, countOf } from "@/lib/utils"
import type { PpaRow, PpaStats } from "@/lib/services/ppa"
import { tipoTrabajoLabel } from "@/lib/ppa/types"
import { listPpaAction, type PpaListClientFilters } from "./actions"
import { buildPpaDetailHref, buildPpaListFilters, buildPpaListHref, PPA_RESULTADO_DETENIDO, type PpaListFilterState } from "./list-filters"
import { ppaOccurredAt } from "@/lib/ppa/utils"
import { PPA_FLOW_STATE_PARAM, PPA_FLOW_TABS, ppaFlowCounts, ppaFlowState } from "./ppa-flow"

interface Props {
  initialRows: PpaRow[]
  total: number
  /** PPA con resultado «detenido» bajo los filtros actuales (contador del chip). */
  detenidos: number
  pageSize: number
  initialFilterState: PpaListFilterState
  initialPage: number
  worksiteOptions: { id: string; name: string }[]
  canReview: boolean
  stats?: PpaStats
}

interface PpaListState {
  rows: PpaRow[]
  total: number
  detenidos: number
  page: number
  filters: PpaListFilterState
  loadError: string | null
}

type PpaListAction =
  | { type: "sync"; rows: PpaRow[]; total: number; detenidos: number; page: number; filters: PpaListFilterState }
  | { type: "filters"; patch: Partial<PpaListFilterState> }
  | { type: "clearFilters" }
  | { type: "page"; page: number }
  | { type: "loaded"; rows: PpaRow[]; total: number; detenidos: number }
  | { type: "loadError"; message: string | null }

function createPpaListState({ initialRows, total, detenidos, initialPage, initialFilterState }: Pick<Props, "initialRows" | "total" | "detenidos" | "initialPage" | "initialFilterState">): PpaListState {
  return { rows: initialRows, total, detenidos, page: initialPage, filters: initialFilterState, loadError: null }
}

function ppaListReducer(state: PpaListState, action: PpaListAction): PpaListState {
  switch (action.type) {
    case "sync":
      return { rows: action.rows, total: action.total, detenidos: action.detenidos, page: action.page, filters: action.filters, loadError: null }
    case "filters":
      return { ...state, page: 1, filters: { ...state.filters, ...action.patch } }
    case "clearFilters":
      return { ...state, page: 1, filters: { estado: "", resultado: "", worksiteId: "", search: "", dateFrom: "", dateTo: "" } }
    case "page":
      return { ...state, page: action.page }
    case "loaded":
      return { ...state, rows: action.rows, total: action.total, detenidos: action.detenidos, loadError: null }
    case "loadError":
      return { ...state, loadError: action.message }
  }
}

export function PpaList({
  initialRows,
  total: initialTotal,
  detenidos: initialDetenidos,
  pageSize,
  initialFilterState,
  initialPage,
  worksiteOptions,
  stats,
}: Props) {
  useWorksiteFilterPresence(worksiteOptions.length > 1)
  const router = useRouter()
  const [state, dispatch] = React.useReducer(
    ppaListReducer,
    { initialRows, total: initialTotal, detenidos: initialDetenidos, initialPage, initialFilterState },
    createPpaListState,
  )
  const [pending, startTransition] = React.useTransition()
  const { rows, total, detenidos, page, filters: filterState, loadError } = state
  const { search, estado, resultado, worksiteId, dateFrom, dateTo } = filterState
  // El chip filtra por resultado y la pestaña por estado del flujo: son dos
  // dimensiones y se combinan (M17). Antes el chip escribía `estado=detenido`,
  // contaba otra cosa (`resultado`) y pisaba la pestaña.
  const soloDetenidos = resultado === PPA_RESULTADO_DETENIDO
  const flow = ppaFlowState(estado)
  const counts = ppaFlowCounts(stats)
  const filtersActive = !!(estado || resultado || worksiteId || search.trim() || dateFrom || dateTo)
  const firstRender = React.useRef(true)
  const latestRequestIdRef = React.useRef(0)
  const filters = React.useMemo<PpaListClientFilters>(
    () => buildPpaListFilters(filterState),
    [filterState],
  )
  React.useEffect(() => {
    firstRender.current = true
    dispatch({ type: "sync", rows: initialRows, total: initialTotal, detenidos: initialDetenidos, page: initialPage, filters: initialFilterState })
  }, [initialRows, initialTotal, initialDetenidos, initialPage, initialFilterState])
  React.useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return }
    const requestId = ++latestRequestIdRef.current
    const handle = setTimeout(() => {
      router.replace(buildPpaListHref(filterState, page))
      dispatch({ type: "loadError", message: null })
      startTransition(async () => {
        const res = await listPpaAction(filters, pageSize, (page - 1) * pageSize)
        if (latestRequestIdRef.current !== requestId) return
        if (res.ok && res.data) {
          dispatch({ type: "loaded", rows: res.data.rows, total: res.data.total, detenidos: res.data.detenidos })
        } else {
          dispatch({ type: "loadError", message: res.message ?? "No fue posible actualizar la lista de PPA." })
        }
      })
    }, 250)
    return () => clearTimeout(handle)
  }, [filters, page, pageSize, router, filterState])
  function onFilterChange(patch: Partial<PpaListFilterState>) {
    dispatch({ type: "filters", patch })
  }
  function clearFilters() {
    dispatch({ type: "clearFilters" })
  }
  return (
    <div className="flex flex-col gap-3">
      {/* Tira de estados del flujo. `overflow-x-auto` como `TabsList`: a 320 px
          cinco pestañas con contador se salían del pozo del shell. */}
      <div className="flex max-w-full items-end gap-0 overflow-x-auto border-b border-[var(--color-border)]">
        {PPA_FLOW_TABS.map((tab) => {
          const active = flow === tab.value
          const count = counts[tab.value]
          return (
            <button
              key={tab.value}
              type="button"
              title={tab.title}
              onClick={() => onFilterChange({ estado: PPA_FLOW_STATE_PARAM[tab.value] ?? "" })}
              className={cn(
                "-mb-px shrink-0 whitespace-nowrap px-3.5 pb-2.5 pt-1 text-sm font-medium",
                "border-b-2 transition-[color,border-color] duration-[var(--duration-fast)] ease-[var(--ease-out)]",
                active
                  ? "border-[var(--color-text)] text-[var(--color-text)]"
                  : "border-transparent text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:border-[var(--color-border-strong)]",
              )}
              aria-pressed={active}
            >
              {tab.label}
              {count !== null && (
                <span className={cn(
                  "ml-1.5 font-mono text-xs tabular-nums",
                  active ? "opacity-80" : "text-[var(--color-text-faint)]",
                )}>
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Filtros detallados. «Sólo trabajos detenidos» es un resultado, no un
          estado del flujo: vive acá para no mezclar las dos dimensiones. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex items-center">
          <MagnifyingGlass
            size={14}
            className="pointer-events-none absolute left-2.5 shrink-0 text-[var(--color-text-subtle)]"
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => onFilterChange({ search: e.target.value })}
            placeholder="Buscar por trabajador o tarea..."
            aria-label="Buscar"
            className="h-8 w-48 pl-8 text-xs sm:w-64"
          />
        </div>

        {worksiteOptions.length > 1 && (
          <WorksiteSelect
            worksites={worksiteOptions}
            value={worksiteId}
            onChange={(val) => onFilterChange({ worksiteId: val })}
            triggerClassName="w-44 h-8 text-xs"
          />
        )}

        {(soloDetenidos || detenidos > 0 || (stats?.detenidos ?? 0) > 0) && (
          <button
            type="button"
            onClick={() => onFilterChange({ resultado: soloDetenidos ? "" : PPA_RESULTADO_DETENIDO })}
            aria-pressed={soloDetenidos}
            className={cn(
              "inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-full)] border px-2.5 text-xs font-medium sm:min-h-[34px]",
              soloDetenidos
                ? "border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] text-[var(--color-danger-ink)]"
                : "border-[var(--color-border-control)] bg-[var(--color-surface)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]",
            )}
          >
            Sólo trabajos detenidos
            <span className="font-mono tabular-nums">{detenidos}</span>
          </button>
        )}

        <DateRangePicker
          fromValue={dateFrom}
          toValue={dateTo}
          onFromChange={(iso) => onFilterChange({ dateFrom: iso })}
          onToChange={(iso) => onFilterChange({ dateTo: iso })}
          // Bajo `sm` las dos fechas reparten el ancho en dos columnas: con
          // 9.5rem fijos cada una sumaban 312 px y a 320 px se salían del pozo.
          // `sm:h-8` y no `h-8`: en el teléfono conservan los 44 px del
          // `DatePicker` como objetivo táctil.
          className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center"
          pickerClassName="w-full sm:w-[9.5rem] sm:h-8 text-xs"
        />

        {filtersActive && (
          <button
            type="button"
            onClick={clearFilters}
            className="text-xs font-medium text-[var(--color-primary)] underline-offset-2 hover:underline"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      {pending && <p role="status" aria-live="polite" className="text-xs text-[var(--color-text-subtle)]">Actualizando resultados…</p>}
      {loadError && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{loadError}</p>}

      {rows.length === 0 ? (
        filtersActive ? (
          <EmptyState
            title="Sin coincidencias"
            description="Ningún PPA coincide con los filtros aplicados."
            action={
              <button
                type="button"
                onClick={clearFilters}
                className="text-sm font-medium text-[var(--color-primary)] hover:underline"
              >
                Limpiar filtros
              </button>
            }
          />
        ) : (
          <EmptyState
            title="Aún no hay PPA registrados"
            description="Comparte el enlace o QR del formulario con tu equipo en terreno para empezar a recibir evaluaciones."
            tone="neutral"
          />
        )
      ) : (
        <>
          {/* Tabla (md+). Una sola columna «Estado»: el resultado sólo se marca
              cuando es «Detenido» (lo anómalo), y el detalle se abre desde la
              identidad (el nombre) en vez de repetir seis enlaces al mismo
              destino (TB2/TB4, UIUX-113). La fila no lleva `cursor-pointer` ni
              un hover de acción: sólo el nombre es enlace y el aspecto no debe
              prometer más que eso. */}
          <TableRoot className={cn("hidden md:block", pending && "opacity-60 transition-opacity duration-[var(--duration-default)] ease-[var(--ease-out)]")}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Trabajador</TableHead>
                  <TableHead>Faena</TableHead>
                  <TableHead>Tarea</TableHead>
                  <TableHead>Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => {
                  const href = buildPpaDetailHref(r.id, filterState, page)
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="text-sm tabular-nums">{formatDateTime(ppaOccurredAt(r))}</TableCell>
                      <TableCell>
                        <Link href={href} transitionTypes={navTransition("avanzar")} className="block font-medium text-[var(--color-text)] hover:underline">
                          {r.workerName || "Sin nombre"}
                        </Link>
                        {r.manualIdentificacion && <MetaBadge meta={{ label: "Manual", variant: "warning" }} className="mt-1" />}
                      </TableCell>
                      <TableCell className="text-sm">{r.worksiteName ?? "—"}</TableCell>
                      <TableCell className="text-sm">{tipoTrabajoLabel(r.tipoTrabajo)}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StateBadge state={r.estado} entity="ppa" size="sm" />
                          {r.resultado === "detenido" && (
                            <MetaBadge meta={{ label: "Trabajo detenido", variant: "danger" }} size="sm" />
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            <Pagination page={page} total={total} perPage={pageSize} onPage={(nextPage) => dispatch({ type: "page", page: nextPage })} />
          </TableRoot>

          {/* Cards (mobile) */}
          <div className={cn("flex flex-col gap-2 md:hidden", pending && "opacity-60 transition-opacity duration-[var(--duration-default)] ease-[var(--ease-out)]")}>
            {rows.map((r) => (
              <Link
                key={r.id}
                href={buildPpaDetailHref(r.id, filterState, page)} transitionTypes={navTransition("avanzar")}
                data-pressable
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-1)] p-3 transition-colors duration-[var(--duration-fast)] hover:bg-[var(--color-primary-tint)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">
                    {r.workerName}
                    {r.manualIdentificacion && (
                      <MetaBadge meta={{ label: "Manual", variant: "warning" }} className="ml-2" />
                    )}
                  </span>
                  <StateBadge state={r.estado} entity="ppa" size="sm" />
                </div>
                <p className="mt-1 text-sm text-[var(--color-text-muted)]">
                  {tipoTrabajoLabel(r.tipoTrabajo)} · {r.worksiteName ?? "—"}
                </p>
                <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">{formatDateTime(ppaOccurredAt(r))}</p>
                {r.resultado === "detenido" && (
                  <MetaBadge meta={{ label: "Trabajo detenido", variant: "danger" }} size="sm" className="mt-1.5" />
                )}
              </Link>
            ))}
            <Pagination page={page} total={total} perPage={pageSize} onPage={(nextPage) => dispatch({ type: "page", page: nextPage })} />
          </div>
        </>
      )}
      {rows.length > 0 && (
        <p className="text-xs text-[var(--color-text-subtle)]">
          {countOf(total, "PPA", "PPA")} en la vista actual
          {soloDetenidos ? " · sólo trabajos detenidos" : ""}
        </p>
      )}
    </div>
  )
}
