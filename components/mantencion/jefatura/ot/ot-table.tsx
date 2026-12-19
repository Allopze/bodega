import Link from "next/link"
import { navTransition } from "@/lib/navigation/transition-types"
import { MetaBadge } from "@/components/states/state-badge"
import { NotePriorityFlag } from "@/components/mantencion/jefatura/notas-pedido/note-status-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { partsWaitText } from "@/lib/mantencion/parts-wait"
import { daysBetween } from "@/lib/mantencion/readings"
import { workshopDaysText } from "@/lib/mantencion/format"
import type { WorkOrderTab } from "@/lib/services/mantencion/work-orders/query"
import type { WorkOrderListRow } from "@/lib/services/mantencion/work-orders/types"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { OT_STATE_META, workOrderKindText } from "./ot-labels"
import { OtAssignRowButton, OtRowSelect, OtSelectAll } from "./ot-assign"

/** Lo vencido va en el tono de peligro de la insignia «Vencida» de Equipos (crítica 2026-12-01, P35), con su palabra. */
const OVERDUE = "font-semibold text-[var(--color-danger-ink)]"
const QUIET = "text-[var(--color-text-muted)]"

/** Entrega estimada: la fecha y, si ya pasó y la OT sigue en taller, «vencida» en texto (no sólo color). */
export function EstimateCell({ row }: { row: Pick<WorkOrderListRow, "estimatedDeliveryDate" | "estimateOverdue"> }) {
  if (!row.estimatedDeliveryDate) return <span className={QUIET}>—</span>
  return (
    <span className={row.estimateOverdue ? OVERDUE : undefined} data-overdue={row.estimateOverdue ? "true" : undefined}>
      <span className="whitespace-nowrap font-mono tabular-nums">{formatDate(row.estimatedDeliveryDate)}</span>
      {row.estimateOverdue && <span className="block text-xs">Vencida</span>}
    </span>
  )
}

/**
 * «Días en taller» de la lista (UI-FIC-4): «Desde hoy» sólo mientras el equipo sigue en taller; una OT que ya salió
 * el mismo día dice «Mismo día», no «Desde hoy».
 */
function daysText(row: WorkOrderListRow): string {
  return workshopDaysText(row.daysInWorkshop, { exited: row.status !== "en_ejecucion" })
}

/**
 * Aviso de que la OT sigue abierta por un repuesto que no llegó (en texto, no sólo color); el estado de la OT no cambia. Dice QUÉ
 * espera —«En compra · pedido hace 6 días»— para que la jefatura no tenga que abrir la OT ni cruzarla con la nota de pedido (M4).
 */
function WaitingPartsNote({ wait }: { wait?: WorkOrderListRow["partsWait"] }) {
  return (
    <span className="flex flex-col items-start">
      <span className="text-xs font-medium text-[var(--color-signal-ink)]">Esperando repuestos</span>
      {wait && <span className="text-xs text-[var(--color-text-muted)]">{partsWaitText(wait, todayInChile())}</span>}
    </span>
  )
}

/**
 * Marca de la OT cuyo equipo se trasladó: la OT sigue al equipo, así que la faena de la fila (la que paga la orden)
 * ya no es donde está. En texto, sin color de alarma: no es un problema, es un dato.
 */
function EquipmentElsewhereNote({ row }: { row: Pick<WorkOrderListRow, "worksiteId" | "equipmentWorksiteId" | "equipmentWorksiteName"> }) {
  if (row.equipmentWorksiteId === row.worksiteId) return null
  return <span className="block text-xs text-[var(--color-text-muted)]">Equipo ahora en {row.equipmentWorksiteName}</span>
}

/**
 * Lo que pide atención del equipo antes de asignar (crítica 2026-12-01, P9), en texto: la preventiva vencida y la nota de
 * pedido urgente o con el equipo detenido. Sólo en «Por asignar» (lo decide la lista).
 */
function EquipmentAlertMarks({ row }: { row: Pick<WorkOrderListRow, "equipmentOverdue" | "equipmentUrgentNote"> }) {
  if (!row.equipmentOverdue && !row.equipmentUrgentNote) return null
  return (
    <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
      {row.equipmentOverdue && <span className="font-semibold text-[var(--color-danger-ink)]">Preventiva vencida</span>}
      {row.equipmentUrgentNote && <span className="font-semibold text-[var(--color-signal-ink)]">Nota de repuestos urgente</span>}
    </span>
  )
}

/**
 * El equipo, y debajo su faena (crítica 2026-12-01, P1: la faena era una columna que partía en tres líneas). En «Por
 * asignar», si Flota tiene el equipo detenido (en mantención o fuera de servicio), se dice con texto e ícono.
 */
function EquipmentCell({ row, showStopped = false }: { row: WorkOrderListRow; showStopped?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col">
      <VehicleIdentity code={row.equipmentCode} plate={row.equipmentPlate} type={row.equipmentType} />
      <span className="text-xs text-[var(--color-text-muted)]">{row.worksiteName}</span>
      <EquipmentElsewhereNote row={row} />
      {showStopped && row.equipmentStopped && <span className="mt-0.5"><NotePriorityFlag kind="detenido" /></span>}
      {showStopped && <EquipmentAlertMarks row={row} />}
    </div>
  )
}

function StatusCell({ row }: { row: WorkOrderListRow }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <MetaBadge meta={OT_STATE_META[row.status]} />
      {row.rejectionCount > 0 && row.status !== "cerrada" && row.status !== "anulada" && (
        <span className="text-xs font-medium text-[var(--color-signal-ink)]">
          {row.rejectionCount === 1 ? "Devuelta 1 vez" : `Devuelta ${row.rejectionCount} veces`}
        </span>
      )}
      {row.waitingParts && <WaitingPartsNote wait={row.partsWait} />}
    </div>
  )
}

/** Cuánto lleva esperando un pedido por asignar (UI-OT-13). */
function waitingText(row: WorkOrderListRow): string {
  const days = daysBetween(row.requestDate, todayInChile())
  return days <= 0 ? "Hoy" : `Hace ${days} ${days === 1 ? "día" : "días"}`
}

/**
 * Lo pedido en la OT, a dos líneas con el texto completo en `title`, y el tipo una sola vez, tenue, debajo. Sin
 * descripción lo dice en tenue (no inventa una).
 */
function ProblemCell({ row }: { row: WorkOrderListRow }) {
  return (
    <div className="min-w-0">
      {row.problem
        ? <p className="line-clamp-2 text-sm text-[var(--color-text)]" title={row.problem}>{row.problem}</p>
        : <p className={`text-sm ${QUIET}`}>Sin descripción</p>}
      <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">{workOrderKindText(row)}</p>
    </div>
  )
}

/** Ingreso a taller en dos líneas (fecha y hora) para que la tabla de «En taller» quepa a 1440 px. */
function EntryCell({ at }: { at: string | null }) {
  if (!at) return <span className={QUIET}>—</span>
  const [date, time] = formatDateTime(at).split(" ")
  return (
    <span className="whitespace-nowrap font-mono text-sm tabular-nums">
      {date}
      {time && <span className="block text-xs text-[var(--color-text-muted)]">{time}</span>}
    </span>
  )
}

/**
 * Lo que se ve de cada pestaña (UI-OT-13). «Por asignar» enseña qué falla, cuándo y quién lo pidió: Ingreso, Entrega
 * estimada y Días en taller no existen todavía. «Asignadas» no tiene Ingreso ni Días aún.
 */
function columnsFor(tab: WorkOrderTab | undefined): { showStatus: boolean; showAssignee: boolean; showWorkshop: boolean; requestColumns: boolean } {
  if (tab === "solicitada") return { showStatus: false, showAssignee: false, showWorkshop: false, requestColumns: true }
  if (tab === "asignada") return { showStatus: true, showAssignee: true, showWorkshop: false, requestColumns: false }
  return { showStatus: true, showAssignee: true, showWorkshop: true, requestColumns: false }
}

/**
 * Lista de OT. Componente de servidor. En escritorio una tabla; bajo `md` las mismas filas como tarjetas. Ambas quedan en
 * el DOM (ver «Locators in this repository» de AGENTS.md). El folio es el enlace de la fila (UI-OT-35).
 *
 * `assignable`: las OT de «Por asignar» que quien mira puede asignar (lo decide la página con la regla de la ficha).
 * Con alguna, la tabla suma la casilla del lote y «Asignar» en la fila; necesita `OtAssignProvider` alrededor.
 * `tab` ausente = resultados de todos los estados: columnas de estado, mecánico y taller, sin las de «Por asignar».
 */
export function OtTable({ rows, tab, assignable, cardHeadingLevel = 2 }: {
  rows: WorkOrderListRow[]
  /** Sin pestaña (resultados de una búsqueda, de todos los estados): la tabla enseña Estado y Mecánico en cada fila. */
  tab?: WorkOrderTab
  assignable?: ReadonlySet<string>
  /** Nivel del título de cada tarjeta: 3 cuando la lista va bajo el título «Resultados de la búsqueda». */
  cardHeadingLevel?: 2 | 3
}) {
  const columns = columnsFor(tab)
  const canAssign = columns.requestColumns && !!assignable && assignable.size > 0
  return (
    <>
      <ul aria-label="Órdenes de trabajo como tarjetas" className="grid gap-3 md:hidden" data-ot-assign-scope="">
        {rows.map((row) => (
          <li key={row.id}>
            <ResponsiveDataListCard
              // La lista es el contenido de la página: sus tarjetas cuelgan del h1 (paso 6).
              headingLevel={cardHeadingLevel}
              title={(
                <Link href={`/mantencion/ot/${row.id}`} transitionTypes={navTransition("avanzar")} aria-label={`Ver la OT ${row.folio}`} className="inline-flex min-h-11 items-center font-mono text-sm font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline">
                  {row.folio}
                </Link>
              )}
              description={(
                <>
                  <VehicleIdentity code={row.equipmentCode} plate={row.equipmentPlate} type={row.equipmentType} />
                  <span className="block text-xs text-[var(--color-text-muted)]">{row.worksiteName}</span>
                  <EquipmentElsewhereNote row={row} />
                  {columns.requestColumns && row.equipmentStopped && <span className="mt-0.5 block"><NotePriorityFlag kind="detenido" /></span>}
                  {columns.requestColumns && <EquipmentAlertMarks row={row} />}
                </>
              )}
              status={<MetaBadge meta={OT_STATE_META[row.status]} />}
              actions={canAssign && assignable?.has(row.id) ? <OtAssignRowButton id={row.id} folio={row.folio} card /> : undefined}
            >
              {/* Sólo los datos que la OT ya tiene: una «Por asignar» mostraba tres campos con «—»
                  (crítica 2026-11-15, paso 7). */}
              {columns.requestColumns ? (
                <>
                  <ResponsiveDataListField label="Problema" className="col-span-2">
                    {row.problem
                      ? <span className="line-clamp-3 text-[var(--color-text)]">{row.problem}</span>
                      : <span>Sin descripción</span>}
                    <span className="mt-0.5 block">{workOrderKindText(row)}</span>
                  </ResponsiveDataListField>
                  <ResponsiveDataListField label="Pedida">
                    <span className="font-mono tabular-nums text-[var(--color-text)]">{formatDate(row.requestDate)}</span>
                    <span className="block">{waitingText(row)}</span>
                  </ResponsiveDataListField>
                  <ResponsiveDataListField label="Solicitante"><span className="text-[var(--color-text)]">{row.requesterName}</span></ResponsiveDataListField>
                </>
              ) : (
                <>
                  <ResponsiveDataListField label="Tipo"><span className="text-[var(--color-text)]">{workOrderKindText(row)}</span></ResponsiveDataListField>
                  {columns.showAssignee && <ResponsiveDataListField label="Mecánico"><span className="text-[var(--color-text)]">{row.assignedToName ?? "Sin asignar"}</span></ResponsiveDataListField>}
                  {row.workshopEntryAt && (
                    <ResponsiveDataListField label="Ingreso">
                      <span className="whitespace-nowrap font-mono tabular-nums text-[var(--color-text)]">{formatDateTime(row.workshopEntryAt)}</span>
                    </ResponsiveDataListField>
                  )}
                  {row.estimatedDeliveryDate && <ResponsiveDataListField label="Entrega estimada"><EstimateCell row={row} /></ResponsiveDataListField>}
                  {row.daysInWorkshop != null && <ResponsiveDataListField label="Días en taller"><span className="text-[var(--color-text)]">{daysText(row)}</span></ResponsiveDataListField>}
                  {row.waitingParts && <ResponsiveDataListField label="Repuestos"><WaitingPartsNote wait={row.partsWait} /></ResponsiveDataListField>}
                  {row.rejectionCount > 0 && row.status !== "cerrada" && row.status !== "anulada" && (
                    <ResponsiveDataListField label="Devuelta">
                      <span className="font-medium text-[var(--color-signal-ink)]">{row.rejectionCount === 1 ? "1 vez" : `${row.rejectionCount} veces`}</span>
                    </ResponsiveDataListField>
                  )}
                </>
              )}
            </ResponsiveDataListCard>
          </li>
        ))}
      </ul>

      <TableRoot scrollHint className="hidden md:block" aria-label="Órdenes de trabajo" data-ot-assign-scope="">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {canAssign && <TableHead className="w-10 pr-0"><OtSelectAll /></TableHead>}
              <TableHead>Folio</TableHead>
              <TableHead>Equipo</TableHead>
              {columns.requestColumns ? (
                <>
                  <TableHead className="w-full min-w-56">Problema</TableHead>
                  <TableHead>Pedida</TableHead>
                  <TableHead>Solicitante</TableHead>
                  {canAssign && <TableHead><span className="sr-only">Acciones</span></TableHead>}
                </>
              ) : (
                <>
                  <TableHead>Tipo</TableHead>
                  {columns.showStatus && <TableHead>Estado</TableHead>}
                  {columns.showAssignee && <TableHead>Mecánico</TableHead>}
                  {columns.showWorkshop && <TableHead>Ingreso</TableHead>}
                  {columns.showWorkshop && <TableHead>Entrega estimada</TableHead>}
                  {columns.showWorkshop && <TableHead>Días en taller</TableHead>}
                </>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} className={row.status === "anulada" ? "bg-[var(--color-surface-2)]/60" : undefined}>
                {canAssign && <TableCell className="w-10 pr-0">{assignable?.has(row.id) && <OtRowSelect id={row.id} folio={row.folio} />}</TableCell>}
                <TableCell className="whitespace-nowrap">
                  {/* UI-OT-35: el folio es el enlace de la fila, con el mismo nombre accesible de siempre. */}
                  <Link
                    href={`/mantencion/ot/${row.id}`}
                    transitionTypes={navTransition("avanzar")}
                    className="font-mono text-sm font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline"
                    aria-label={`Ver la OT ${row.folio}`}
                  >
                    {row.folio}
                  </Link>
                </TableCell>
                <TableCell><EquipmentCell row={row} showStopped={columns.requestColumns} /></TableCell>
                {columns.requestColumns ? (
                  <>
                    <TableCell className="min-w-56"><ProblemCell row={row} /></TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className="font-mono text-sm tabular-nums">{formatDate(row.requestDate)}</span>
                      <span className="block text-xs text-[var(--color-text-muted)]">{waitingText(row)}</span>
                    </TableCell>
                    <TableCell className="min-w-32 text-sm">{row.requesterName}</TableCell>
                    {canAssign && <TableCell className="text-right">{assignable?.has(row.id) && <OtAssignRowButton id={row.id} folio={row.folio} />}</TableCell>}
                  </>
                ) : (
                  <>
                    <TableCell className="min-w-28 max-w-40 text-sm">{workOrderKindText(row)}</TableCell>
                    {columns.showStatus && <TableCell><StatusCell row={row} /></TableCell>}
                    {columns.showAssignee && <TableCell className="min-w-32">{row.assignedToName ?? <span className={QUIET}>Sin asignar</span>}</TableCell>}
                    {columns.showWorkshop && <TableCell><EntryCell at={row.workshopEntryAt} /></TableCell>}
                    {columns.showWorkshop && <TableCell className="text-sm"><EstimateCell row={row} /></TableCell>}
                    {columns.showWorkshop && <TableCell className="whitespace-nowrap">{daysText(row)}</TableCell>}
                  </>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>
    </>
  )
}
