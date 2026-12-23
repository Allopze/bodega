"use client"

import * as React from "react"
import Link from "next/link"
import { CaretDown, CaretUp, CaretUpDown } from "@phosphor-icons/react"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { Tooltip } from "@/components/ui/tooltip"
import { MANT_GPS_SOURCE_LABEL } from "@/lib/mantencion/gps-estimate"
import { brandAndModel, EQUIPMENT_STATE_LABEL, formatNumber, formatReading, plural, remainingText } from "@/lib/mantencion/format"
import { offersWorkOrderAction, type EquipmentListRow } from "@/lib/services/mantencion/equipment-list"
import type { EquipmentOpenWorkOrder } from "@/lib/services/mantencion/equipment"
import { NewWorkOrderCta, type NewOtSheetProps } from "@/components/mantencion/jefatura/ot/new-ot-sheet"
import { formatDate } from "@/lib/utils"
import { EquipmentStateBadge } from "../shared/equipment-state-badge"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import { INCORPORATE_FROM_FLEET_HINT } from "./incorporation-copy"

/** Cuántos equipos se agregan cada vez que se pide «Mostrar … más» (§10). */
export const EQUIPMENT_PAGE = 50

type SortKey = "cod" | "faena" | "prox" | "estado"
type SortDir = "asc" | "desc"

const byCode = (a: EquipmentListRow, b: EquipmentListRow) => a.code.localeCompare(b.code, "es", { numeric: true })
const urgencyOf = (row: EquipmentListRow) => row.urgency ?? Number.POSITIVE_INFINITY

const COMPARE: Record<SortKey, (a: EquipmentListRow, b: EquipmentListRow) => number> = {
  cod: byCode,
  faena: (a, b) => a.worksiteName.localeCompare(b.worksiteName, "es") || byCode(a, b),
  prox: (a, b) => urgencyOf(a) - urgencyOf(b) || byCode(a, b),
  estado: (a, b) => a.stateOrder - b.stateOrder || urgencyOf(a) - urgencyOf(b) || byCode(a, b),
}

/** Qué es la «Estimación GPS»: sin esto la columna no dice de dónde sale su estado ni por qué puede diferir del oficial. */
const GPS_HELP = "Estado de mantención calculado con la última lectura del GPS, cuando es más nueva que la última lectura registrada. No reemplaza al estado oficial."

// «Estado de mantención» y no «Estado»: el estado de un equipo para Flota es operativo / en mantención / fuera de servicio;
// esta columna dice si su pauta está vencida, próxima o al día (auditoría 2026-11-13, T6). El mismo rótulo va en el filtro y en el Excel (UI-EQ-12).
const COLUMNS: Array<{ key: SortKey | null; label: string; help?: string }> = [
  { key: "cod", label: "Equipo" },
  { key: null, label: "Marca y modelo" },
  { key: "faena", label: "Faena" },
  { key: null, label: "Pauta" },
  { key: null, label: "Última lectura" },
  { key: "prox", label: "Próxima mantención" },
  { key: null, label: "Estimación GPS", help: GPS_HELP },
  { key: "estado", label: "Estado de mantención" },
]

function SortHeader({ column, sort, onSort }: { column: (typeof COLUMNS)[number]; sort: { key: SortKey; dir: SortDir } | null; onSort: (key: SortKey) => void }) {
  if (!column.key) {
    return (
      <TableHead>
        {column.help ? (
          <Tooltip content={column.help} side="top">
            <span tabIndex={0} className="cursor-help underline decoration-dotted underline-offset-4 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">{column.label}</span>
          </Tooltip>
        ) : column.label}
      </TableHead>
    )
  }
  const key = column.key
  const active = sort?.key === key
  const Icon = !active ? CaretUpDown : sort.dir === "asc" ? CaretUp : CaretDown
  return (
    <TableHead aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
      <button
        type="button"
        onClick={() => onSort(key)}
        className="inline-flex min-h-6 items-center gap-1 hover:text-[var(--color-text)]"
        aria-label={`Ordenar por ${column.label}${active ? ` (${sort.dir === "asc" ? "ascendente" : "descendente"})` : ""}`}
      >
        {column.label}
        <Icon size={12} aria-hidden weight={active ? "bold" : "regular"} className={active ? "text-[var(--color-primary)]" : "opacity-40"} />
      </button>
    </TableHead>
  )
}

/**
 * La OT desde la fila (crítica de UI 2026-12-01, P1): de la cifra «Vencen en 7 días» a la orden en dos pasos, sin pasar
 * por la ficha. `newOrder` es el formulario de nueva OT cargado una vez para la página (sin el equipo: cada fila pone
 * el suyo); `null` = sin permiso de crear. `openByVehicle` trae la OT abierta de cada equipo vencido o próximo.
 */
export interface EquipmentOrderActions {
  newOrder: Omit<NewOtSheetProps, "defaultVehicleId" | "triggerLabel" | "triggerVariant">
  openByVehicle: Record<string, EquipmentOpenWorkOrder>
}

type RowOrderAction = { kind: "ver"; order: EquipmentOpenWorkOrder } | { kind: "crear" } | null

/**
 * Qué ofrece la fila: sólo vencida o próxima. Con una OT abierta, «Ver OT-XXX» (no se duplica); si no, «Crear OT»
 * cuando el equipo está entre los que admiten una OT (activo y del alcance de quien crea). Lo demás, nada.
 */
function rowOrderAction(row: EquipmentListRow, actions: EquipmentOrderActions | null | undefined, creatable: ReadonlySet<string>): RowOrderAction {
  if (!actions || !offersWorkOrderAction(row)) return null
  const order = actions.openByVehicle[row.id]
  if (order) return { kind: "ver", order }
  return creatable.has(row.id) ? { kind: "crear" } : null
}

function OrderAction({ action, row, newOrder }: { action: Exclude<RowOrderAction, null>; row: EquipmentListRow; newOrder: EquipmentOrderActions["newOrder"] }) {
  if (action.kind === "ver") {
    const more = action.order.count - 1
    return (
      <Button asChild variant="ghost" size="sm">
        <Link href={`/mantencion/ot/${action.order.id}`} title={more > 0 ? `El equipo tiene ${plural(action.order.count, "orden abierta", "órdenes abiertas")}: esta es la más reciente.` : undefined}>
          <span>Ver <span className="font-mono tabular-nums">{action.order.folio}</span></span>
          {more > 0 && <span className="text-[var(--color-text-muted)]">+{more}</span>}
        </Link>
      </Button>
    )
  }
  return <NewWorkOrderCta {...newOrder} defaultVehicleId={row.id} triggerLabel="Crear OT" triggerVariant="secondary" />
}

function NextMaintenance({ row }: { row: EquipmentListRow }) {
  if (row.nextReading == null) return <span className="text-[var(--color-text-subtle)]">—</span>
  return (
    <>
      <span className="font-mono text-sm tabular-nums">{formatReading(row.nextReading, row.unit)}</span>
      <div className="text-xs text-[var(--color-text-muted)]">{remainingText({ remaining: row.remaining }, row.unit)}</div>
    </>
  )
}

/**
 * Tabla de «Equipos». La búsqueda de texto (`?q=`) y los filtros estructurados
 * los aplica el servidor sobre la flota: aquí llega la lista ya recortada. El orden por defecto es el del servidor
 * (vencida → próxima → al día → …); cada encabezado ordenable lo reemplaza y un
 * tercer clic vuelve al orden por estado. «Mostrar 50 más» agranda la ventana
 * sobre la lista ya ordenada, no sobre una página.
 */
export function EquipmentTable({ rows, canManage, canViewGps = true, filtered, pendingFleet = 0, orderActions = null }: {
  rows: EquipmentListRow[]
  canManage: boolean
  canViewGps?: boolean
  filtered: boolean
  pendingFleet?: number
  orderActions?: EquipmentOrderActions | null
}) {
  const [sort, setSort] = React.useState<{ key: SortKey; dir: SortDir } | null>(null)
  const [limit, setLimit] = React.useState(EQUIPMENT_PAGE)

  const visible = React.useMemo(() => {
    if (!sort) return rows
    const sorted = [...rows].sort(COMPARE[sort.key])
    return sort.dir === "asc" ? sorted : sorted.reverse()
  }, [rows, sort])

  const creatable = React.useMemo(() => new Set(orderActions?.newOrder.equipment.map((item) => item.id) ?? []), [orderActions])
  // «Estimación GPS» sólo cuando al menos una de cada cinco filas trae el dato (TB2): con 2 de 50 la columna es «—» y empuja fuera de pantalla las acciones.
  const gpsRows = canViewGps ? visible.filter((row) => row.gpsState !== null).length : 0
  const showGps = gpsRows > 0 && gpsRows * 5 >= visible.length
  const columns = showGps ? COLUMNS : COLUMNS.filter((column) => column.label !== "Estimación GPS")
  const actionOf = (row: EquipmentListRow) => rowOrderAction(row, orderActions, creatable)
  const showActions = visible.some((row) => actionOf(row) !== null)

  const toggleSort = (key: SortKey) => setSort((current) => {
    if (current?.key !== key) return { key, dir: "asc" }
    return current.dir === "asc" ? { key, dir: "desc" } : null
  })

  if (rows.length === 0) {
    return (
      <EmptyState
        title={filtered ? "Ningún equipo coincide con los filtros" : "Todavía no hay equipos en la mantención"}
        description={filtered
          ? "Prueba con otra faena, tipo, pauta o estado, o quita los filtros."
          : pendingFleet > 0
            ? `${plural(pendingFleet, "vehículo ya está", "vehículos ya están")} en la flota. ${INCORPORATE_FROM_FLEET_HINT}`
            : canManage ? "Agrega equipos uno a uno o impórtalos desde Excel." : "Pídele al administrador de contrato que agregue los equipos de tu faena."}
        action={filtered
          ? <Button asChild variant="secondary" size="sm"><Link href="/mantencion/equipos">Quitar los filtros</Link></Button>
          : !canManage ? undefined
            : pendingFleet > 0
              ? <Button asChild size="sm"><Link href="/mantencion/equipos/incorporar">{pendingFleet === 1 ? "Incorporar el vehículo de la flota" : `Incorporar los ${formatNumber(pendingFleet)} vehículos de la flota`}</Link></Button>
              : <Button asChild size="sm"><Link href="/mantencion/equipos/nuevo">Nuevo equipo</Link></Button>}
        secondaryAction={!filtered && canManage ? (
          <div className="flex flex-wrap justify-center gap-2">
            {pendingFleet > 0 && <Button asChild variant="secondary" size="sm"><Link href="/mantencion/equipos/nuevo">Nuevo equipo</Link></Button>}
            <Button asChild variant="secondary" size="sm"><Link href="/mantencion/equipos/importar">Importar desde Excel</Link></Button>
          </div>
        ) : undefined}
      />
    )
  }

  const shown = visible.slice(0, limit)
  const remaining = visible.length - shown.length

  return (
    <div className="flex flex-col gap-3">
      {/* Móvil: una tarjeta por equipo. A 390 px la tabla dejaba el estado fuera de la pantalla. */}
      <ul className="flex flex-col gap-2 md:hidden" aria-label="Equipos de mantención">
        {shown.length === 0 && (
          <li className="py-6 text-center text-sm text-[var(--color-text-muted)]">Ningún equipo coincide con la búsqueda.</li>
        )}
        {shown.map((row) => {
          const action = actionOf(row)
          return (
            <li key={row.id} className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)]">
              <Link
                href={vehicleFichaHref(row.id, "mantencion")}
                className="flex min-h-11 flex-col gap-1.5 px-4 py-3 transition-colors duration-(--duration-fast) hover:bg-[var(--color-surface-2)]"
              >
                <span className="flex items-baseline justify-between gap-3">
                  {/* La misma identidad que la tabla de escritorio: código, y debajo «tipo · patente» (UI-TRV-2). */}
                  <VehicleIdentity code={row.code} plate={row.showPlate ? row.plate : row.noPlate ? "Sin patente" : null} type={row.typeName} />
                  <span className="truncate text-xs text-[var(--color-text-muted)]">{row.worksiteName}</span>
                </span>
                <span className="text-sm text-[var(--color-text)]">
                  {brandAndModel(row.brandName, row.model) || "—"}
                </span>
                <span className="text-xs text-[var(--color-text-muted)]">
                  {row.hasSchedule ? row.scheduleName : "Sin pauta"}
                  {row.reading != null && <> · <span className="whitespace-nowrap font-mono tabular-nums">{formatReading(row.reading, row.unit)}</span></>}
                </span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <EquipmentStateBadge state={row.state} workshop={row.inWorkshop ? { days: row.workshopDays ?? null } : null} />
                  {row.inWorkshop && row.workshopStale && <span className="text-xs font-semibold text-[var(--color-signal-ink)]">Sin actualizar</span>}
                  {canViewGps && row.gpsState && <span className="text-xs text-[var(--color-text-muted)]">{MANT_GPS_SOURCE_LABEL[row.gpsSource ?? "gps"]}: {EQUIPMENT_STATE_LABEL[row.gpsState]}</span>}
                </span>
              </Link>
              {/* La acción va fuera del enlace de la tarjeta (un botón dentro de un enlace no es válido); 44 px en móvil. */}
              {action && orderActions && (
                <div className="flex justify-end border-t border-[var(--color-border)] px-3 py-1">
                  <OrderAction action={action} row={row} newOrder={orderActions.newOrder} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      <TableRoot aria-label="Equipos de mantención" className="hidden md:block" scrollHint>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {columns.map((column) => <SortHeader key={column.label} column={column} sort={sort} onSort={toggleSort} />)}
              {showActions && <TableHead><span className="sr-only">Acciones</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length + (showActions ? 1 : 0)} className="py-8 text-center text-[var(--color-text-muted)]">
                  Ningún equipo coincide con la búsqueda.
                </TableCell>
              </TableRow>
            )}
            {shown.map((row) => {
              const action = actionOf(row)
              return (
                <TableRow key={row.id} className={row.state === "baja" ? "bg-[var(--color-surface-2)]/60" : undefined}>
                  <TableCell className="whitespace-nowrap">
                    {/* El mismo «código, y debajo tipo · patente» de todo el área; el enlace conserva el código como nombre. */}
                    <VehicleIdentity code={row.code} plate={row.showPlate ? row.plate : row.noPlate ? "Sin patente" : null} type={row.typeName} href={vehicleFichaHref(row.id, "mantencion")} linkLabel={row.code} />
                  </TableCell>
                  <TableCell>
                    {[brandAndModel(row.brandName, row.model), row.year].filter(Boolean).join(" · ") || <span className="text-[var(--color-text-subtle)]">—</span>}
                  </TableCell>
                  <TableCell>{row.worksiteName}</TableCell>
                  <TableCell>{row.hasSchedule ? row.scheduleName : <span className="text-[var(--color-text-subtle)]">Sin pauta</span>}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {row.reading == null ? <span className="text-[var(--color-text-subtle)]">—</span> : (
                      <>
                        <span className="font-mono text-sm tabular-nums">{formatReading(row.reading, row.unit)}</span>
                        {row.readingDate && <div className="text-xs text-[var(--color-text-muted)]">{formatDate(row.readingDate)}</div>}
                      </>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap"><NextMaintenance row={row} /></TableCell>
                  {showGps && (
                    <TableCell className="whitespace-nowrap">
                      {row.gpsState ? (
                        <div className="flex flex-col gap-0.5" title={`Estimación con lectura ${MANT_GPS_SOURCE_LABEL[row.gpsSource ?? "gps"]}`}>
                          <EquipmentStateBadge state={row.gpsState} workshop={null} />
                          {row.gpsRemaining != null && (
                            <span className="text-xs text-[var(--color-text-muted)]">
                              {remainingText({ remaining: row.gpsRemaining }, row.unit)}
                            </span>
                          )}
                        </div>
                      ) : <span className="text-[var(--color-text-subtle)]">—</span>}
                    </TableCell>
                  )}
                  <TableCell>
                    {/* Sin fecha de ingreso (`workshopDays` nulo) no hay cuántos días decir: la etiqueta dice sólo «En taller». */}
                    <EquipmentStateBadge size="default" state={row.state} workshop={row.inWorkshop ? { days: row.workshopDays ?? null } : null} />
                    {row.inWorkshop && row.workshopStale && (
                      <div className="mt-1 text-xs font-semibold text-[var(--color-signal-ink)]">Sin actualizar</div>
                    )}
                    {!showGps && row.gpsState && (
                      <div className="mt-1 whitespace-nowrap text-xs text-[var(--color-text-muted)]" title={GPS_HELP}>
                        {MANT_GPS_SOURCE_LABEL[row.gpsSource ?? "gps"]}: {EQUIPMENT_STATE_LABEL[row.gpsState]}
                      </div>
                    )}
                  </TableCell>
                  {showActions && (
                    <TableCell className="whitespace-nowrap text-right">
                      {action && orderActions && <OrderAction action={action} row={row} newOrder={orderActions.newOrder} />}
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableRoot>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--color-text-muted)]">
        <p aria-live="polite">Mostrando {shown.length.toLocaleString("es-CL")} de {plural(visible.length, "equipo", "equipos")}</p>
        {remaining > 0 && (
          <Button variant="secondary" size="sm" onClick={() => setLimit((current) => current + EQUIPMENT_PAGE)}>
            Mostrar {Math.min(EQUIPMENT_PAGE, remaining)} más
          </Button>
        )}
      </div>
    </div>
  )
}
