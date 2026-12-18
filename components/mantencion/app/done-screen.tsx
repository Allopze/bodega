"use client"

import { useState } from "react"
import type { QueueRecordItem } from "@/lib/mantencion/client/types"
import { findWorkOrder } from "@/lib/mantencion/client/ot-model"
import { isRetrying } from "@/lib/mantencion/client/home-model"
import { SYNC_DETAIL } from "@/lib/mantencion/client/sync-labels"
import { useAppData } from "./app-context"
import { useHistoryLayer } from "./dialog"
import { IconAlert, IconCheckBig, IconClockBig } from "./icons"

/** Lo que dibuja el círculo de «Registro guardado»: check, alerta o reloj. */
function outcomeOf(item: QueueRecordItem): "sent" | "rejected" | "waiting" {
  return item.status === "sent" ? "sent" : item.status === "rejected" ? "rejected" : "waiting"
}

/** «Registro guardado»: el folio (o «Folio pendiente»), cómo va el envío y qué sigue. */
export function DoneScreen({ itemId, onHome, onStartOther }: {
  itemId: string
  onHome: () => void
  onStartOther: (kind: "P" | "C", vehicleId: string) => void
}) {
  const { queue, stored, online } = useAppData()
  // «Atrás» vuelve al inicio, como el botón (UI-APP-2).
  useHistoryLayer(true, () => { onHome(); return false })
  const item = queue.find((entry): entry is QueueRecordItem => entry.type === "record" && entry.id === itemId)
  // Cómo apareció la pantalla (enviado, rechazado o en camino). Si el desenlace cambia con ella abierta (pendiente → enviado), el
  // ícono nuevo se funde y el círculo cambia de color con transición (`.arrived`); si ya llegó enviado, sólo se dibuja el check.
  // Pasar de «pendiente» a «enviando» no cambia el ícono, así que no cuenta.
  const [firstOutcome] = useState(item ? outcomeOf(item) : null)
  if (!item) {
    return (
      <div className="scr">
        <div className="saved"><h1 className="h2">Registro guardado</h1></div>
        <div className="foot"><button type="button" className="btnp" onClick={onHome}>Volver al inicio</button></div>
      </div>
    )
  }
  const { summary } = item
  const linkedOt = item.payload.workOrderId ? findWorkOrder(stored?.catalog, item.payload.workOrderId) : null
  const other = summary.kind === "P" ? "C" : "P"
  const arrived = outcomeOf(item) !== firstOutcome
  const sent = item.status === "sent"
  const rejected = item.status === "rejected"
  // Con señal y la plataforma sin contestar, lo dice así: «cuando vuelva la señal» no es lo que pasa (UI-APP-6).
  const retrying = isRetrying(item)
  const message = sent
    ? "Ya llegó a la plataforma."
    : rejected
      ? `La plataforma no lo aceptó: ${item.rejection?.message ?? "revisa los datos"}. Sigue guardado: lo corriges desde el inicio.`
      : item.status === "sending"
        ? "Enviando a la plataforma…"
        : item.status === "needs_login"
          ? "Está guardado en el teléfono. Entra de nuevo desde el inicio para enviarlo."
          : retrying && online
            ? SYNC_DETAIL.retrying
            : "Está guardado en el teléfono. Se enviará solo cuando vuelva la señal."

  return (
    <div className="scr">
      <div className="saved">
        <div className={`circ${sent ? "" : rejected ? " rej" : " pend"}${arrived ? " arrived" : ""}`}>{sent ? <IconCheckBig /> : rejected ? <IconAlert /> : <IconClockBig />}</div>
        <h1 className="h2">Registro guardado</h1>
        <div className="mono nw" style={{ fontSize: 15, fontWeight: 600 }}>{item.folio ?? "Folio pendiente"} · {summary.equipmentCode}</div>
        <p role="status">{message}</p>
        {item.payload.workOrderId ? <p className="hint">Quedó enlazado a {linkedOt?.folio ?? "la orden de trabajo"}. Cuando termines todo, ciérrala desde «Órdenes de trabajo».</p> : null}
        {item.warnings.map((warning) => <p key={warning.code + (warning.recordId ?? "")} className="hint">{warning.message}</p>)}
      </div>
      <div className="foot" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <button type="button" className="btnp" onClick={onHome}>Volver al inicio</button>
        {item.payload.workOrderId ? null : <button type="button" className="btns wide" onClick={() => onStartOther(other, summary.vehicleId)}>Registrar {other === "P" ? "preventiva" : "correctiva"} en {summary.equipmentCode}</button>}
      </div>
    </div>
  )
}
