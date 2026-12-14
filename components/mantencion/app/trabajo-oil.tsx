"use client"

import { useState, type Dispatch } from "react"
import type { FlowAction } from "@/lib/mantencion/client/flow"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import { staleIds } from "@/lib/mantencion/client/flow-validate"
import { frequentLiters, litersText } from "@/lib/mantencion/client/oil-liters"
import { StaleChip } from "./trabajo-parts"
import { useFleetHistory } from "./use-history"
import { CheckBox, FieldError } from "./ui"

/**
 * «¿Se cambió aceite?» de la correctiva (2026-12-11): sí/no, qué componentes (el catálogo «aceites»: Motor, Transmisión, Corona,
 * Hidráulico) y, por cada uno, cuántos litros se pusieron. Cuenta igual que en una preventiva: una caja reparada que se rellena
 * o 200 L de hidráulico tras cortarse un flexible quedan como cambio de aceite de ese componente, con sus litros.
 * Los filtros y repuestos usados se declaran en «Repuestos» del trabajo, que ya descuenta de bodega cuando hay reserva de la OT.
 *
 * Los litros se piden junto a la casilla de cada componente (no después de toda la lista) y, si este equipo ya cambió ese aceite
 * antes, con un toque se ponen los litros de otras veces (F62). Los litros siguen siendo obligatorios: es la evidencia del cambio.
 */
export function OilField({ draft, dispatch, oils, vehicleId }: { draft: FlowDraft; dispatch: Dispatch<FlowAction>; oils: ReadonlyArray<{ id: string; name: string }> | null; vehicleId: string | null }) {
  const [open, setOpen] = useState(false)
  const { byVehicle } = useFleetHistory()
  const history = vehicleId ? byVehicle?.[vehicleId] ?? null : null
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
          <div className="oils" role="group" aria-label="Aceites cambiados">
            {gone.map((id) => <StaleChip key={id} name={draft.idNames?.[id] ?? null} noun="un aceite" onRemove={() => dispatch({ type: "toggleId", field: "oilIds", id })} />)}
            {(oils ?? []).map((oil) => {
              const on = draft.oilIds.includes(oil.id)
              const typed = draft.oilLiters?.[oil.id] ?? ""
              const suggestions = on ? frequentLiters(history, oil.name) : []
              return (
                <div key={oil.id} className={on ? "oil on" : "oil"}>
                  <button type="button" className="chip" aria-pressed={on} onClick={() => dispatch({ type: "toggleId", field: "oilIds", id: oil.id, name: oil.name })}><CheckBox on={on} />{oil.name}</button>
                  {on ? (
                    <>
                      <div>
                        <label className="lbl lbl-sm" htmlFor={`litros-${oil.id}`}>Litros de {oil.name.toLowerCase()}</label>
                        <input id={`litros-${oil.id}`} className={draft.errors.oil && !typed ? "inp bad" : "inp"} inputMode="decimal" autoComplete="off" placeholder="Ej: 40"
                          style={{ maxWidth: 160 }} value={typed} aria-describedby={draft.errors.oil ? "err-oil" : undefined}
                          onChange={(event) => setLiters(oil.id, event.target.value)} />
                      </div>
                      {suggestions.length > 0 ? (
                        <div className="chips" role="group" aria-label={`Litros de otras veces de ${oil.name.toLowerCase()}`}>
                          {suggestions.map((liters) => (
                            <button key={liters} type="button" className="chip xs" aria-pressed={typed === litersText(liters)} onClick={() => setLiters(oil.id, litersText(liters))}>{litersText(liters)} L</button>
                          ))}
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </div>
              )
            })}
          </div>
          {chosen.length > 0 ? <p className="hint">¿Usaste filtros u otros repuestos? Agrégalos en «Repuestos» del trabajo: si están reservados para la OT, se descuentan de bodega.</p> : null}
        </>
      ) : null}
    </div>
  )
}
