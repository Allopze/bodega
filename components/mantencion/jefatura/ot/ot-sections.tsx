import Link from "next/link"
import { CheckCircle, Circle } from "@phosphor-icons/react/dist/ssr"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DetailItem } from "@/components/ui/detail-item"
import { EmptyState } from "@/components/ui/empty-state"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { MetaBadge, StateBadge } from "@/components/states/state-badge"
import { equipmentSystemsText } from "@/lib/mantencion/equipment-systems"
import { formatNumber, formatReading } from "@/lib/mantencion/format"
import { closureBlockerItems, closureBlockerLine } from "@/lib/mantencion/parts-notes-closure"
import { isStoppingEquipment, OT_ITEM_KIND_LABELS, type OtItemKind } from "@/lib/mantencion/work-order-states"
import { workshopSummary } from "@/lib/mantencion/workshops"
import type { WorkOrderDetail, WorkOrderItemDetail, WorkOrderPartsRequest } from "@/lib/services/mantencion/work-orders/types"
import { SparePartIdentity, SparePartName, SparePartReference, sparePartIdentity } from "@/components/mantencion/spare-part-reference"
import type { WorkOrderPartsOverview } from "@/lib/services/mantencion/parts/types"
import { NotePriorityFlag } from "@/components/mantencion/jefatura/notas-pedido/note-status-badge"
import { OtConsumptions, OtPartsOverview } from "../notas-pedido/ot-parts-overview"
import { SectionCard } from "../shared/section-card"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import {
  OT_STAGE_LABELS, OT_STATE_META, actionTypeText, canKeepWorkingText, daysInWorkshopDetailText, laborHoursText, nextStepText, otEventLabel, specialtiesText, workOrderTypeText,
} from "./ot-labels"
import { PhoneFoldCard } from "./ot-phone-fold-card"
import { scheduleText, sortEventsNewestFirst } from "./ot-format"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"
import { EstimateCell } from "./ot-table"

const GRID = "grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3"

// `nextStepText` vive en `ot-labels.ts` (UI-IMP-3): aquí se reexporta para quien ya lo importaba desde esta sección.
export { nextStepText } from "./ot-labels"

interface Stage {
  key: string
  label: string
  at: string | null
  /** Detalle de la etapa, un renglón por elemento; cada renglón junta sus partes con « · ». */
  lines: string[]
}

function stagesOf(detail: WorkOrderDetail): Stage[] {
  const { entry, exit, reception, faenaReception } = detail
  // «Propio · Taller Cholguán», «Propio · sin taller asignado», «Externo · Salfa» (2026-12-17): el tipo y el taller, sin repetirse.
  const workshop = entry ? workshopSummary(entry) : null
  const join = (...parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(" · ")
  const recorded = (name: string | null, at: string) => (name ? `Registrada por ${name} · ${formatDateTime(at)}` : `Registrada el ${formatDateTime(at)}`)
  return [
    {
      key: "entry",
      label: OT_STAGE_LABELS.entry,
      at: entry?.entryAt ?? null,
      lines: entry
        ? [
            join(workshop, entry.workshopManagerName && `Encargado ${entry.workshopManagerName}`),
            join(
              entry.operatorName && `Operador ${entry.operatorName}`,
              // UI-OT-8: la lectura lleva su unidad («Odómetro 120.500 km»), no un «Kilómetro» que suena a punto kilométrico.
              entry.odometer != null && `Odómetro ${formatReading(entry.odometer, "km")}`,
              entry.hourmeter != null && `Horómetro ${formatReading(entry.hourmeter, "h")}`,
            ),
            entry.startedByName ? `Registrado por ${entry.startedByName}` : "",
          ].filter(Boolean)
        : [],
    },
    {
      key: "exit",
      label: OT_STAGE_LABELS.exit,
      at: exit?.exitAt ?? null,
      lines: exit?.finishedByName ? [`Registrada por ${exit.finishedByName}`] : [],
    },
    {
      key: "reception",
      label: OT_STAGE_LABELS.reception,
      at: reception?.receivedAt ?? null,
      lines: reception ? [`Recibió ${reception.receiverName}`, recorded(reception.recordedByName, reception.recordedAt)] : [],
    },
    {
      key: "faena",
      label: OT_STAGE_LABELS.faena,
      at: faenaReception?.receivedAt ?? null,
      lines: faenaReception ? [`Recibió ${faenaReception.receiverName}`, recorded(faenaReception.recordedByName, faenaReception.closedAt)] : [],
    },
  ]
}

/**
 * «Avance»: el estado de la orden, lo que falta, y las cuatro etapas del taller en línea, cada una con su fecha o
 * «Pendiente». Reemplaza a cuatro tarjetas casi vacías («Aún no…») que repetían el estado en prosa (auditoría
 * 2026-11-13, M6). Va ANTES del resto de las tarjetas: lo primero que se quiere saber de una orden es dónde está.
 */
export function OtProgressSection({ detail }: { detail: WorkOrderDetail }) {
  const stages = stagesOf(detail)
  return (
    <SectionCard title="Avance">
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span data-testid="ot-estado"><MetaBadge meta={OT_STATE_META[detail.status]} /></span>
        <p className="text-sm text-[var(--color-text)]">{nextStepText(detail)}</p>
        {detail.entry && detail.status === "en_ejecucion" && (
          <p className="text-sm text-[var(--color-text-muted)]">
            {OT_STAGE_LABELS.estimate}: <EstimateCell row={detail} />
          </p>
        )}
      </div>
      <ol aria-label="Etapas de la orden" className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
        {stages.map((stage) => {
          const done = stage.at !== null
          return (
            <li key={stage.key} className="min-w-0 border-t-2 pt-2" style={{ borderColor: done ? "var(--color-success)" : "var(--color-border)" }}>
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[var(--color-text)]">
                {done
                  ? <CheckCircle size={16} weight="fill" aria-hidden className="shrink-0 text-[var(--color-success-ink)]" />
                  : <Circle size={16} aria-hidden className="shrink-0 text-[var(--color-text-subtle)]" />}
                {stage.label}
              </p>
              <p className={done ? "mt-0.5 font-mono text-sm tabular-nums text-[var(--color-text)]" : "mt-0.5 text-sm text-[var(--color-text-muted)]"}>
                {done ? formatDateTime(stage.at!) : "Pendiente"}
              </p>
              {stage.lines.map((line) => <p key={line} className="mt-0.5 break-words text-xs text-[var(--color-text-muted)]">{line}</p>)}
            </li>
          )
        })}
      </ol>
    </SectionCard>
  )
}

/**
 * ¿La ficha ya muestra arriba lo pedido? La descripción de la reparación, una línea de trabajo (anexo o mantención)
 * o las observaciones. Con eso a la vista, «Datos de la orden» abre plegada en el teléfono.
 */
export function requestShownAbove(detail: Pick<WorkOrderDetail, "repair" | "repairDescription" | "items" | "observations">): boolean {
  return (detail.repair && !!detail.repairDescription?.trim()) || detail.items.length > 0 || !!detail.observations?.trim()
}

/**
 * «Datos de la orden»: qué pide, su clasificación, fecha, solicitante, equipo, mecánico y quién la creó. Va DESPUÉS de
 * lo pedido (crítica 2026-12-01, P2): quien abre una OT quiere saber primero qué falla. Sólo dibuja los datos que
 * tienen valor: un «—» no informa (sin especialidades, sin horas, sin mecánico —«Avance» ya dice que falta
 * asignarlo—, sin días en taller). Lo que pide se lee en texto («Reparación y mantención»), no con casillas de papel
 * que parecían controles, y el tipo de acción sin la nota «(según la casilla…)». En el teléfono se pliega y abre
 * plegada si lo pedido ya está arriba (`requestShownAbove`); en escritorio queda abierta.
 *
 * El folio y la faena van en el título de la página. El equipo va como identidad (código primero, como en la lista) y
 * enlaza a su ficha si quien mira puede verla (`equipmentHref`, lo decide la página con
 * `VEHICLE_FICHA_AREA_PERMISSIONS`; UI-TRV-2).
 */
export function OtHeaderSection({ detail, equipmentHref = null }: { detail: WorkOrderDetail; equipmentHref?: string | null }) {
  const days = daysInWorkshopDetailText(detail)
  // Lo que falta para cerrar y quién lo resuelve (F36): lo del trabajo y las líneas de notas de pedido sin recibir.
  const blockers = closureBlockerItems({ work: detail.closureBlockers, mechanicName: detail.assignedToName, notes: detail.pendingNotes ?? [], notesCount: detail.pendingNotesCount })
  return (
    <PhoneFoldCard title="Datos de la orden" startFolded={requestShownAbove(detail)}>
      <dl className={GRID}>
        <DetailItem layout="stacked" label="Pide" value={workOrderTypeText(detail)} />
        <DetailItem layout="stacked" label="Tipo de acción" value={actionTypeText(detail.effectiveActionType)} />
        {detail.specialties.length > 0 && <DetailItem layout="stacked" label="Especialidades" value={specialtiesText(detail.specialties)} />}
        {detail.affectedSystems.length > 0 && (
          <DetailItem
            layout="stacked"
            label={detail.repair ? "Parte que falla" : "Parte del equipo"}
            value={equipmentSystemsText(detail.affectedSystems, { tracked: detail.equipmentTracked })}
          />
        )}
        {detail.canKeepWorking !== null && (
          <DetailItem layout="stacked" label="¿Puede seguir trabajando?" value={canKeepWorkingText(detail.canKeepWorking)} />
        )}
        <DetailItem layout="stacked" label="Fecha de la orden" value={formatDate(detail.requestDate)} mono />
        <DetailItem layout="stacked" label="Solicitante" value={detail.requesterName} />
        {/* SIM-OT-2: «Creada por» sólo si no es quien la pidió, como en el impreso. */}
        {detail.requestedByName !== detail.requesterName && <DetailItem layout="stacked" label="Creada por" value={detail.requestedByName} />}
        <DetailItem
          layout="stacked"
          label="Equipo"
          value={<VehicleIdentity code={detail.equipmentCode} plate={detail.equipmentPlate} type={detail.equipmentType} href={equipmentHref} />}
        />
        {detail.assignedToName && (
          <DetailItem
            layout="stacked"
            label="Mecánico"
            value={`${detail.assignedToName}${detail.assignedAt ? ` · desde ${formatDateTime(detail.assignedAt)}` : ""}`}
          />
        )}
        {detail.executionWorksiteName && <DetailItem layout="stacked" label="Faena de ejecución" value={detail.executionWorksiteName} />}
        {detail.laborHours != null && <DetailItem layout="stacked" label="Horas hombre" value={laborHoursText(detail.laborHours)} mono />}
        {detail.schedule && <DetailItem layout="stacked" label="Pauta y servicio" value={scheduleText(detail) ?? "—"} />}
        {blockers.length > 0 && <DetailItem layout="stacked" label="Para cerrar" value={blockers.map(closureBlockerLine).join(" ")} />}
        {days !== "—" && (
          <DetailItem
            layout="stacked"
            label="Días en taller"
            // La cifra va en mono y la aclaración en sans tenue: «(sigue en taller)» es prosa, no dato (DESIGN.md).
            value={days.endsWith(" (sigue en taller)")
              ? <><span className="font-mono tabular-nums">{days.slice(0, -" (sigue en taller)".length)}</span> <span className="text-[var(--color-text-subtle)]">· sigue en taller</span></>
              : <span className="font-mono tabular-nums">{days}</span>}
          />
        )}
      </dl>
    </PhoneFoldCard>
  )
}

/** «Trabajo realizado» y el diagnóstico de la falla (Trinorma 2026-12). Sin texto, la sección no aparece. */
export function OtWorkPerformedSection({ detail }: { detail: WorkOrderDetail }) {
  if (!detail.workPerformed && !detail.diagnosis) return null
  return (
    <SectionCard title="Trabajo realizado">
      {detail.diagnosis && (
        <p className="mb-3 whitespace-pre-wrap text-sm text-[var(--color-text)]">
          <span className="font-semibold">Diagnóstico: </span>{detail.diagnosis}
        </p>
      )}
      {detail.workPerformed && <p className="whitespace-pre-wrap text-sm text-[var(--color-text)]">{detail.workPerformed}</p>}
    </SectionCard>
  )
}

export function OtRepairSection({ detail }: { detail: WorkOrderDetail }) {
  if (!detail.repair) return null
  return (
    <SectionCard title="Reparación">
      <p className="whitespace-pre-wrap text-sm text-[var(--color-text)]">{detail.repairDescription || "Sin descripción."}</p>
      {isStoppingEquipment(detail) && <p className="mt-2"><NotePriorityFlag kind="detenido" /></p>}
    </SectionCard>
  )
}

function DoneCell({ item }: { item: WorkOrderItemDetail }) {
  if (item.done === "si") return <span className="font-semibold text-[var(--color-success-ink)]">Sí</span>
  if (item.done === "no") return <span className="font-semibold text-[var(--color-signal-ink)]">No</span>
  return <span className="text-[var(--color-text-muted)]">Pendiente</span>
}

/** «TRABAJOS ANEXOS (REPARACIÓN)» y «REGISTRO DE MANTENCIONES SOLICITADAS O ASIGNADAS EN TALLER»: líneas numeradas con Sí / No. */
export function OtItemsSection({ detail, kind }: { detail: WorkOrderDetail; kind: OtItemKind }) {
  const items = detail.items.filter((item) => item.kind === kind).sort((a, b) => a.sortOrder - b.sortOrder)
  // UI-OT-18: una lista sin líneas no es una tarjeta de relleno («No hay líneas en esta lista.»): no se dibuja.
  if (items.length === 0) return null
  const title = OT_ITEM_KIND_LABELS[kind]
  return (
    <SectionCard title={title}>
      <TableRoot aria-label={title} framed={false} className="-mx-5 w-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">N°</TableHead>
              <TableHead>Trabajo</TableHead>
              <TableHead>¿Realizado?</TableHead>
              <TableHead>Nota</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item, index) => (
              <TableRow key={item.id}>
                <TableCell className="font-mono text-xs tabular-nums">{index + 1}</TableCell>
                <TableCell>
                  {item.description}
                  {item.origin === "taller" && <span className="block text-xs text-[var(--color-text-muted)]">Agregado en el taller</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <DoneCell item={item} />
                  {item.markedByName && item.markedAt && (
                    <span className="block text-xs text-[var(--color-text-muted)]">{item.markedByName} · {formatDateTime(item.markedAt)}</span>
                  )}
                </TableCell>
                <TableCell className="text-xs">{item.note ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>
    </SectionCard>
  )
}

const TEXT_LINK = "font-mono text-sm font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline"

/** Una línea recibida completa ya no se espera: la fecha estimada pasada sólo cuenta mientras falte algo por llegar. */
function lineOverdue(line: WorkOrderPartsRequest, today: string): boolean {
  return !!line.estimatedDelivery && line.estimatedDelivery < today && line.quantityReceived < line.quantity
}

function quantityText(line: Pick<WorkOrderPartsRequest, "quantity" | "unitOfMeasure">): string {
  return line.unitOfMeasure && line.unitOfMeasure !== "unidad" ? `${formatNumber(line.quantity)} ${line.unitOfMeasure}` : formatNumber(line.quantity)
}

/** «Pedido por» (SIM-OT-6): la nota de pedido de la que nació la compra, o «Directa» si se pidió sin nota. */
function orderedByText(line: Pick<WorkOrderPartsRequest, "partsNoteItemId" | "partsNoteCode">): string {
  return line.partsNoteItemId ? `Nota ${line.partsNoteCode ?? "de pedido"}` : "Directa"
}

/**
 * «Repuestos»: todo lo que pasa con los repuestos de la OT en un solo lugar. Con el resumen
 * (`overview`, de `loadWorkOrderPartsOverview`) abre con las notas de pedido del mecánico y su avance por
 * línea y con lo reservado sin usar («Liberar» sólo con `mant:np:manage`); sigue con «Solicitudes de compra»,
 * las solicitudes de compra vinculadas y su avance, y cierra con lo que los registros enlazados declararon
 * usar, con su estado de stock (Descontado, Pendiente de conciliar…). Sin el resumen —quien no ve las notas
 * de pedido— queda lo de siempre. Es INFORMACIÓN: la OT no lleva repuestos en su documento. El código de la
 * solicitud sólo es enlace con `repuestos:view_all` (con `view_own` el enlace daría 404 sobre una ajena).
 * `partsRequestHref` lo calcula la página (permiso y OT no cerrada). Una línea con producto de catálogo
 * muestra su SKU y N° de parte; el nombre enlaza a la ficha del repuesto sólo con `canOpenSpareParts`
 * (`repuestos:catalog`).
 *
 * UI-NP-11: «Pedir repuestos» (la nota, que jefatura reserva o compra) va primero; «Solicitar compra» (directa)
 * queda como secundaria. Sin nada que mostrar, una sola línea dice qué hacer: no hay tarjetas de relleno (UI-OT-18).
 */
export function OtPartsRequestsSection({
  detail,
  canOpenRequests,
  canOpenSpareParts = false,
  partsRequestHref,
  partsNoteHref = null,
  partsNoteNotYet = false,
  overview = null,
  canOpenNotes = false,
  canManageNotes = false,
}: {
  detail: WorkOrderDetail
  canOpenRequests: boolean
  canOpenSpareParts?: boolean
  partsRequestHref: string | null
  /** «Pedir repuestos»: `/mantencion/notas-pedido/nueva?ot=<id>`. `null` si quien mira no puede crear notas (`mant:np:create`) o la OT ya no admite repuestos. */
  partsNoteHref?: string | null
  /** La OT aún no tiene mecánico («Por asignar»): sin enlace, una línea dice cuándo se piden repuestos (el servidor rechazaría la nota). */
  partsNoteNotYet?: boolean
  /** Notas de pedido, reservas y consumos de la OT; `null` si quien mira no ve las notas de pedido. */
  overview?: WorkOrderPartsOverview | null
  /** Quien puede abrir la bandeja y el detalle de las notas (`mant:np:view_worksite|manage`). */
  canOpenNotes?: boolean
  /** Quien puede liberar reservas (`mant:np:manage`). */
  canManageNotes?: boolean
}) {
  const lines = detail.partsRequests
  const today = todayInChile()
  // Dos caminos con nombres que se distinguen solos: la nota la revisa Mantención; la solicitud va directo a compras.
  const requestLink = partsRequestHref
    ? <Button asChild variant="secondary" size="sm"><Link href={partsRequestHref}>Solicitud de compra</Link></Button>
    : null
  const noteLink = partsNoteHref
    ? <Button asChild variant="primary" size="sm"><Link href={partsNoteHref}>Nota de repuestos</Link></Button>
    : null
  const openableIds = detail.linkedRecords.filter((record) => record.canOpen).map((record) => record.id)
  const openable = new Set(openableIds)
  const hasNotes = !!overview && (overview.notes.length > 0 || overview.available.some((part) => part.remaining > 0))
  const hasConsumptions = overview ? overview.consumptions.length > 0 : detail.partsUsed.length > 0
  const nothingYet = lines.length === 0 && !hasNotes && !hasConsumptions
  // SIM-OT-6: la línea de nota que ya está en compra no repite los pasos de la compra; remite a su fila de «Solicitudes de compra».
  const purchaseOfNoteLine: Record<string, string> = {}
  for (const line of lines) {
    if (line.partsNoteItemId && !(line.partsNoteItemId in purchaseOfNoteLine)) purchaseOfNoteLine[line.partsNoteItemId] = line.itemId
  }

  return (
    <SectionCard
      title="Repuestos"
      action={noteLink || requestLink || partsNoteNotYet ? (
        <div className="flex flex-col items-start gap-1 sm:items-end">
          {(noteLink || requestLink) && <div className="flex flex-wrap items-center gap-2">{noteLink}{requestLink}</div>}
          {noteLink && requestLink && <p className="text-xs text-[var(--color-text-muted)]">La nota la revisa Mantención; la solicitud va directo a compras.</p>}
          {partsNoteNotYet && !noteLink && <p className="text-xs text-[var(--color-text-muted)]">Se piden repuestos cuando la orden tiene mecánico asignado.</p>}
        </div>
      ) : null}
    >
      {overview && <div className={hasNotes ? "mb-4" : undefined}><OtPartsOverview workOrderId={detail.id} overview={overview} canOpenNotes={canOpenNotes} canManage={canManageNotes} purchaseOfNoteLine={purchaseOfNoteLine} /></div>}
      {lines.length > 0 && (
        <>
          {/* Con solicitudes, la tabla de compras lleva su nombre; sin ellas no hay tabla que nombrar. */}
          <h3 className="mb-1.5 text-sm font-semibold text-[var(--color-text)]">Solicitudes de compra</h3>
          {/* Bajo md, tarjetas: a 390 px la tabla partía el SKU en cuatro renglones y cortaba el estado. */}
          <ul aria-label="Solicitudes de compra" className="flex flex-col gap-2 md:hidden">
            {lines.map((line) => (
              <li key={line.itemId} data-purchase-item={line.itemId} tabIndex={-1} className="scroll-mt-24 outline-none">
                <ResponsiveDataListCard
                  title={<SparePartName name={line.description} product={line} canOpen={canOpenSpareParts} />}
                  description={sparePartIdentity(line) ? <SparePartIdentity product={line} className="font-mono" /> : undefined}
                  status={<StateBadge state={line.itemStatus} entity="item" />}
                >
                  <ResponsiveDataListField label="Solicitud">
                    {canOpenRequests
                      ? <Link href={`/solicitudes/${line.requestId}`} className={TEXT_LINK}>{line.requestCode}</Link>
                      : <span className="font-mono">{line.requestCode}</span>}
                  </ResponsiveDataListField>
                  <ResponsiveDataListField label="Pedido por">{orderedByText(line)}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Cantidad"><span className="font-mono tabular-nums">{quantityText(line)}</span></ResponsiveDataListField>
                  <ResponsiveDataListField label="Recibido">
                    <span className="font-mono tabular-nums">{formatNumber(line.quantityReceived)}/{formatNumber(line.quantity)}</span>
                  </ResponsiveDataListField>
                  <ResponsiveDataListField label="Orden de compra"><span className="font-mono">{line.orderCode ?? "—"}</span></ResponsiveDataListField>
                  <ResponsiveDataListField label="Entrega estimada">
                    <EstimateCell row={{ estimatedDeliveryDate: line.estimatedDelivery, estimateOverdue: lineOverdue(line, today) }} />
                  </ResponsiveDataListField>
                </ResponsiveDataListCard>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <TableRoot aria-label="Solicitudes de compra" framed={false} className="-mx-5 w-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Solicitud</TableHead>
                    <TableHead>Repuesto</TableHead>
                    <TableHead>Pedido por</TableHead>
                    <TableHead>Cantidad</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Orden de compra</TableHead>
                    <TableHead>Entrega estimada</TableHead>
                    <TableHead>Recibido</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((line) => (
                    <TableRow key={line.itemId} data-purchase-item={line.itemId} tabIndex={-1} className="scroll-mt-24 outline-none">
                      <TableCell className="whitespace-nowrap">
                        {canOpenRequests
                          ? <Link href={`/solicitudes/${line.requestId}`} className={TEXT_LINK}>{line.requestCode}</Link>
                          : <span className="font-mono text-sm">{line.requestCode}</span>}
                      </TableCell>
                      <TableCell><SparePartReference name={line.description} product={line} canOpen={canOpenSpareParts} /></TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{orderedByText(line)}</TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">{quantityText(line)}</TableCell>
                      <TableCell><StateBadge state={line.itemStatus} entity="item" /></TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-sm">
                        {line.orderCode ?? <span className="text-[var(--color-text-muted)]">—</span>}
                      </TableCell>
                      <TableCell className="text-sm">
                        <EstimateCell row={{ estimatedDeliveryDate: line.estimatedDelivery, estimateOverdue: lineOverdue(line, today) }} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs tabular-nums">
                        {formatNumber(line.quantityReceived)}/{formatNumber(line.quantity)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableRoot>
          </div>
        </>
      )}

      {nothingYet && (
        <EmptyState
          compact
          align="start"
          className="px-0 py-1"
          title="Sin compras ni consumos."
          description={partsNoteHref ? "Pide repuestos con una nota: jefatura los reserva de la bodega o los compra." : undefined}
        />
      )}

      {hasConsumptions && (
        <div className="mt-4 border-t border-[var(--color-border)] pt-3">
          <h3 className="mb-1.5 text-sm font-semibold text-[var(--color-text)]">Declarados en los registros</h3>
          {overview ? (
            <OtConsumptions consumptions={overview.consumptions} openableRecordIds={openableIds} />
          ) : (
            <ul aria-label="Repuestos declarados en los registros" className="flex flex-col gap-1 text-sm text-[var(--color-text)]">
              {detail.partsUsed.map((part, index) => (
                <li key={`${part.recordId}-${index}`}>
                  <span className="tabular-nums">{formatNumber(part.quantity)} × {part.description}</span>
                  <span className="text-[var(--color-text-muted)]"> · </span>
                  {openable.has(part.recordId)
                    ? <Link href={`/mantencion/registros/${part.recordId}`} className={TEXT_LINK}>{part.recordFolio ?? "Registro"}</Link>
                    : <span className="font-mono text-sm text-[var(--color-text-muted)]">{part.recordFolio ?? "Registro"}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </SectionCard>
  )
}

/** «Observaciones»: sólo si la OT tiene texto; una tarjeta «Sin observaciones.» era relleno (UI-OT-18). */
export function OtObservationsSection({ detail }: { detail: WorkOrderDetail }) {
  if (!detail.observations) return null
  return (
    <SectionCard title="Observaciones">
      <p className="whitespace-pre-wrap text-sm text-[var(--color-text)]">{detail.observations}</p>
    </SectionCard>
  )
}

/**
 * La OT sigue al equipo (decisión 2026-11-22): tras un traslado, la faena actual del equipo da la recepción
 * y la conformidad, y las horas quedan imputadas a la faena de la OT. Una línea, sin tile. Sólo mientras la OT
 * sigue abierta: una cerrada o anulada ya no espera a nadie (UI-OT-27).
 */
export function OtTransferredNotice({ detail }: { detail: Pick<WorkOrderDetail, "status" | "worksiteId" | "worksiteName" | "equipmentWorksiteId" | "equipmentWorksiteName"> }) {
  if (detail.equipmentWorksiteId === detail.worksiteId || detail.status === "cerrada" || detail.status === "anulada") return null
  return (
    <Callout tone="info" className="mb-4">
      <p>
        El equipo está ahora en {detail.equipmentWorksiteName}; la recepción y la conformidad las da esa faena.
        Las horas las paga {detail.worksiteName}.
      </p>
    </Callout>
  )
}

/** Una OT anulada sigue visible y marcada. */
export function OtVoidedNotice({ detail }: { detail: WorkOrderDetail }) {
  if (!detail.voided) return null
  return (
    <Callout tone="danger" title="Esta orden está anulada" className="mb-4">
      <p>Motivo: {detail.voided.reason}</p>
      <p className="mt-0.5">{detail.voided.byName ?? "Sin nombre"} · {formatDateTime(detail.voided.at)}</p>
    </Callout>
  )
}

/**
 * Aviso con el último motivo de devolución o reapertura, mientras la OT está «En taller»: lo que el mecánico debe
 * corregir. Mira el último evento de ambos tipos (no sólo el primer rechazo) y sólo en taller: una OT ya terminada
 * no espera correcciones (UI-OT-12).
 */
export function OtRejectionNotice({ detail }: { detail: WorkOrderDetail }) {
  if (detail.status !== "en_ejecucion") return null
  const last = sortEventsNewestFirst(detail.events).find((event) => event.type === "rejected" || event.type === "reopened")
  if (!last) return null
  const title = last.type === "reopened"
    ? "Esta orden fue reabierta"
    : detail.rejectionCount === 1 ? "Esta orden fue devuelta una vez" : `Esta orden fue devuelta ${detail.rejectionCount} veces`
  return (
    <Callout tone="warning" title={title} className="mb-4">
      {last.reason && <p>Motivo: {last.reason}</p>}
      <p className="mt-0.5">{otEventLabel(last)} · {last.actorName} · {formatDateTime(last.createdAt)}</p>
    </Callout>
  )
}
