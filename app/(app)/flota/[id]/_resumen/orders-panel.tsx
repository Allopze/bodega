"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft, Plus } from "@phosphor-icons/react"
import { NotePriorityFlag, NoteStatusBadge } from "@/components/mantencion/jefatura/notas-pedido/note-status-badge"
import { OT_STATE_META } from "@/components/mantencion/jefatura/ot/ot-labels"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { equipmentSystemLabel, equipmentSystemsText, type EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import { formatReading } from "@/lib/mantencion/format"
import { NOTE_STATUS_DETAIL } from "@/lib/mantencion/parts-note-status"
import type { MantUnit } from "@/lib/mantencion/types"
import { isStoppingEquipment } from "@/lib/mantencion/work-order-states"
import type { EquipmentOpenOrder, EquipmentSystemWork } from "@/lib/services/mantencion/equipment-open-orders"
import type { EquipmentNote } from "@/lib/services/mantencion/equipment-parts"
import { formatDate } from "@/lib/utils"
import { capitalize, createOrderLabel, orderTiming } from "./overview-model"

const ROW = "my-1 block w-full rounded-[var(--radius-md)] px-2 py-2 text-left transition-colors hover:bg-[var(--color-surface-2)]"
const MUTED = "text-xs text-[var(--color-text-muted)]"

/** «Manguera de turbo», o «Manguera de turbo y 2 repuestos más». */
function partsText(note: EquipmentNote): string {
  const [first, ...rest] = note.lines
  if (!first) return "Repuestos"
  return rest.length === 0 ? first.description : `${first.description} y ${rest.length === 1 ? "1 repuesto más" : `${rest.length} repuestos más`}`
}

function OrderHeading({ order }: { order: EquipmentOpenOrder }) {
  return (
    <span className="flex items-start justify-between gap-3">
      <span className="line-clamp-3 min-w-0 text-sm font-medium text-[var(--color-text)] [overflow-wrap:anywhere]">{order.problem}</span>
      <MetaBadge meta={OT_STATE_META[order.status]} className="shrink-0" />
    </span>
  )
}

function OrderMeta({ parts, children }: { parts: Array<string | null>; children?: React.ReactNode }) {
  return <span className={`mt-0.5 flex flex-wrap items-center gap-x-2 ${MUTED}`}><span>{capitalize(parts.filter(Boolean).join(" · "))}</span>{children}</span>
}

/** Todas las órdenes abiertas y los repuestos en camino. Tocar una orden muestra su parte en el camión; si no dice cuál, la abre. */
export function OrdersPanel({ headingRef, orders, notes, tracked, onHighlight, onSelect, onCreate }: {
  headingRef: React.Ref<HTMLHeadingElement>
  orders: EquipmentOpenOrder[]
  notes: EquipmentNote[]
  tracked: boolean
  onHighlight: (system: EquipmentSystem | null) => void
  onSelect: (system: EquipmentSystem) => void
  /** Sin ella, quien mira no puede pedir órdenes. */
  onCreate?: () => void
}) {
  return (
    <>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 ref={headingRef} tabIndex={-1} className="text-h3 text-[var(--color-text)] outline-none">
          Órdenes abiertas{orders.length > 0 && <span className="ml-2 font-normal tabular-nums text-[var(--color-text-muted)]">{orders.length}</span>}
        </h2>
        {onCreate && <Button size="sm" variant="primary" className="max-sm:hidden" aria-haspopup="dialog" onClick={onCreate}><Plus size={14} className="mr-1.5" aria-hidden />Crear orden</Button>}
      </div>
      {orders.length === 0 ? <p className="text-sm text-[var(--color-text-muted)]">Este equipo no tiene trabajos pendientes.</p> : (
        <ul className="-mx-2">
          {orders.map((order) => {
            const first = order.systems[0]
            const stopped = isStoppingEquipment(order) && <NotePriorityFlag kind="detenido" />
            return (
              <li key={order.id} className="border-b border-[var(--color-border)] last:border-b-0">
                {first ? (
                  <button
                    type="button"
                    className={ROW}
                    onPointerEnter={(event) => { if (event.pointerType !== "touch") onHighlight(first) }}
                    onPointerLeave={() => onHighlight(null)}
                    onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) onHighlight(first) }}
                    onBlur={() => onHighlight(null)}
                    onClick={() => onSelect(first)}
                  >
                    <OrderHeading order={order} />
                    <OrderMeta parts={[equipmentSystemsText(order.systems, { tracked }), orderTiming(order), order.mechanicName ?? "sin asignar"]}>{stopped}</OrderMeta>
                  </button>
                ) : (
                  <Link href={`/mantencion/ot/${order.id}`} className={ROW}>
                    <OrderHeading order={order} />
                    <OrderMeta parts={["sin parte indicada", orderTiming(order), order.mechanicName ?? "sin asignar"]}>{stopped}</OrderMeta>
                  </Link>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {notes.length > 0 && (
        <>
          <h3 className="mt-5 text-eyebrow">Repuestos pedidos</h3>
          <ul className="divide-y divide-[var(--color-border)]">
            {notes.map((note) => (
              <li key={note.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm text-[var(--color-text)] [overflow-wrap:anywhere]">{partsText(note)}</p>
                  <p className={`mt-0.5 ${MUTED}`}>
                    <Link href={`/mantencion/notas-pedido/${note.id}`} className="font-mono font-semibold text-[var(--color-primary-ink)] underline-offset-2 hover:underline">{note.code}</Link> · {NOTE_STATUS_DETAIL[note.status]}
                  </p>
                </div>
                <NoteStatusBadge status={note.status} />
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

const WORKS_SHOWN = 3

/** Una parte del equipo: sus órdenes abiertas, lo último que se le hizo y «Crear orden» con la parte ya elegida. */
export function SystemPanel({ headingRef, system, tracked, orders, notes, works, unit, historyHref, onBack, onCreate }: {
  headingRef: React.Ref<HTMLHeadingElement>
  system: EquipmentSystem
  tracked: boolean
  orders: EquipmentOpenOrder[]
  notes: EquipmentNote[]
  works: EquipmentSystemWork[]
  unit: MantUnit
  historyHref: string
  onBack: () => void
  onCreate?: () => void
}) {
  const shown = works.slice(0, WORKS_SHOWN)
  return (
    <div className="animate-in fade-in-0 duration-(--duration-default) motion-reduce:animate-none">
      <button type="button" onClick={onBack} className="-ml-1 inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-sm)] px-1 text-xs font-medium text-[var(--color-primary-ink)] underline-offset-4 hover:underline pointer-coarse:min-h-11">
        <ArrowLeft size={14} weight="bold" aria-hidden />Todas las órdenes
      </button>
      <h2 ref={headingRef} tabIndex={-1} className="mt-1 text-h2 text-[var(--color-text)] outline-none">{equipmentSystemLabel(system, { tracked })}</h2>
      {orders.length === 0 && <p className="mt-1 text-sm text-[var(--color-text-muted)]">Sin órdenes abiertas.</p>}
      {orders.map((order) => (
        <div key={order.id} className="mt-3 rounded-[var(--radius-lg)] border border-[var(--color-border)] p-3.5">
          <OrderHeading order={order} />
          <OrderMeta parts={[orderTiming(order), order.mechanicName ?? "sin asignar"]}>
            {isStoppingEquipment(order) && <NotePriorityFlag kind="detenido" />}
          </OrderMeta>
          {order.estimatedDelivery && <p className="mt-2 border-t border-[var(--color-border)] pt-2 text-xs">Entrega estimada: <span className="font-semibold">{formatDate(order.estimatedDelivery)}</span></p>}
          {notes.filter((note) => note.workOrderId === order.id).map((note) => (
            <p key={note.id} className="mt-2 flex items-center justify-between gap-3 border-t border-[var(--color-border)] pt-2 text-xs">
              <span className="min-w-0 [overflow-wrap:anywhere]">{partsText(note)}</span><NoteStatusBadge status={note.status} />
            </p>
          ))}
          <Button asChild variant="secondary" size="sm" className="mt-3 w-full"><Link href={`/mantencion/ot/${order.id}`}>Abrir {order.folio}</Link></Button>
        </div>
      ))}
      <h3 className="mt-4 text-eyebrow">Últimos trabajos</h3>
      {shown.length === 0 ? (
        // Lo anterior a esta ficha no dice en qué parte fue: no se afirma que no haya habido trabajos.
        <p className="py-2 text-sm text-[var(--color-text-muted)]">
          Ninguno indica esta parte todavía. <Link href={historyHref} className="font-medium text-[var(--color-primary-ink)] underline-offset-4 hover:underline">Ver todo el historial</Link>
        </p>
      ) : (
        <ul className="divide-y divide-[var(--color-border)]">
          {shown.map((work) => (
            <li key={work.id} className="py-2.5">
              <Link href={`/mantencion/ot/${work.id}`} className="line-clamp-2 text-sm text-[var(--color-text)] underline-offset-4 [overflow-wrap:anywhere] hover:underline">{work.description}</Link>
              <p className={`mt-0.5 ${MUTED}`}>{[formatDate(work.date), work.reading === null ? null : formatReading(work.reading, unit)].filter(Boolean).join(" · ")}</p>
            </li>
          ))}
        </ul>
      )}
      {onCreate && (
        <Button variant={orders.length ? "ghost" : "primary"} size="sm" className="mt-2 w-full" aria-haspopup="dialog" onClick={onCreate}>
          <Plus size={14} className="mr-1.5" aria-hidden />{orders.length ? "Crear otra orden" : createOrderLabel(system, tracked)}
        </Button>
      )}
    </div>
  )
}
