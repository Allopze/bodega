import type { ReactNode } from "react"
import Link from "next/link"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { MetaBadge, StateBadge } from "@/components/states/state-badge"
import { Callout } from "@/components/ui/callout"
import { DetailItem } from "@/components/ui/detail-item"
import { bodegaProductHref } from "@/lib/routing/bodega-product"
import type { PartsNoteDetail, PartsNoteDetailLine } from "@/lib/services/mantencion/parts/types"
import type { VoidBlocker } from "@/lib/services/mantencion/parts-notes/transitions"
import { formatDateTime, pluralize } from "@/lib/utils"
import { SectionCard } from "../shared/section-card"
import { LineProgress } from "./line-progress"
import { NoteHistory } from "./note-history"
import { NotePeopleLine } from "./note-people-line"
import { NoteLineActions } from "./note-line-actions"
import { NotePriorityFlag, NoteStatusBadge } from "./note-status-badge"
import { ageText, arrivalText, isNotePending, lineActionsCoveredByHeader, quantityWithUnit, stageMeta } from "./parts-notes-format"
import { isPartsNoteOpen } from "@/lib/mantencion/contracts"

/** La nota con lo que impide anularla (`getPartsNote`): sólo quien puede anular recibe `voidBlocker` distinto de `null`. */
export type PartsNoteForDetail = PartsNoteDetail & { voidBlocker?: VoidBlocker | null }

const TEXT_LINK = "font-mono text-sm font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline"
const PLAIN_LINK = "text-[var(--color-primary-ink)] underline-offset-2 hover:underline focus-visible:underline"

function CodeLink({ href, children }: { href: string | null; children: ReactNode }) {
  return href ? <Link href={href} className={TEXT_LINK}>{children}</Link> : <span className="font-mono text-sm">{children}</span>
}

/**
 * Lo que impide anular la nota, dicho bajo el encabezado (UI-NP-1, opción B): «Anula primero la solicitud» + el folio, o la OT
 * donde se libera. Vivía en el encabezado, donde la oración larga le quitaba el sitio a la miga de pan. El enlace sólo va si quien
 * mira puede abrir ese destino (M1): si no, el folio queda como texto, igual que `CodeLink`.
 */
function VoidBlockerNotice({ blocker, canOpenRequests, canOpenWorkOrder }: { blocker: VoidBlocker; canOpenRequests: boolean; canOpenWorkOrder: boolean }) {
  const canOpen = blocker.target === "solicitud" ? canOpenRequests : blocker.target === "ot" ? canOpenWorkOrder : false
  const href = canOpen ? blocker.href : null
  return (
    <Callout tone="info" title="No se puede anular todavía">
      <p>
        {blocker.text}{" "}
        {blocker.linkLabel && <CodeLink href={href}>{blocker.linkLabel}</CodeLink>}
        {blocker.linkLabel && "."}
      </p>
    </Callout>
  )
}

function lineResolvedText(line: PartsNoteDetailLine): string | null {
  const by = line.resolvedByName ? `${line.resolvedByName}${line.resolvedAt ? ` · ${formatDateTime(line.resolvedAt)}` : ""}` : null
  if (line.resolution === "rechazada") return `Motivo: ${line.resolutionReason ?? "sin motivo"}${by ? ` · ${by}` : ""}`
  // A7: una línea que vuelve a «pendiente» porque se canceló la solicitud que la compraba trae el motivo de la cancelación.
  if (line.resolution === "pendiente" && line.resolutionReason) return line.resolutionReason
  if (!by) return null
  if (line.resolution === "desde_stock") return `Reservado por ${by}`
  if (line.resolution === "en_compra") return `Enviada a compra por ${by}`
  return null
}

/** El proveedor sugerido: el del catálogo y/o el texto libre que escribió quien pidió. */
function suggestedSupplierText(line: PartsNoteDetailLine): string | null {
  const text = [line.suggestedSupplierName, line.supplierHint].filter((part, index, all) => !!part && all.indexOf(part) === index).join(" · ")
  return text || null
}

function Line({ note, line, canAct, inHeader, buyHref, canOpenRequests, canOpenOrders, canOpenBodega }: {
  note: PartsNoteDetail
  line: PartsNoteDetailLine
  /** Hay algo que hacer con esta línea (está pendiente, la nota admite resolverla y quien mira puede). */
  canAct: boolean
  /** Lo que la cabecera ya ofrece para esta línea cuando es la única pendiente: la línea no lo repite. */
  inHeader: { send: boolean; reject: boolean }
  buyHref: string | null
  canOpenRequests: boolean
  canOpenOrders: boolean
  canOpenBodega: boolean
}) {
  const resolved = lineResolvedText(line)
  const identity = [
    line.productName && line.productName !== line.description ? line.productName : null,
    line.partNumber ? `N° de parte ${line.partNumber}` : null,
  ].filter(Boolean).join(" · ")
  const hasWorkOrder = note.workOrderId !== null
  const supplier = suggestedSupplierText(line)
  return (
    <li className="rounded-[var(--radius-lg)] border border-[var(--color-border)] p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--color-text)]">
            {line.description}{" "}
            <span className="whitespace-nowrap font-mono text-xs tabular-nums text-[var(--color-text-muted)]">× {quantityWithUnit(line.quantity, line.unit)}</span>
          </p>
          {identity && <p className="mt-0.5 break-words text-xs text-[var(--color-text-muted)]">{identity}</p>}
        </div>
        {/* SIM-NP-2: la cadena de avance de abajo ya dice la etapa; la insignia sólo va cuando no hay cadena (rechazada) o
            cuando dice algo que la cadena no: sin OT, lo que llegó entero quedó libre en la faena, no reservado («En la faena»). */}
        {(line.stage === "rechazado" || (!hasWorkOrder && line.stage === "en_bodega" && line.arrived >= line.quantity)) && (
          <MetaBadge meta={stageMeta(line.stage, hasWorkOrder)} />
        )}
      </div>
      {/* Quien gestiona o aprueba decide mirando lo que ya hay en la bodega de la faena (sólo lectura). */}
      {line.resolution === "pendiente" && line.freeInWorksite !== null && (
        <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">
          En la bodega de {note.worksiteName}: <span className="font-medium text-[var(--color-text)]">{quantityWithUnit(line.freeInWorksite, line.unit)} {pluralize(line.freeInWorksite, "libre", "libres")}</span>
        </p>
      )}
      {(line.charge?.label || supplier) && (
        <p className="mt-1.5 break-words text-xs text-[var(--color-text-muted)]">
          {line.charge?.label && <>Cargo: <span className="font-medium text-[var(--color-text)]">{line.charge.label}</span></>}
          {line.charge?.label && supplier && " · "}
          {supplier && <>Proveedor sugerido: <span className="font-medium text-[var(--color-text)]">{supplier}</span></>}
        </p>
      )}
      {/* Sin OT lo que llega entra a stock libre de la faena y no se consume contra una reserva: la cadena termina en «Llegó». */}
      <div className="mt-1.5"><LineProgress line={line} usage={hasWorkOrder} /></div>
      {/* Sólo una línea del catálogo tiene producto que mirar; Bodega valida el permiso y la faena igual. */}
      {canOpenBodega && line.productId && (
        <p className="mt-1.5 text-xs">
          <Link href={bodegaProductHref(line.productId, note.worksiteId)} aria-label={`Ver en bodega: ${line.description}`} className={PLAIN_LINK}>Ver en bodega</Link>
        </p>
      )}
      {resolved && <p className="mt-1.5 text-xs text-[var(--color-text-muted)]">{resolved}</p>}
      {line.purchases.length > 0 && (
        <ul aria-label={`Compras de ${line.description}`} className="mt-2 flex flex-col gap-1">
          {line.purchases.map((purchase) => (
            <li key={purchase.requestItemId} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="text-xs text-[var(--color-text-muted)]">Solicitud</span>
              <CodeLink href={canOpenRequests ? `/solicitudes/${purchase.requestId}` : null}>{purchase.requestCode}</CodeLink>
              {/* Al cancelar una solicitud sus ítems quedan «rechazados» en la base: la compra se dice «Cancelada», que es lo que pasó (F111). */}
              {purchase.requestStatus === "cancelled"
                ? <StateBadge state="cancelled" entity="request" size="sm" />
                : <StateBadge state={purchase.status} entity="item" size="sm" />}
              {purchase.orderCode && (
                <>
                  <span className="text-xs text-[var(--color-text-muted)]">OC</span>
                  <CodeLink href={canOpenOrders && purchase.orderId ? `/compras/${purchase.orderId}` : null}>{purchase.orderCode}</CodeLink>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {canAct && (
        <NoteLineActions
          noteId={note.id}
          line={line}
          worksiteName={note.worksiteName}
          buyHref={buyHref}
          stockOptions={note.stockOptions ?? []}
          canManage={note.canManage}
          canApprove={note.canApprove}
          hasWorkOrder={hasWorkOrder}
          inHeader={inHeader}
        />
      )}
    </li>
  )
}

/**
 * Detalle de una nota de pedido: de quién es, para qué orden y equipo, y una fila por línea con su etapa, lo que
 * llegó y se usó, sus compras y —para quien la administra y mientras la línea siga pendiente— las tres salidas:
 * reservar de bodega, comprar o rechazar. Cada línea del catálogo enlaza a Bodega, ya filtrada por el producto y por
 * la faena de la OT, para quien puede abrirla. Las acciones de toda la nota (aceptar, poner en espera, rechazar, reabrir, anular)
 * viven en el encabezado de la página (`NoteHeaderActions`) y el «Historial» cierra la ficha. Con una sola línea pendiente, lo que
 * la cabecera ya ofrece para la nota no se repite en la línea (`lineActionsCoveredByHeader`). Si algo impide anular la nota, el
 * aviso va bajo el encabezado y no dentro de él. Una nota sin OT dice «Sin OT» y el cargo de cada línea, y no ofrece reservar de
 * bodega.
 * Componente de servidor; sólo las acciones son de cliente.
 */
export function PartsNoteDetailView({ note, buyHref, canOpenWorkOrder, canOpenRequests, canOpenOrders, canOpenBodega }: {
  note: PartsNoteForDetail
  buyHref: string | null
  canOpenWorkOrder: boolean
  canOpenRequests: boolean
  canOpenOrders: boolean
  /** `warehouse:view_stock`: el permiso que exige `/bodega`. Sin él, la línea no ofrece el enlace. */
  canOpenBodega: boolean
}) {
  const open = isPartsNoteOpen(note.status)
  const pendingLines = note.lines.filter((line) => line.resolution === "pendiente").length
  const pending = isNotePending({ status: note.status, pendingLines })
  // En espera las líneas no se resuelven (el servidor lo rechaza): se acepta primero. Quien sólo compra ve únicamente «Comprar».
  const canAct = open && note.status !== "en_espera" && (note.canManage || note.canBuy || note.canApprove)
  const inHeader = lineActionsCoveredByHeader(pendingLines, note.actions)
  const arrival = arrivalText(note)
  return (
    <div className="flex flex-col gap-4">
      {/* Quién pide, justo bajo el título de la página. La última acción ya está en «Estado» y en el «Historial» (SIM-NP-2). */}
      <NotePeopleLine requestedByName={note.requestedByName} />
      {note.status === "anulada" && (
        <Callout tone="danger" title="Esta nota está anulada">
          <p>Motivo: {note.voidReason ?? "sin motivo"}</p>
        </Callout>
      )}
      {note.status === "en_espera" && (
        <Callout tone="warning" title="Esta nota está en espera">
          <p>Motivo: {note.holdReason ?? "sin motivo"}</p>
          {(note.canManage || note.canApprove) && <p className="mt-1">Acéptala para seguir resolviendo sus líneas.</p>}
        </Callout>
      )}
      {note.voidBlocker && <VoidBlockerNotice blocker={note.voidBlocker} canOpenRequests={canOpenRequests} canOpenWorkOrder={canOpenWorkOrder} />}
      <SectionCard title="Datos de la nota">
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
          <DetailItem
            layout="stacked"
            label="Estado"
            value={(
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <NoteStatusBadge status={note.status} />
                <span className="text-xs text-[var(--color-text-muted)]" title={formatDateTime(note.statusSince)}>{ageText(note.statusSince)}</span>
                {/* M13: con fecha, destacada; sin ella, en tono de ayuda: avisa que todavía no se sabe, no que todo va bien. */}
                {arrival && <span className={note.estimatedDelivery ? "text-xs font-medium text-[var(--color-text)]" : "text-xs text-[var(--color-text-muted)]"}>{arrival}</span>}
              </span>
            )}
          />
          <DetailItem layout="stacked" label="Destino" value={note.destination === "taller" ? "Taller (insumos o stock del taller)" : "Faena (equipo o reparación)"} />
          <DetailItem
            layout="stacked"
            label="Orden de trabajo"
            value={note.workOrderId ? <CodeLink href={canOpenWorkOrder ? `/mantencion/ot/${note.workOrderId}` : null}>{note.workOrderFolio}</CodeLink> : "Sin OT"}
          />
          {/* Lo que no tiene valor no ocupa fila (UI-NP-23): el equipo sólo si la nota lo tiene. */}
          {note.equipmentCode && <DetailItem layout="stacked" label="Equipo" value={<VehicleIdentity code={note.equipmentCode} plate={note.equipmentPlate} />} />}
          <DetailItem layout="stacked" label="Faena" value={note.worksiteName} />
          {note.externalRef && <DetailItem layout="stacked" label="Referencia externa" value={<span className="font-mono text-sm">{note.externalRef}</span>} />}
          {/* SIM-NP-2: «Urgencia» sólo cuando no es normal. */}
          {(note.equipmentStopped || note.urgent) && (
            <DetailItem
              layout="stacked"
              label="Urgencia"
              value={note.equipmentStopped
                ? (pending ? <NotePriorityFlag kind="detenido" /> : "El equipo estaba detenido esperando estos repuestos")
                : (pending ? <NotePriorityFlag kind="urgente" /> : "Era urgente")}
            />
          )}
          {note.notes && <DetailItem layout="stacked" label="Comentario" value={note.notes} className="sm:col-span-2 xl:col-span-3" />}
        </dl>
      </SectionCard>
      <SectionCard title="Líneas de la nota">
        <ul aria-label="Líneas de la nota" className="flex flex-col gap-3">
          {note.lines.map((line) => (
            <Line
              key={line.id}
              note={note}
              line={line}
              canAct={canAct && line.resolution === "pendiente"}
              inHeader={inHeader}
              buyHref={buyHref}
              canOpenRequests={canOpenRequests}
              canOpenOrders={canOpenOrders}
              canOpenBodega={canOpenBodega}
            />
          ))}
        </ul>
      </SectionCard>
      <NoteHistory events={note.events} />
    </div>
  )
}
