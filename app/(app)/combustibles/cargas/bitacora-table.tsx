"use client"

import * as React from "react"
import Link from "next/link"
import { Camera, ClockCounterClockwise, GearSix, Truck } from "@phosphor-icons/react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { MetaBadge, StateBadge } from "@/components/states/state-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { ReviewRequestControl } from "@/components/combustibles/load-detail/review-request-control"
import type { CargaRowHrefs } from "@/lib/combustibles/cargas-hrefs"
import { FLAG_REASON_LABELS, type FlagReason } from "@/lib/combustibles/control/contracts"
import { FUEL_LOAD_ORIGIN_LABEL, PERSONAL_DATA_LABEL, fuelLogPending, type FuelLogRow } from "@/lib/combustibles/fuel-log-shared"
import { useLocalStorageState } from "@/lib/hooks/use-local-storage-state"
import { formatDateTime } from "@/lib/utils"

// Los enlaces los arma `buildCargaRowHrefs` (módulo puro, probado); la tabla sólo los pinta.
export type { CargaRowHrefs }

export type EnrichedRow = FuelLogRow & { hrefs: CargaRowHrefs }

type PendingKind = ReturnType<typeof fuelLogPending>[number]["kind"]

interface ColumnDef {
  key: string
  label: string
  defaultVisible: boolean
  /** `canViewPersonal`: la sesión tiene `combustibles:view_personal`. El servidor ya enmascaró el dato; esto solo rotula el vacío. */
  render: (row: EnrichedRow, canViewPersonal: boolean) => React.ReactNode
  numeric?: boolean
  /** Fechas y cantidad + unidad no se parten en dos líneas. Las columnas `numeric` ya van sin partir. */
  nowrap?: boolean
}

function personalCell(value: string | null, canViewPersonal: boolean): React.ReactNode {
  if (!canViewPersonal) {
    return <span className="text-[var(--color-text-muted)]" title="Requiere el permiso para ver datos personales">{PERSONAL_DATA_LABEL}</span>
  }
  return value ?? "—"
}

/** Unidad del medidor según cómo lo rotula cada origen («Odómetro», «Horómetro», «Medidor (km)»). */
function meterUnit(label: string | null): string {
  if (!label) return ""
  const text = label.toLowerCase()
  if (text.includes("odómetro") || text.includes("(km)")) return "km"
  if (text.includes("horómetro") || text.includes("(hora)")) return "h"
  return ""
}

/**
 * TB3: la insignia de «Pendiente» dice la acción que resuelve la fila (verbo en
 * infinitivo) y el motivo —el que se lee en la ficha de la carga y en «Por
 * revisar»— queda en el `title`, así la pastilla cabe en una línea.
 */
function pendingActionLabel(kind: PendingKind, row: EnrichedRow): string {
  switch (kind) {
    case "decide": return "Decidir"
    case "observed": return "Corregir"
    case "requested": return "Revisar"
    case "case": return (row.anomalyCount ?? 0) > 1 ? `Revisar los ${row.anomalyCount} casos` : "Revisar el caso"
  }
}

function PendingCell({ row }: { row: EnrichedRow }) {
  const pending = fuelLogPending(row)
  const flagReason = row.reviewFlagReason && Object.hasOwn(FLAG_REASON_LABELS, row.reviewFlagReason) ? (row.reviewFlagReason as FlagReason) : null
  if (pending.length === 0) return <span className="text-[var(--color-text-subtle)]">—</span>
  const hrefFor = (kind: PendingKind) => (kind === "decide" ? row.hrefs.decide : kind === "requested" ? row.hrefs.requested : kind === "case" ? row.hrefs.cases : row.hrefs.detail)
  return (
    <span className="flex flex-wrap gap-1">
      {pending.map((item) => {
        const href = hrefFor(item.kind)
        // Las pastillas se acomodan una bajo otra si no caben juntas (`flex-wrap`), pero ninguna se parte.
        const action = pendingActionLabel(item.kind, row)
        const reason = item.kind === "decide" && flagReason ? FLAG_REASON_LABELS[flagReason] : item.label
        const badge = <MetaBadge meta={{ label: action, variant: "signal" }} size="sm" title={`${action}: ${reason}`} className="max-w-full whitespace-nowrap" />
        return href ? <Link key={item.kind} href={href} className="inline-flex min-h-11 max-w-full items-center rounded-full focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0">{badge}</Link> : <span key={item.kind} className="max-w-full">{badge}</span>
      })}
    </span>
  )
}

function StateCell({ row }: { row: EnrichedRow }) {
  // La planilla no tiene un estado propio: llega importada y se queda así.
  // Con punto, igual que el resto de los estados de la columna: un solo estilo de insignia.
  const state = row.source === "operation_manual"
    ? <Badge variant="default" size="sm" dot>Importada</Badge>
    : row.statusLabel ? <StateBadge state={row.statusLabel} entity="fuel_log" size="sm" /> : <>—</>
  if (!row.personalUse) return state
  // La carga sigue en la lista y en el total: la marca avisa que en gestión ese día no cuenta (ver la ficha del equipo).
  return (
    <span className="flex flex-wrap items-center gap-1">
      {state}
      <Badge variant="warning" size="sm" title="El equipo estaba en uso personal ese día: no suma en costos ni consumo de gestión.">Uso personal</Badge>
    </span>
  )
}

function EquipmentCell({ row }: { row: EnrichedRow }) {
  const code = row.equipmentCode ?? row.plate ?? "Equipo sin identificar"
  return <VehicleIdentity code={row.equipmentCode} plate={row.plate} type={row.equipmentTypeName} href={row.hrefs.detail} linkLabel={`Abrir la carga de ${code}`} />
}

const COLUMNS: ColumnDef[] = [
  { key: "occurredAt", label: "Fecha y hora", defaultVisible: true, nowrap: true, render: (r) => <span className="font-mono text-xs tabular-nums">{formatDateTime(r.occurredAt)}</span> },
  { key: "equipment", label: "Equipo", defaultVisible: true, render: (r) => <EquipmentCell row={r} /> },
  { key: "worksiteName", label: "Faena", defaultVisible: true, render: (r) => r.worksiteName ?? "—" },
  { key: "liters", label: "Litros", defaultVisible: true, numeric: true, render: (r) => `${Number(r.liters).toLocaleString("es-CL")} L` },
  {
    key: "meterReading", label: "Lectura", defaultVisible: true, numeric: true,
    render: (r) => r.meterReading == null
      ? "—"
      : <span>{Number(r.meterReading).toLocaleString("es-CL")}<span className="ml-1 text-[var(--color-text-muted)]">{meterUnit(r.meterLabel)}</span></span>,
  },
  { key: "origin", label: "Cómo llegó", defaultVisible: true, render: (r) => <Badge variant="outline" size="sm">{FUEL_LOAD_ORIGIN_LABEL[r.origin]}</Badge> },
  { key: "statusLabel", label: "Estado", defaultVisible: true, render: (r) => <StateCell row={r} /> },
  { key: "pending", label: "Pendiente", defaultVisible: true, render: (r) => <PendingCell row={r} /> },
  { key: "equipmentTypeName", label: "Tipo de equipo", defaultVisible: false, render: (r) => r.equipmentTypeName ?? "—" },
  { key: "driverName", label: "Conductor", defaultVisible: false, render: (r, personal) => personalCell(r.driverName, personal) },
  { key: "supervisorName", label: "Supervisor", defaultVisible: false, render: (r, personal) => personalCell(r.supervisorName, personal) },
  { key: "supplierName", label: "Proveedor", defaultVisible: false, render: (r) => r.supplierName ?? "—" },
  { key: "loadingPointName", label: "Punto de carga", defaultVisible: false, render: (r) => r.loadingPointName ?? "—" },
  { key: "productName", label: "Combustible", defaultVisible: false, render: (r) => r.productName ?? "—" },
  { key: "performance", label: "Rendimiento", defaultVisible: false, numeric: true, render: (r) => r.performanceValue == null ? "—" : <span>{Number(r.performanceValue).toLocaleString("es-CL")}<span className="ml-1 text-[var(--color-text-muted)]">{r.performanceUnit === "km_lt" ? "km/L" : r.performanceUnit === "lt_hr" ? "L/h" : ""}</span></span> },
  { key: "seals", label: "Sellos", defaultVisible: false, render: (r) => (r.sealRemoved || r.sealInstalled) ? `${r.sealRemoved ?? "—"} → ${r.sealInstalled ?? "—"}` : "—" },
  { key: "evidenceCount", label: "Fotos", defaultVisible: false, numeric: true, render: (r) => r.evidenceCount == null ? "—" : `${r.evidenceCount} de 4` },
  { key: "notes", label: "Observaciones", defaultVisible: false, render: (r) => <span className="line-clamp-2 max-w-[220px]">{r.notes ?? "—"}</span> },
  { key: "createdByName", label: "Creado por", defaultVisible: false, render: (r) => r.createdByName ?? "—" },
  { key: "updatedByName", label: "Modificado por", defaultVisible: false, render: (r) => r.updatedByName ?? "—" },
  { key: "createdAt", label: "Creado", defaultVisible: false, nowrap: true, render: (r) => r.createdAt ? formatDateTime(r.createdAt) : "—" },
  { key: "updatedAt", label: "Modificado", defaultVisible: false, nowrap: true, render: (r) => r.updatedAt ? formatDateTime(r.updatedAt) : "—" },
]

const DEFAULT_COLUMN_KEYS = COLUMNS.filter((column) => column.defaultVisible).map((column) => column.key)
const COLUMNS_STORAGE_KEY = "chome:combustibles:cargas:columnas"
const VALID_COLUMN_KEYS = new Set(COLUMNS.map((column) => column.key))

function parseColumnKeys(stored: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed)) return null
    const keys = parsed.filter((key): key is string => typeof key === "string" && VALID_COLUMN_KEYS.has(key))
    return keys.length > 0 ? keys : null
  } catch {
    return null
  }
}

const serializeColumnKeys = (keys: string[]) => JSON.stringify(keys)

export const rowKey = (row: Pick<FuelLogRow, "source" | "id">) => `${row.source}:${row.id}`

/**
 * Las columnas elegidas, recordadas por persona. La llama quien pone el menú «Columnas» fuera de la tabla (la barra de
 * la pantalla) y se la pasa a `BitacoraTable`: así hay un solo estado.
 */
export function useBitacoraColumns(initialColumnKeys?: string[]) {
  const [storedKeys, setStoredKeys] = useLocalStorageState<string[]>(COLUMNS_STORAGE_KEY, initialColumnKeys ?? DEFAULT_COLUMN_KEYS, parseColumnKeys, serializeColumnKeys)
  const visible = new Set(storedKeys)
  function toggle(key: string) {
    const next = new Set(visible)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    // El orden es el del catálogo, no el del clic.
    setStoredKeys(COLUMNS.filter((column) => next.has(column.key)).map((column) => column.key))
  }
  return { visible, toggle }
}

export type BitacoraColumns = ReturnType<typeof useBitacoraColumns>

/** Menú «Columnas» de la tabla. En el teléfono no aparece: allí las filas son tarjetas. */
export function BitacoraColumnsMenu({ state }: { state: BitacoraColumns }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="sm" className="hidden md:inline-flex"><GearSix size={14} className="mr-1" />Columnas</Button></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto p-2">
        <div className="space-y-1.5">
          {COLUMNS.map((column) => (
            <Checkbox key={column.key} id={`col-${column.key}`} label={column.label} checked={state.visible.has(column.key)} onChange={() => state.toggle(column.key)} />
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * La tabla de «Cargas a equipos». El selector de columnas recuerda la elección
 * de la persona; la selección de filas vive en quien la usa (el cabezal de la
 * pantalla, que muestra «Exportar (N seleccionadas)»). Bajo `md` las filas se
 * muestran como tarjetas, con lo que decide: equipo, estado, lo pendiente y la
 * acción de abrir.
 */
export function BitacoraTable({
  rows,
  canViewPersonal,
  selectedKeys,
  onSelectedKeysChange,
  currentUserId,
  canWithdrawOthers = false,
  initialColumnKeys,
  columnState,
}: {
  rows: EnrichedRow[]
  canViewPersonal: boolean
  selectedKeys?: ReadonlySet<string>
  onSelectedKeysChange?: (next: Set<string>) => void
  /** Quien mira la tabla: puede retirar el pedido de revisión que pidió. */
  currentUserId?: string
  /** `approve_flagged` o `tae_review`: puede retirar pedidos de otras personas. */
  canWithdrawOthers?: boolean
  /** Sólo para pruebas: columnas iniciales sin leer lo guardado. */
  initialColumnKeys?: string[]
  /** Columnas controladas desde fuera: el menú «Columnas» lo pone quien las pasa. */
  columnState?: BitacoraColumns
}) {
  const ownColumns = useBitacoraColumns(initialColumnKeys)
  const { visible } = columnState ?? ownColumns
  const columns = COLUMNS.filter((column) => visible.has(column.key))
  const selectable = Boolean(onSelectedKeysChange)
  const selected = selectedKeys ?? new Set<string>()
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(rowKey(row)))

  function toggleRow(key: string) {
    if (!onSelectedKeysChange) return
    const next = new Set(selected)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    onSelectedKeysChange(next)
  }

  function toggleAll() {
    if (!onSelectedKeysChange) return
    onSelectedKeysChange(allSelected ? new Set() : new Set(rows.map(rowKey)))
  }

  const canWithdraw = (row: EnrichedRow) => Boolean(row.reviewMark && (row.reviewMarkedBy === currentUserId || canWithdrawOthers))
  const requestSummary = (row: EnrichedRow) => row.reviewMark ? { id: row.reviewMarkId ?? "", note: row.reviewMarkNotes, markedByName: null } : null
  const label = (row: EnrichedRow) => row.equipmentCode ?? row.plate ?? "equipo sin identificar"

  return (
    <div>
      {!columnState && (
        <div className="mb-2 hidden items-center justify-between gap-2 md:flex">
          <BitacoraColumnsMenu state={ownColumns} />
        </div>
      )}

      {/* Escritorio: la tabla. Sigue siendo ancha con las 21 columnas opcionales (la persona elige cuáles ve),
          así que va con pista de desplazamiento: sin ella no hay señal de que falten columnas a la derecha. */}
      <TableRoot className="hidden md:block" scrollHint aria-label="Cargas a equipos">
        <Table className="min-w-[960px] text-sm">
          <TableHeader>
            <TableRow>
              {selectable && <TableHead className="w-10"><Checkbox id="select-all" label="Seleccionar todas las filas" labelHidden checked={allSelected} onChange={toggleAll} /></TableHead>}
              {columns.map((column) => <TableHead key={column.key} className={column.numeric ? "text-right" : ""}>{column.label}</TableHead>)}
              <TableHead className="w-36">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={columns.length + (selectable ? 2 : 1)} className="py-10 text-center text-[var(--color-text-muted)]">Sin cargas para este filtro.</TableCell></TableRow>}
            {rows.map((row) => {
              const key = rowKey(row)
              return (
                <TableRow key={key}>
                  {selectable && <TableCell><Checkbox id={`select-${key}`} label={`Seleccionar la carga de ${label(row)}`} labelHidden checked={selected.has(key)} onChange={() => toggleRow(key)} /></TableCell>}
                  {columns.map((column) => <TableCell key={column.key} nowrap={column.numeric || column.nowrap} className={column.numeric ? "text-right font-mono tabular-nums" : ""}>{column.render(row, canViewPersonal)}</TableCell>)}
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <ReviewRequestControl source={row.source} entityId={row.id} openRequest={requestSummary(row)} canWithdraw={canWithdraw(row)} variant="icon" equipmentLabel={label(row)} />
                      {row.hrefs.equipment && (
                        <Link href={row.hrefs.equipment} className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius)] text-[var(--color-primary-ink)] hover:bg-[var(--color-surface-2)]" aria-label={`Ver la ficha del equipo ${label(row)}`} title="Ficha del equipo"><Truck size={14} aria-hidden /></Link>
                      )}
                      {row.hrefs.evidence && (
                        <Link href={row.hrefs.evidence} className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius)] text-[var(--color-primary-ink)] hover:bg-[var(--color-surface-2)]" aria-label={`Ver las fotos de la carga de ${label(row)}`} title="Ver fotos"><Camera size={14} aria-hidden /></Link>
                      )}
                      {row.hrefs.history && (
                        <Link href={row.hrefs.history} className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius)] text-[var(--color-primary-ink)] hover:bg-[var(--color-surface-2)]" aria-label={`Ver el historial de la carga de ${label(row)}`} title="Historial de cambios"><ClockCounterClockwise size={14} aria-hidden /></Link>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableRoot>

      {/* Celular: una tarjeta por carga. Toda la tarjeta abre el detalle (TB4) y sólo lleva identidad,
          estado y dos datos (TB6); la lectura del medidor y el origen quedan en la ficha. */}
      <div className="space-y-3 md:hidden">
        {rows.length === 0 && <p className="py-8 text-center text-sm text-[var(--color-text-muted)]">Sin cargas para este filtro.</p>}
        {rows.map((row) => (
          <ResponsiveDataListCard
            // La lista es el contenido de la página: sus tarjetas cuelgan del h1 (paso 6).
            headingLevel={2}
            key={`card:${rowKey(row)}`}
            className="relative"
            title={row.equipmentCode ?? row.plate ?? "Equipo sin identificar"}
            description={`${formatDateTime(row.occurredAt)} · ${row.worksiteName ?? "Sin faena"}`}
            status={<StateCell row={row} />}
            actions={
              <>
                {/* La tarjeta entera es el enlace; el control de revisión va por encima (z-10) para seguir pulsable. */}
                <Link
                  href={row.hrefs.detail}
                  aria-label={`Abrir la carga de ${label(row)} del ${formatDateTime(row.occurredAt)}`}
                  className="absolute inset-0 rounded-[var(--radius-2xl)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                />
                <span className="relative z-10">
                  <ReviewRequestControl source={row.source} entityId={row.id} openRequest={requestSummary(row)} canWithdraw={canWithdraw(row)} variant="icon" equipmentLabel={label(row)} />
                </span>
              </>
            }
          >
            <ResponsiveDataListField label="Litros"><span className="whitespace-nowrap font-mono tabular-nums">{Number(row.liters).toLocaleString("es-CL")} L</span></ResponsiveDataListField>
            {/* Los pendientes son enlaces a su bandeja: van sobre la capa del enlace de la tarjeta para poder pulsarlos. */}
            <ResponsiveDataListField label="Pendiente" className={fuelLogPending(row).length > 0 ? "relative z-10" : undefined}><PendingCell row={row} /></ResponsiveDataListField>
          </ResponsiveDataListCard>
        ))}
      </div>
    </div>
  )
}
