"use client"

import { useId, useState } from "react"
import { equipmentLabel } from "@/lib/mantencion/client/fleet-view"
import { isClosedStatus, type OtView, type OtViews } from "@/lib/mantencion/client/ot-model"
import { OT_STATUS_LABELS, OT_STATUS_TONES, workOrderTypeText } from "@/lib/mantencion/work-order-states"
import { SYNC_LABEL } from "@/lib/mantencion/client/sync-labels"
import { formatDate, todayInChile } from "@/lib/utils"
import { IconChevronDown, IconChevronRight, IconChevronUp } from "./icons"

/**
 * La entrega estimada ya pasó y la OT sigue en taller: se avisa en la tarjeta del inicio y en la hoja.
 * `today` por defecto es hoy en Chile; las fechas son `YYYY-MM-DD`, así que comparar como texto es correcto.
 */
export function entregaVencida(ot: OtView["ot"], today: string = todayInChile()): boolean {
  return ot.status === "en_ejecucion" && ot.entry !== null && ot.entry.estimatedDeliveryDate < today
}

function OtCard({ view, onOpen }: { view: OtView; onOpen: (view: OtView) => void }) {
  const { ot } = view
  const eq = equipmentLabel({ code: ot.equipmentCode, plate: ot.equipmentPlate })
  return (
    <button type="button" className="duerow" style={{ alignItems: "flex-start" }} onClick={() => onOpen(view)}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="c">{eq}</div>
        <div className="d"><span className="mono nw" style={{ fontSize: 14 }}>{ot.folio}</span> · {workOrderTypeText(ot)}</div>
        {ot.entry ? (
          <div className="d">
            Entrega estimada: <span className="nw">{formatDate(ot.entry.estimatedDeliveryDate)}</span>
            {entregaVencida(ot) ? <span className="venc"> · vencida</span> : null}
          </div>
        ) : null}
        {ot.outOfWorksite ? <div className="d">Equipo de otra faena · {ot.currentWorksiteName ?? ot.worksiteName}</div> : null}
        {view.returnedReason ? <div className="d" style={{ color: "var(--err)", fontWeight: 600 }}>Devuelta: {view.returnedReason}</div> : null}
        {view.rejected.length > 0 || view.partsRejected.length > 0 ? <div className="d" style={{ color: "var(--err)", fontWeight: 600 }}>Un cambio no se pudo enviar. Ábrela para verlo.</div> : null}
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, flexShrink: 0 }}>
        <span className={`dtag t-${OT_STATUS_TONES[ot.status]}`}>{OT_STATUS_LABELS[ot.status]}</span>
        {view.pending ? <span className="dtag t-signal">{SYNC_LABEL.pending}</span> : null}
      </div>
      <IconChevronRight />
    </button>
  )
}

/**
 * Un bloque plegable con su botón «rótulo (n)». Sin `count` el rótulo va solo; con `count` en 0 no ocupa lugar.
 * Lo usan «Cerradas recientes» y, en la hoja de la OT, «Datos de la orden».
 */
export function Fold({ id, label, count, defaultOpen = false, children }: { id: string; label: string; count?: number; defaultOpen?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  if (count === 0) return null
  return (
    <div className="sect" style={{ gap: 8 }}>
      <button type="button" className="lnk" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        {label}{count === undefined ? "" : ` (${count})`}{open ? <IconChevronUp /> : <IconChevronDown />}
      </button>
      {open ? <div id={id} className="sect" style={{ gap: 8 }}>{children}</div> : null}
    </div>
  )
}

/**
 * Las OT que esperan a otros (la recepción del equipo y la conformidad de la faena) no le piden nada al mecánico: su hoja sólo
 * trae datos. Van plegadas bajo «Esperando a otros» para que lo que sí le toca quede arriba (SIM-APP-2).
 */
export function isWaitingOnOthers(status: OtView["ot"]["status"]): boolean {
  return status === "trabajo_terminado" || status === "recepcionada"
}

/**
 * Una OT que espera a otros pero tiene algo guardado sólo en el teléfono, o un cambio que la plataforma rechazó, sigue
 * pidiéndole algo al mecánico (mirar que se envíe o rehacerlo): no va plegada.
 */
function waitsQuietly(view: OtView): boolean {
  return isWaitingOnOthers(view.ot.status) && !view.pending && view.rejected.length === 0 && view.partsRejected.length === 0
}

/** Con más abiertas que esto (y al menos dos de más), el inicio muestra las primeras y un «Ver todas (N)». */
export const OT_HOME_LIMIT = 3

/**
 * «Órdenes de trabajo»: las asignadas a mí que piden acción (lo primero), las que esperan a otros («Por recibir», «Por
 * conformidad») y las cerradas recientes, estas dos plegadas. Sin OT no ocupa lugar en el inicio. El mecánico no toma OT:
 * se las asignan.
 *
 * Con `limit`, de las que piden acción se ven las primeras (ya vienen ordenadas por urgencia: en taller, asignadas, entrega
 * más próxima) y un «Ver todas (N)» despliega el resto en el mismo lugar. Si sobraría una sola, se muestran todas.
 */
export function OtSection({ views, onOpen, limit }: { views: OtViews; onOpen: (view: OtView) => void; limit?: number }) {
  const [all, setAll] = useState(false)
  const listId = useId()
  const open = views.mine.filter((view) => !isClosedStatus(view.ot.status) && !waitsQuietly(view))
  const waiting = views.mine.filter(waitsQuietly)
  const closed = views.mine.filter((view) => isClosedStatus(view.ot.status))
  if (views.mine.length === 0) return null
  const capped = limit !== undefined && open.length > limit + 1
  const shown = capped && !all ? open.slice(0, limit) : open
  return (
    <section className="sect" aria-labelledby="h-ot">
      <div className="cap" id="h-ot">Órdenes de trabajo</div>
      {open.length === 0 ? <p className="empty">{waiting.length === 0 ? "No tienes órdenes de trabajo abiertas." : "Ninguna orden te pide algo por ahora."}</p> : (
        <div id={listId} className="sect">
          {shown.map((view) => <OtCard key={view.ot.id} view={view} onOpen={onOpen} />)}
        </div>
      )}
      {capped ? (
        <button type="button" className="lnk" aria-expanded={all} aria-controls={listId} onClick={() => setAll((value) => !value)}>
          {all ? "Ver menos" : `Ver todas (${open.length})`}{all ? <IconChevronUp /> : <IconChevronDown />}
        </button>
      ) : null}
      {/* Sin nada que hacer, lo único que hay son las que esperan a otros: se ven de entrada. */}
      <Fold id="ot-esperando" label="Esperando a otros" count={waiting.length} defaultOpen={open.length === 0}>
        {waiting.map((view) => <OtCard key={view.ot.id} view={view} onOpen={onOpen} />)}
      </Fold>
      <Fold id="ot-cerradas" label="Cerradas recientes" count={closed.length}>
        {closed.map((view) => <OtCard key={view.ot.id} view={view} onOpen={onOpen} />)}
      </Fold>
    </section>
  )
}
