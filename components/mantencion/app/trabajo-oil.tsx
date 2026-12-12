"use client"

import { useState, type Dispatch } from "react"
import type { FlowAction } from "@/lib/mantencion/client/flow"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import { staleIds } from "@/lib/mantencion/client/flow-validate"
import { StaleChip } from "./trabajo-parts"
import { CheckBox, FieldError } from "./ui"

/**
 * «¿Se cambió aceite?» de la correctiva (2026-12-11): sí/no, qué componentes (el catálogo «aceites»: Motor, Transmisión, Corona,
 * Hidráulico) y, por cada uno, cuántos litros se pusieron. Cuenta igual que en una preventiva: una caja reparada que se rellena
 * o 200 L de hidráulico tras cortarse un flexible quedan como cambio de aceite de ese componente, con sus litros.
 * Los filtros y repuestos usados se declaran en «Repuestos» del trabajo, que ya descuenta de bodega cuando hay reserva de la OT.
 */
export function OilField({ draft, dispatch, oils }: { draft: FlowDraft; dispatch: Dispatch<FlowAction>; oils: ReadonlyArray<{ id: string; name: string }> | null }) {
  const [open, setOpen] = useState(false)
  const shown = open || draft.oilIds.length > 0
  const gone = staleIds(draft.oilIds, oils)
  const setLiters = (oilId: string, text: string) =>
    dispatch({ type: "patch", patch: { oilLiters: { ...draft.oilLiters, [oilId]: text.replace(/[^\d,.]/g, "").slice(0, 8) } } })
  const chosen = (oils ?? []).filter((oil) => draft.oilIds.includes(oil.id))

  return (
    <div>
      <div className="lbl" id="aceite-lbl">¿Se cambió aceite?</div>
      <div className="seg" role="group" aria-labelledby="aceite-lbl" style={{ gridTemplateColumns: "1fr 1fr" }}>
        <button type="button" aria-pressed={shown && !draft.noOilChange} onClick={() => { if (draft.noOilChange) dispatch({ type: "noOilChange" }); setOpen(true) }}>Sí, se cambió</button>
        <button type="button" aria-pressed={draft.noOilChange} onClick={() => { if (!draft.noOilChange) dispatch({ type: "noOilChange" }); setOpen(false) }}>No se cambió aceite</button>
      </div>
      <FieldError id="err-oil" message={draft.errors.oil} />
      {shown && !draft.noOilChange ? (
        <>
          <div className="lbl lbl-sm" style={{ marginTop: 12 }}>¿De qué? <small>· puedes marcar varios</small></div>
          <div className="chips" role="group" aria-label="Aceites cambiados">
            {gone.map((id) => <StaleChip key={id} name={draft.idNames?.[id] ?? null} noun="un aceite" onRemove={() => dispatch({ type: "toggleId", field: "oilIds", id })} />)}
            {(oils ?? []).map((oil) => {
              const on = draft.oilIds.includes(oil.id)
              return <button key={oil.id} type="button" className="chip" aria-pressed={on} onClick={() => dispatch({ type: "toggleId", field: "oilIds", id: oil.id, name: oil.name })}><CheckBox on={on} />{oil.name}</button>
            })}
          </div>
          {chosen.map((oil) => (
            <div key={oil.id} style={{ marginTop: 12 }}>
              <label className="lbl lbl-sm" htmlFor={`litros-${oil.id}`}>Litros de {oil.name.toLowerCase()}</label>
              <input id={`litros-${oil.id}`} className={draft.errors.oil && !draft.oilLiters?.[oil.id] ? "inp bad" : "inp"} inputMode="decimal" autoComplete="off" placeholder="Ej: 40"
                style={{ maxWidth: 160 }} value={draft.oilLiters?.[oil.id] ?? ""} aria-describedby={draft.errors.oil ? "err-oil" : undefined}
                onChange={(event) => setLiters(oil.id, event.target.value)} />
            </div>
          ))}
          {chosen.length > 0 ? <p className="hint">¿Usaste filtros u otros repuestos? Agrégalos en «Repuestos» del trabajo: si están reservados para la OT, se descuentan de bodega.</p> : null}
        </>
      ) : null}
    </div>
  )
}
