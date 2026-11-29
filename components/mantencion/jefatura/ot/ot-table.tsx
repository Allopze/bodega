import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { daysBetween } from "@/lib/mantencion/readings"
import { workshopDaysText } from "@/lib/mantencion/format"
import type { WorkOrderTab } from "@/lib/services/mantencion/work-orders/query"
import type { WorkOrderListRow } from "@/lib/services/mantencion/work-orders/types"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { OT_STATE_META, actionTypeText, workOrderTypeText } from "./ot-labels"
import { workOrderActionType } from "@/lib/mantencion/action-type"

/** Lo vencido va en tono de señal, nunca rojo (el rojo es de lo anulado). */
const OVERDUE = "font-semibold text-[var(--color-signal-ink)]"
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

/** Aviso de que la OT sigue abierta por un repuesto que no llegó (en texto, no sólo color); el estado de la OT no cambia. */
function WaitingPartsNote() {
  return <span className="text-xs font-medium text-[var(--color-signal-ink)]">Esperando repuesto</span>
}

/**
 * Marca de la OT cuyo equipo se trasladó: la OT sigue al equipo, así que la faena de la fila (imputación)
 * ya no es donde está. En texto, sin color de alarma: no es un problema, es un dato.
 */
function EquipmentElsewhereNote({ row }: { row: Pick<WorkOrderListRow, "worksiteId" | "equipmentWorksiteId" | "equipmentWorksiteName"> }) {
  if (row.equipmentWorksiteId === row.worksiteId) return null
  return <span className="block text-xs text-[var(--color-text-muted)]">Equipo ahora en {row.equipmentWorksiteName}</span>
}

function StatusCell({ row }: { row: WorkOrderListRow }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <MetaBadge meta={OT_STATE_META[row.status]} size="sm" />
      {row.rejectionCount > 0 && row.status !== "cerrada" && row.status !== "anulada" && (
        <span className="text-xs font-medium text-[var(--color-signal-ink)]">
          {row.rejectionCount === 1 ? "Devuelta 1 vez" : `Devuelta ${row.rejectionCount} veces`}
        </span>
      )}
      {row.waitingParts && <WaitingPartsNote />}
    </div>
  )
}

/** Tipo de acción de la fila, como en la ficha: el declarado, o el deducido de la casilla (rotulado). */
function actionTypeCellText(row: WorkOrderListRow): string {
  const type = workOrderActionType({ actionType: row.actionType ?? null, repair: row.repair, maintenance: row.maintenance })
  // Lo que se deduce de la casilla se rotula como en la ficha (UI-OT-11), en versión corta.
  if (row.actionType == null && type !== "sin_clasificar") return `${actionTypeText(type)} (por ${type === "correctiva" ? "Reparación" : "Mantención"})`
  return actionTypeText(type)
}

/** «Hace N días» desde la solicitud: lo que lleva esperando un pedido por asignar (UI-OT-13). */
function waitingText(row: WorkOrderListRow): string {
  const days = daysBetween(row.requestDate, todayInChile())
  return days <= 0 ? "Hoy" : `${days} ${days === 1 ? "día" : "días"}`
}

/**
 * Lo que se ve de cada pestaña (UI-OT-13). «Por asignar» enseña cuándo se pidió y quién lo pidió: Ingreso, Entrega
 * estimada y Días en taller no existen todavía y eran columnas con «—». «Asignadas» no tiene Ingreso ni Días aún.
 */
function columnsFor(tab: WorkOrderTab | undefined): { showStatus: boolean; showAssignee: boolean; showWorkshop: boolean; requestColumns: boolean } {
  if (tab === "solicitada") return { showStatus: false, showAssignee: false, showWorkshop: false, requestColumns: true }
  if (tab === "asignada") return { showStatus: true, showAssignee: true, showWorkshop: false, requestColumns: false }
  return { showStatus: true, showAssignee: true, showWorkshop: true, requestColumns: false }
}

/**
 * Lista de OT. Componente de servidor. En escritorio una tabla; bajo `md` las
 * mismas filas como tarjetas. Ambas quedan en el DOM (ver «Locators in this repository» de AGENTS.md).
 * El folio es el enlace de la tarjeta (UI-OT-35): no hay un botón «Ver la OT» que dobla su alto.
 */
export function OtTable({ rows, tab }: { rows: WorkOrderListRow[]; tab?: WorkOrderTab }) {
  const columns = columnsFor(tab)
  return (
    <>
      <ul aria-label="Órdenes de trabajo como tarjetas" className="grid gap-3 md:hidden">
        {rows.map((row) => (
          <li key={row.id}>
            <ResponsiveDataListCard
              // La lista es el contenido de la página: sus tarjetas cuelgan del h1 (paso 6).
              headingLevel={2}
              title={(
                <Link href={`/mantencion/ot/${row.id}`} aria-label={`Ver la OT ${row.folio}`} className="inline-flex min-h-11 items-center font-mono text-sm font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline">
                  {row.folio}
                </Link>
              )}
              description={(
                <>
                  <VehicleIdentity code={row.equipmentCode} plate={row.equipmentPlate} type={row.equipmentType} />
                  <span className="block text-xs text-[var(--color-text-muted)]">{row.worksiteName}</span>
                  <EquipmentElsewhereNote row={row} />
                </>
              )}
              status={<MetaBadge meta={OT_STATE_META[row.status]} size="sm" />}
            >
              {/* Sólo los datos que la OT ya tiene: una «Por asignar» mostraba tres campos con «—»
                  (crítica 2026-11-15, paso 7). La tabla de escritorio conserva todas las columnas. */}
              <ResponsiveDataListField label="Tipo"><span className="text-[var(--color-text)]">{workOrderTypeText(row)} · {actionTypeCellText(row)}</span></ResponsiveDataListField>
              {columns.requestColumns ? (
                <>
                  <ResponsiveDataListField label="Pedida el"><span className="font-mono tabular-nums text-[var(--color-text)]">{formatDate(row.requestDate)}</span></ResponsiveDataListField>
                  <ResponsiveDataListField label="Hace"><span className="text-[var(--color-text)]">{waitingText(row)}</span></ResponsiveDataListField>
                  <ResponsiveDataListField label="Solicitante"><span className="text-[var(--color-text)]">{row.requesterName}</span></ResponsiveDataListField>
                </>
              ) : (
                <>
                  {columns.showAssignee && <ResponsiveDataListField label="Mecánico"><span className="text-[var(--color-text)]">{row.assignedToName ?? "Sin asignar"}</span></ResponsiveDataListField>}
                  {row.workshopEntryAt && (
                    <ResponsiveDataListField label="Ingreso">
                      <span className="whitespace-nowrap font-mono tabular-nums text-[var(--color-text)]">{formatDateTime(row.workshopEntryAt)}</span>
                    </ResponsiveDataListField>
                  )}
                  {row.estimatedDeliveryDate && <ResponsiveDataListField label="Entrega estimada"><EstimateCell row={row} /></ResponsiveDataListField>}
                  {row.daysInWorkshop != null && <ResponsiveDataListField label="Días en taller"><span className="text-[var(--color-text)]">{daysText(row)}</span></ResponsiveDataListField>}
                  {row.waitingParts && <ResponsiveDataListField label="Repuestos"><WaitingPartsNote /></ResponsiveDataListField>}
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

      <TableRoot className="hidden md:block" aria-label="Órdenes de trabajo">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Folio</TableHead>
              <TableHead>Equipo</TableHead>
              <TableHead>Faena</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Tipo de acción</TableHead>
              {columns.requestColumns ? (
                <>
                  <TableHead>Pedida el</TableHead>
                  <TableHead>Hace</TableHead>
                  <TableHead>Solicitante</TableHead>
                </>
              ) : (
                <>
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
                <TableCell className="whitespace-nowrap">
                  {/* UI-OT-35: el folio es el enlace de la fila, con el mismo nombre accesible de siempre. */}
                  <Link
                    href={`/mantencion/ot/${row.id}`}
                    className="font-mono text-sm font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline"
                    aria-label={`Ver la OT ${row.folio}`}
                  >
                    {row.folio}
                  </Link>
                </TableCell>
                <TableCell><VehicleIdentity code={row.equipmentCode} plate={row.equipmentPlate} type={row.equipmentType} /></TableCell>
                <TableCell>{row.worksiteName}<EquipmentElsewhereNote row={row} /></TableCell>
                <TableCell className="whitespace-nowrap">{workOrderTypeText(row)}</TableCell>
                <TableCell className="whitespace-nowrap">{actionTypeCellText(row)}</TableCell>
                {columns.requestColumns ? (
                  <>
                    <TableCell className="whitespace-nowrap font-mono text-sm tabular-nums">{formatDate(row.requestDate)}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{waitingText(row)}</TableCell>
                    <TableCell className="text-sm">{row.requesterName}</TableCell>
                  </>
                ) : (
                  <>
                    {columns.showStatus && <TableCell><StatusCell row={row} /></TableCell>}
                    {columns.showAssignee && <TableCell>{row.assignedToName ?? <span className={QUIET}>Sin asignar</span>}</TableCell>}
                    {columns.showWorkshop && (
                      <TableCell className="whitespace-nowrap font-mono text-sm tabular-nums">{row.workshopEntryAt ? formatDateTime(row.workshopEntryAt) : <span className={QUIET}>—</span>}</TableCell>
                    )}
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
