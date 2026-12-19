import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/ui/empty-state"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { executorText, formatHours, formatNumber, formatReading, plural, recordKindText, workshopDaysText } from "@/lib/mantencion/format"
import { milestoneText } from "@/lib/mantencion/milestone-text"
import type { LifeRow, LifeTotals, LifeWorkOrders } from "@/lib/services/mantencion/equipment-life"
import type { EquipmentTimeline } from "@/lib/services/mantencion/maintenance-work"
import { formatDate, formatDateTime, formatQty } from "@/lib/utils"
import { MetaBadge } from "@/components/states/state-badge"
import { EquipmentTimelineCard } from "@/components/mantencion/historial/equipment-timeline"
import { OT_STATE_META, workOrderTypeText } from "../ot/ot-labels"
import { RecordStatusBadges } from "../shared/record-badges"
import { SectionCard } from "../shared/section-card"

export interface EquipmentLifeData {
  rows: LifeRow[]
  totals: LifeTotals
  hasMore: boolean
  /** Cuántas filas se piden hoy; «Mostrar más» agrega otra tanda. */
  limit: number
  /** Órdenes de trabajo del equipo. `null` (o ausente) = sin permiso de OT: la sección no se dibuja. */
  workOrders?: LifeWorkOrders | null
  /**
   * «Historial de mantenciones» del equipo (`loadEquipmentTimeline`) con su `vehicleId`, para enlazar al
   * historial completo. `null` (o ausente) = sin permiso de historial: en su lugar va la lista de lo firmado
   * en la app (`rows`), con el mismo título.
   */
  timeline?: (EquipmentTimeline & { vehicleId: string }) | null
  /** Cuántas OT se sacaron de `timeline` porque la tarjeta «Órdenes de trabajo» ya las lista (SIM-FIC-1). */
  timelineOrdersHidden?: number
  /**
   * Rendimiento del log de combustible 30 días antes y después de la salida de taller de cada OT
   * cerrada (`getWorkOrderConsumptionImpact`). Ausente sin `combustibles:view` o si el equipo no
   * mide rendimiento: la columna no se dibuja. Antes vivía en la ficha de Flota, con su propia
   * lista de OT; ahora la lista es una sola.
   */
  workOrderImpact?: { unit: string; byWorkOrder: Record<string, { before: number | null; after: number | null }> } | null
}

export const LIFE_PAGE_SIZE = 20

/**
 * La línea de tiempo de la ficha sin las OT que la tarjeta «Órdenes de trabajo» ya lista (SIM-FIC-1): cada OT se ve
 * una vez. Sólo salen las que la tarjeta muestra; una OT más antigua que esas sigue en la línea de tiempo (y no se
 * pierde ninguna), y el tope de la tarjeta se aplica ya sin ellas. Sin tarjeta de OT (`workOrders` nulo) todo queda.
 * `hiddenOrders` dice cuántas salieron, para la leyenda: el total ya no coincide con el del Historial.
 */
export function timelineWithoutListedOrders(
  timeline: EquipmentTimeline,
  workOrders: LifeWorkOrders | null,
  limit: number,
): { timeline: EquipmentTimeline; hiddenOrders: number } {
  const listed = new Set((workOrders?.rows ?? []).map((order) => `ot:${order.id}`))
  const kept = timeline.rows.filter((row) => !listed.has(row.id))
  const hiddenOrders = timeline.rows.length - kept.length
  return { timeline: { ...timeline, rows: kept.slice(0, limit), total: timeline.total - hiddenOrders }, hiddenOrders }
}

/** «12 mantenciones · 3 correctivas · 40 h hombre». Sólo cuentan las vigentes: una anulada no ocurrió. Son horas hombre, no días de taller (UI-FIC-11). */
function totalsText(totals: LifeTotals): string {
  const parts = [
    plural(totals.active, "mantención vigente", "mantenciones vigentes"),
    plural(totals.activeCorrective, "correctiva", "correctivas"),
    `${formatHours(totals.activeHours)} hombre`,
  ]
  if (totals.voided > 0) parts.push(`${plural(totals.voided, "anulada", "anuladas")} (no se cuentan)`)
  return parts.join(" · ")
}

function workshopText(row: LifeRow): string {
  if (row.kind !== "C") return "—"
  if (!row.inWorkshop) return "No"
  const days = row.daysInWorkshop != null ? plural(row.daysInWorkshop, "día", "días") : "sin fecha de ingreso"
  return row.workshopExitDate ? `Sí · ${days}` : `Sí · ${days} · sigue en taller`
}

/**
 * Una sola etiqueta por fila, con el mismo criterio que la lista de registros:
 * anulado, observado o revisado cuando lo son, y «Vigente» para el resto. La
 * revisión «Pendiente» no se pinta —es el estado por omisión, y la lista de
 * registros tampoco lo muestra—; antes «Vigente» y «PENDIENTE» convivían en la
 * misma celda con dos estilos.
 */
function LifeStatus({ row }: { row: LifeRow }) {
  if (row.status === "anulado" || row.review !== "pendiente") return <RecordStatusBadges status={row.status} review={row.review} />
  return <Badge variant="outline">Vigente</Badge>
}

/**
 * Las mantenciones firmadas en la app, vigentes y anuladas (éstas marcadas), dentro del alcance de lectura de
 * quien mira. Sólo se dibuja para quien no ve el historial: con la línea de tiempo, lo firmado ya está ahí y
 * esta tarjeta decía «aún no tiene mantenciones» justo debajo de años de formularios. Lleva el mismo título que
 * la línea de tiempo: para quien mira, las dos son «el historial de mantenciones del equipo».
 */
function SignedRecordsSection({ life, code }: { life: EquipmentLifeData; code: string }) {
  const { rows, totals, hasMore, limit } = life
  return (
    <SectionCard title="Historial de mantenciones" description={rows.length ? totalsText(totals) : undefined}>
      {rows.length === 0 ? (
        <EmptyState
          compact
          as="p"
          title="Este equipo aún no tiene mantenciones firmadas"
          description="Aparecen cuando el mecánico firma una preventiva o una correctiva desde la app. Si esperabas verlas, puede que pertenezcan a una faena que tu perfil no alcanza."
        />
      ) : (
        <>
          {/* Bajo md, una tarjeta por mantención: ocho columnas no caben en 390 px (auditoría 2026-11-13, M13). */}
          <ul aria-label={`Mantenciones del equipo ${code} como tarjetas`} className="grid gap-3 md:hidden">
            {rows.map((row) => (
              <li key={row.id}>
                <ResponsiveDataListCard
                  title={(
                    <Link href={`/mantencion/registros/${row.id}`} className="font-mono text-sm font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline">
                      {row.folio ?? "Sin folio"}
                    </Link>
                  )}
                  description={`${formatDate(row.workDate)} · ${recordKindText(row.kind, row.intervalValue, row.unit)}`}
                  status={<LifeStatus row={row} />}
                  className={row.status === "anulado" ? "text-[var(--color-text-muted)]" : undefined}
                >
                  <ResponsiveDataListField label="Lectura"><span className="font-mono tabular-nums">{formatReading(row.reading, row.unit)}</span></ResponsiveDataListField>
                  <ResponsiveDataListField label="Horas"><span className="font-mono tabular-nums">{row.hours != null ? formatHours(row.hours) : "—"}</span></ResponsiveDataListField>
                  <ResponsiveDataListField label="Hecho por">{executorText(row)}</ResponsiveDataListField>
                  <ResponsiveDataListField label="En taller">{workshopText(row)}</ResponsiveDataListField>
                  {milestoneText(row.milestone, row.unit) ? <ResponsiveDataListField label="Hito">{milestoneText(row.milestone, row.unit)}</ResponsiveDataListField> : null}
                </ResponsiveDataListCard>
              </li>
            ))}
          </ul>
          {/* La tabla sangra hasta el borde de la tarjeta y no lleva marco propio: un borde dentro del borde es una tarjeta dentro de otra. */}
          <TableRoot aria-label={`Mantenciones del equipo ${code}`} framed={false} className="-mx-5 hidden w-auto md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Folio</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Lectura</TableHead>
                  <TableHead>Hecho por</TableHead>
                  <TableHead>Horas</TableHead>
                  <TableHead>En taller</TableHead>
                  <TableHead>Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id} className={row.status === "anulado" ? "text-[var(--color-text-muted)]" : undefined}>
                    <TableCell className="whitespace-nowrap font-mono text-xs">{formatDate(row.workDate)}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Link href={`/mantencion/registros/${row.id}`} className="inline-flex min-h-11 items-center font-mono text-xs font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0">
                        {row.folio ?? "Sin folio"}
                      </Link>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <span className={row.status === "anulado" ? "line-through" : undefined}>{recordKindText(row.kind, row.intervalValue, row.unit)}</span>
                      {milestoneText(row.milestone, row.unit) ? <span className="mt-0.5 block max-w-72 whitespace-normal text-2xs text-[var(--color-text-muted)]">{milestoneText(row.milestone, row.unit)}</span> : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">{formatReading(row.reading, row.unit)}</TableCell>
                    <TableCell className="min-w-48 text-xs">{executorText(row)}</TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">{row.hours != null ? formatHours(row.hours) : "—"}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{workshopText(row)}</TableCell>
                    <TableCell><LifeStatus row={row} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableRoot>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-text-muted)]">
            <span>Mostrando {formatNumber(rows.length)} de {formatNumber(totals.active + totals.voided)}</span>
            {hasMore && (
              <Link
                href={`?vida=${limit + LIFE_PAGE_SIZE}`}
                replace
                scroll={false}
                className="inline-flex min-h-11 items-center font-semibold text-[var(--color-primary-ink)] hover:underline sm:min-h-0"
              >
                Mostrar más
              </Link>
            )}
          </div>
        </>
      )}
    </SectionCard>
  )
}

/** «Mismo día» si ya salió; «Desde hoy» sólo si sigue en taller (UI-FIC-4). */
/**
 * Qué se hizo en la OT y sus horas hombre: lo que decía la línea de tiempo antes de que la OT se viera sólo en esta tarjeta
 * (SIM-FIC-1). Sin texto ni horas, nada.
 */
function WorkText({ row }: { row: LifeWorkOrders["rows"][number] }) {
  if (!row.description && row.laborHours == null) return <span className="text-[var(--color-text-muted)]">—</span>
  return (
    <span className="block">
      {row.description ? <span className="line-clamp-2 break-words" title={row.description}>{row.description}</span> : null}
      {row.laborHours != null ? <span className="text-[var(--color-text-muted)]">{formatHours(row.laborHours)} hombre</span> : null}
    </span>
  )
}

function stayText(row: LifeWorkOrders["rows"][number]): string {
  return workshopDaysText(row.daysInWorkshop, { exited: row.workshopExitAt !== null })
}

/**
 * «Órdenes de trabajo» de la hoja de vida: folio (enlace), estado, ingreso →
 * salida y días en taller. Va debajo de la hoja de mantenciones: ésta es la
 * historia del taller; aquélla, de lo que se firmó. Sólo se dibuja para quien
 * tiene permiso de OT (`null` = sin permiso).
 */
/** «2,41 → 2,63 km/L»; `null` si la OT no tiene datos de antes ni de después. */
function impactText(impact: EquipmentLifeData["workOrderImpact"], workOrderId: string): string | null {
  const entry = impact?.byWorkOrder[workOrderId]
  if (!entry || (entry.before == null && entry.after == null)) return null
  const value = (n: number | null) => (n == null ? "—" : formatQty(n, undefined, { maximumFractionDigits: 2 }))
  return `${value(entry.before)} → ${value(entry.after)} ${impact!.unit}`
}

function EquipmentWorkOrdersSection({ workOrders, code, vehicleId, impact }: { workOrders: LifeWorkOrders | null; code: string; vehicleId: string; impact?: EquipmentLifeData["workOrderImpact"] }) {
  if (!workOrders) return null
  const { rows, total, openTotal, closedTotal } = workOrders
  // Un enlace por pestaña, con el equipo elegido (`equipo=`, el mismo filtro de la lista): abiertas y cerradas no se mezclan (UI-FIC-2).
  const listHref = (estado: "abiertas" | "cerrada") => `/mantencion/ot?estado=${estado}&equipo=${encodeURIComponent(vehicleId)}`
  // La columna sólo existe si alguna OT cerrada tiene rendimiento que comparar.
  const showImpact = rows.some((row) => impactText(impact, row.id) !== null)
  return (
    <SectionCard
      title="Órdenes de trabajo"
      description={rows.length ? `${plural(total, "orden", "órdenes")} de reparación o mantención en taller` : "Reparaciones y mantenciones pedidas al taller"}
      action={openTotal > 0 || closedTotal > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {openTotal > 0 && (
            <Link href={listHref("abiertas")} className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--color-primary-ink)] hover:underline sm:min-h-0">
              Ver abiertas ({formatNumber(openTotal)})
            </Link>
          )}
          {closedTotal > 0 && (
            <Link href={listHref("cerrada")} className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--color-primary-ink)] hover:underline sm:min-h-0">
              Ver cerradas ({formatNumber(closedTotal)})
            </Link>
          )}
        </div>
      ) : undefined}
    >
      {rows.length === 0 ? (
        <EmptyState
          compact
          as="p"
          title="Este equipo aún no tiene órdenes de trabajo"
          description="Se llenan cuando se pide una reparación o una mantención para este equipo."
        />
      ) : (
        <>
        <ul aria-label={`Órdenes de trabajo del equipo ${code} como tarjetas`} className="grid gap-3 md:hidden">
          {rows.map((row) => (
            <li key={row.id}>
              <ResponsiveDataListCard
                title={(
                  <Link href={`/mantencion/ot/${row.id}`} className="font-mono text-sm font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline">
                    {row.folio}
                  </Link>
                )}
                description={workOrderTypeText(row)}
                status={<MetaBadge meta={OT_STATE_META[row.status]} />}
              >
                <ResponsiveDataListField label="Trabajo" className="col-span-2"><WorkText row={row} /></ResponsiveDataListField>
                <ResponsiveDataListField label="Ingreso → salida" className="col-span-2">
                  <span className="font-mono tabular-nums">
                    {row.workshopEntryAt
                      ? `${formatDateTime(row.workshopEntryAt)} → ${row.workshopExitAt ? formatDateTime(row.workshopExitAt) : "sigue en taller"}`
                      : `Pedida el ${formatDate(row.requestDate)}`}
                  </span>
                </ResponsiveDataListField>
                <ResponsiveDataListField label="Días en taller">{stayText(row)}</ResponsiveDataListField>
                {showImpact && impactText(impact, row.id) ? (
                  <ResponsiveDataListField label="Rendimiento antes → después">
                    <span className="font-mono tabular-nums">{impactText(impact, row.id)}</span>
                  </ResponsiveDataListField>
                ) : null}
              </ResponsiveDataListCard>
            </li>
          ))}
        </ul>
        <TableRoot aria-label={`Órdenes de trabajo del equipo ${code}`} framed={false} className="-mx-5 hidden w-auto md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Folio</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Trabajo</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Ingreso → salida</TableHead>
                <TableHead>Días en taller</TableHead>
                {showImpact ? <TableHead title="Rendimiento promedio del log de combustible 30 días antes y 30 días después de la salida de taller">Rendimiento antes → después</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link href={`/mantencion/ot/${row.id}`} className="inline-flex min-h-11 items-center font-mono text-xs font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline sm:min-h-0">
                      {row.folio}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{workOrderTypeText(row)}</TableCell>
                  <TableCell className="min-w-48 max-w-80 text-xs"><WorkText row={row} /></TableCell>
                  <TableCell><MetaBadge meta={OT_STATE_META[row.status]} /></TableCell>
                  <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">
                    {row.workshopEntryAt
                      ? `${formatDateTime(row.workshopEntryAt)} → ${row.workshopExitAt ? formatDateTime(row.workshopExitAt) : "sigue en taller"}`
                      : <span className="text-[var(--color-text-muted)]">Pedida el {formatDate(row.requestDate)}</span>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs">{stayText(row)}</TableCell>
                  {showImpact ? (
                    <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">
                      {impactText(impact, row.id) ?? <span className="text-[var(--color-text-muted)]">—</span>}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableRoot>
        </>
      )}
    </SectionCard>
  )
}

/**
 * Historial del equipo en la ficha: UNA tarjeta «Historial de mantenciones» —la línea de tiempo (formularios,
 * órdenes de trabajo y registros firmados) para quien ve el historial; si no, la lista de lo firmado— y, debajo,
 * las órdenes de trabajo del taller (sólo para quien tiene permiso de OT).
 */
export function EquipmentLifeSection({ life, code, vehicleId }: { life: EquipmentLifeData; code: string; vehicleId: string }) {
  return (
    <div className="flex flex-col gap-5">
      {life.timeline
        ? <EquipmentTimelineCard timeline={life.timeline} vehicleId={life.timeline.vehicleId} ordersBelow={life.timelineOrdersHidden ?? 0} />
        : <SignedRecordsSection life={life} code={code} />}
      {/* El total de la línea de tiempo no cuenta las OT (están en su tarjeta): se dice, para que no parezca que faltan. */}
      {life.timeline && life.timeline.total > 0 && (life.timelineOrdersHidden ?? 0) > 0 && (
        <p className="-mt-3 px-1 text-xs text-[var(--color-text-muted)]">Formularios y registros firmados; las órdenes de trabajo están debajo.</p>
      )}
      <EquipmentWorkOrdersSection workOrders={life.workOrders ?? null} code={code} vehicleId={vehicleId} impact={life.workOrderImpact} />
    </div>
  )
}
