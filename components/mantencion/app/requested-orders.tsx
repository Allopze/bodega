"use client"

import { equipmentLabel } from "@/lib/mantencion/client/fleet-view"
import type { RequestedOrder, RequestedOrderState } from "@/lib/mantencion/client/requests-model"
import { shortWhen } from "@/lib/mantencion/client/home-model"
import { useAppData } from "./app-context"

const TONE: Record<RequestedOrderState, string> = {
  por_enviar: "t-signal",
  enviando: "t-signal",
  falta_entrar: "t-signal",
  esperando_ot: "t-info",
  ya_pedida: "t-info",
}

/**
 * «Esperando OT» (MEC-OT-REQ): las OT que el mecánico pidió desde el teléfono y que la jefatura todavía no asigna, junto a las
 * que aún están por enviarse. Cada una dice en palabras dónde va (nunca sólo en color) y qué se espera; al asignarse, la OT
 * pasa a «Órdenes de trabajo» y el pedido deja de listarse. Sin pedidos no ocupa lugar.
 */
export function RequestedOrdersSection({ orders }: { orders: RequestedOrder[] }) {
  const { now } = useAppData()
  if (orders.length === 0) return null
  return (
    <section className="sect" aria-labelledby="h-pedidas">
      <div className="cap" id="h-pedidas">{orders.length === 1 ? "OT pedida" : "OT pedidas"}</div>
      {orders.map((order) => (
        <div key={order.id} className="trow" style={{ alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="mono nw" style={{ fontWeight: 600, fontSize: 15 }}>{equipmentLabel({ code: order.equipmentCode, plate: order.equipmentPlate })}</div>
            <div style={{ fontSize: 15, marginTop: 3, overflowWrap: "anywhere" }}>«{order.text}»</div>
            <div style={{ fontSize: 15, color: "var(--gr)", marginTop: 3 }}>
              {order.folio ? <><span className="mono nw" style={{ fontSize: 14 }}>{order.folio}</span> · </> : null}
              {shortWhen(order.createdAt, now)}
            </div>
            <div className="hint" style={{ margin: "2px 0 0" }}>{order.detail}</div>
          </div>
          <span className={`dtag ${TONE[order.state]}`} style={{ flexShrink: 0 }}>{order.label}</span>
        </div>
      ))}
    </section>
  )
}
