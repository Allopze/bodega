"use client"

import { useId, useState, type ReactNode } from "react"
import { quantityPreview } from "@/lib/mantencion/quantity"
import { discardRejectedNote } from "@/lib/mantencion/client/queue"
import { partStatusText, qtyText, type OtPartLine, type OtPartStage, type OtView } from "@/lib/mantencion/client/ot-model"
import { SYNC_DETAIL, SYNC_LABEL } from "@/lib/mantencion/client/sync-labels"
import { useAppActions } from "./app-context"
import { PartsNoteSheet } from "./parts-note-sheet"
import { Banner } from "./ui"

/** Un ícono por etapa, siempre decorativo: la etapa ya va dicha con texto. Lo comparte «Mis notas». */
export function StageIcon({ line }: { line: { stage: OtPartStage; used: number } }) {
  let paths: ReactNode
  if (line.stage === "por_enviar") paths = <><path d="M12 16V4" /><path d="M7 9l5-5 5 5" /><path d="M5 20h14" /></>
  else if (line.stage === "pedido") paths = <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>
  else if (line.stage === "en_compra") paths = <><path d="M3 4h2l2.4 10.2a1 1 0 0 0 1 .8h8.2a1 1 0 0 0 1-.8L19 8H6" /><circle cx="9" cy="19" r="1.2" /><circle cx="17" cy="19" r="1.2" /></>
  else if (line.stage === "rechazado") paths = <><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" /></>
  else if (line.used > 0) paths = <path d="M20 6L9 17l-5-5" />
  else paths = <><path d="M21 8l-9-5-9 5v8l9 5 9-5z" /><path d="M3 8l9 5 9-5" /><path d="M12 13v8" /></>
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths}</svg>
  )
}

function PartRow({ line }: { line: OtPartLine }) {
  const status = partStatusText(line)
  // La unidad concuerda con la cantidad («2 bidones», «1,5 litros»), igual que en la web (UI-NP-9).
  const amount = line.unit && line.unit !== "unidad" ? quantityPreview(line.quantity, line.unit) : qtyText(line.quantity)
  return (
    <li className="prow">
      <span className={`pico ${status.tone}`} aria-hidden="true"><StageIcon line={line} /></span>
      <div className="prtxt">
        <div className="prname"><span className="prq">{amount}</span> <span>{line.description}</span></div>
        <div className={`pst ${status.tone}`}>{status.label}</div>
        {status.detail ? <div className="hint" style={{ marginTop: 0 }}>{status.detail}</div> : null}
        {line.noteCode ? <div className="prnp">{line.noteCode}</div> : null}
      </div>
    </li>
  )
}

/** La OT tiene algo que mostrar en «Repuestos» (líneas pedidas o un pedido rechazado), no sólo el botón para pedir. Sin eso no hay tarjeta. */
export function hasPartsContent(view: Pick<OtView, "partsLines" | "partsRejected">): boolean {
  return view.partsLines.length > 0 || view.partsRejected.length > 0
}

/**
 * El pedido de repuestos de la hoja de la OT: si la hoja de «Pedir repuestos» está abierta y si ya se guardó uno en esta
 * visita. Lo lleva la hoja de la OT (no la tarjeta) porque «Pedir repuestos» puede estar en dos lugares —la barra fija
 * mientras el equipo está en taller y la tarjeta o «Más acciones» en el resto de las etapas— y los dos abren la misma hoja.
 */
export function useOtPartsRequest() {
  const [asking, setAsking] = useState(false)
  const [saved, setSaved] = useState(false)
  const { toast } = useAppActions()
  return {
    asking,
    saved,
    open: () => { setSaved(false); setAsking(true) },
    close: () => setAsking(false),
    // El aviso breve además del de la tarjeta: al llegar la primera línea, la tarjeta aparece en otro lugar de la hoja.
    done: () => { setAsking(false); setSaved(true); toast(SAVED_TEXT) },
  }
}
export type OtPartsRequest = ReturnType<typeof useOtPartsRequest>

/** El botón «Pedir repuestos». Con la OT asignada o en ejecución a esta persona; en otro caso no hay nada que pedir. */
export function AskPartsButton({ request, className = "btns wide" }: { request: OtPartsRequest; className?: string }) {
  return <button type="button" className={className} onClick={request.open}>Pedir repuestos</button>
}

/** La hoja de «Pedir repuestos» de esta OT, abierta mientras `request.asking`. */
export function OtPartsSheet({ view, request }: { view: OtView; request: OtPartsRequest }) {
  return request.asking ? <PartsNoteSheet view={view} onClose={request.close} onSaved={request.done} /> : null
}

/**
 * «Repuestos» de la OT: lo que el mecánico pidió y en qué va (pedido, en compra, llegó, usado o rechazado), con
 * lo que aún está en el teléfono como «por enviar». Con la OT asignada o en ejecución se puede pedir más, salvo que la
 * hoja ya lo ofrezca en su barra fija (`askInFooter`).
 *
 * La hoja de la OT la monta sólo cuando hay algo que mostrar (`hasPartsContent` o un pedido recién guardado): sin nada
 * pedido no hay tarjeta y «Pedir repuestos» queda entre sus otras acciones.
 */
export function OtPartsSection({ view, request, askInFooter = false }: { view: OtView; request: OtPartsRequest; askInFooter?: boolean }) {
  const heading = useId()
  const { partsLines, partsRejected, flags } = view
  return (
    <section className="card" aria-labelledby={heading} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="cap" id={heading}>Repuestos</div>
      {request.saved ? <Banner tone="ok">{SAVED_TEXT}</Banner> : null}
      {partsRejected.map((rejected) => (
        <Banner key={rejected.id} action={<button type="button" className="lnk" onClick={() => { void discardRejectedNote(rejected.id) }}>Entendido</button>}>
          <strong>{SYNC_LABEL.rejected}: pedido de repuestos</strong>
          <div>{rejected.message}</div>
        </Banner>
      ))}
      {partsLines.length > 0 ? <ul className="prlist">{partsLines.map((line) => <PartRow key={line.key} line={line} />)}</ul> : null}
      {flags.canRequestParts && !askInFooter ? <AskPartsButton request={request} /> : null}
    </section>
  )
}

/** Un solo texto para lo guardado sin enviar, el mismo de «Mis notas» y de «OT pedida» (SIM-APP-4). */
const SAVED_TEXT = SYNC_DETAIL.pending
