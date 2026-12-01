"use client"

import { useState, type Dispatch } from "react"
import type { FleetRow } from "@/lib/mantencion/client/fleet-view"
import type { FlowAction } from "@/lib/mantencion/client/flow"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import { staleChoices, staleIds, staleMessage } from "@/lib/mantencion/client/flow-validate"
import { availablePartsFor, findWorkOrder } from "@/lib/mantencion/client/ot-model"
import { todayInChile } from "@/lib/utils"
import { useAppData } from "./app-context"
import { EquipmentSummary } from "./step-lectura"
import { JobsField } from "./trabajo-jobs"
import { DriversField, StaleChip } from "./trabajo-parts"
import { CheckBox, FieldError } from "./ui"

/**
 * Paso 3 (correctiva): qué se hizo, quién, con qué, cuánto tardó y en qué quedó el equipo. Las fotos van en el paso siguiente.
 * Lo que no siempre aplica va plegado (crítica 2026-12-01, R5): los aceites tras «¿Se cambió aceite?» y el Nº de OT en papel
 * tras un enlace. Conductores y taller siguen a la vista porque son obligatorios.
 */
export function StepTrabajo({ draft, dispatch, row }: { draft: FlowDraft; dispatch: Dispatch<FlowAction>; row: FleetRow }) {
  const { stored, account, queue } = useAppData()
  const catalog = stored?.catalog
  const { errors } = draft
  const mechanics = (catalog?.mechanics ?? []).filter((mechanic) => mechanic.id !== account.userId)
  const today = todayInChile()
  // Con una OT, ella lleva el taller (ingreso y salida): no se pregunta «¿queda en taller?» ni se pide el Nº del papel.
  const ready = Boolean(catalog)
  const lists = catalog ?? null
  // Lo elegido que jefatura desactivó: el aviso del ejecutor se ve de entrada, no sólo al tocar «Continuar».
  const goneExecutor = staleChoices(draft, lists).find((choice) => choice.kind === "mechanic" || choice.kind === "workshop")
  const goneOils = staleIds(draft.oilIds, lists ? lists.oils : null)
  const linked = draft.workOrderId ? (findWorkOrder(catalog, draft.workOrderId)?.folio ?? "Orden de trabajo") : null
  // Lo reservado para la OT y sin usar (ADR mantención 0001): sólo con una OT; sin ella no hay de dónde sacar repuestos de bodega.
  const available = draft.workOrderId ? availablePartsFor(catalog, queue, account.userId, draft.workOrderId) : []
  // Lo opcional se pliega (R5) pero nunca esconde lo ya ingresado: un borrador con aceites o con Nº de OT en papel lo muestra abierto.
  const [oilOpen, setOilOpen] = useState(false)
  const [paperOpen, setPaperOpen] = useState(false)
  const oilShown = oilOpen || draft.oilIds.length > 0
  const paperShown = paperOpen || draft.workOrder.trim() !== ""

  /** El nombre del recién elegido, para poder decir «Quita “X”» si deja de estar disponible. */
  const named = (list: ReadonlyArray<{ id: string; name: string }>, id: string): Pick<Partial<FlowDraft>, "idNames"> => {
    const name = list.find((item) => item.id === id)?.name
    return name ? { idNames: { ...draft.idNames, [id]: name } } : {}
  }

  return (
    <>
      <EquipmentSummary row={row} />
      <JobsField draft={draft} dispatch={dispatch} workTypes={catalog?.workTypes ?? []} ready={ready} partsAvailable={available} />

      <div>
        <div className="lbl">¿Quién hizo el trabajo?</div>
        <div className="seg" role="group" aria-label="Quién hizo el trabajo" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
          {([["yo", "Yo"], ["otro_mecanico", "Otro mecánico"], ["externo", "Taller externo"]] as const).map(([kind, label]) => (
            <button key={kind} type="button" aria-pressed={draft.executorKind === kind} onClick={() => dispatch({ type: "patch", patch: { executorKind: kind } })}>{label}</button>
          ))}
        </div>
        {draft.executorKind === "otro_mecanico" ? (
          <div style={{ marginTop: 12 }}>
            <label className="lbl" htmlFor="otroMec">Mecánico</label>
            <select id="otroMec" className={errors.executor ? "inp bad" : "inp"} aria-invalid={Boolean(errors.executor)} aria-describedby={errors.executor ? "err-executor" : undefined} value={mechanics.some((mechanic) => mechanic.id === draft.executorUserId) ? draft.executorUserId : ""} onChange={(event) => dispatch({ type: "patch", patch: { executorUserId: event.target.value, ...named(mechanics, event.target.value) } })}>
              <option value="">Elige…</option>
              {mechanics.map((mechanic) => <option key={mechanic.id} value={mechanic.id}>{mechanic.name}</option>)}
            </select>
            {mechanics.length === 0 ? <p className="hint" style={{ margin: "6px 0 0" }}>No hay otros mecánicos con la app en estas faenas.</p> : null}
          </div>
        ) : null}
        {draft.executorKind === "externo" ? (
          <div style={{ marginTop: 12 }}>
            <label className="lbl" htmlFor="taller">Taller externo</label>
            <select id="taller" className={errors.executor ? "inp bad" : "inp"} aria-invalid={Boolean(errors.executor)} aria-describedby={errors.executor ? "err-executor" : undefined} value={(catalog?.workshops ?? []).some((workshop) => workshop.id === draft.executorWorkshopId) ? draft.executorWorkshopId : ""} onChange={(event) => dispatch({ type: "patch", patch: { executorWorkshopId: event.target.value, ...named(catalog?.workshops ?? [], event.target.value) } })}>
              <option value="">Elige…</option>
              {(catalog?.workshops ?? []).map((workshop) => <option key={workshop.id} value={workshop.id}>{workshop.name}</option>)}
            </select>
            {(catalog?.workshops ?? []).length === 0 ? <p className="hint" style={{ margin: "6px 0 0" }}>No hay talleres externos cargados.</p> : null}
          </div>
        ) : null}
        {goneExecutor ? <p className="hint" role="status">{staleMessage(goneExecutor)}</p> : null}
        <FieldError id="err-executor" message={errors.executor} />
      </div>

      {/* Aceite tras una pregunta (crítica 2026-12-01, R5): las variedades se muestran sólo si se cambió. La respuesta sigue
          siendo obligatoria, como antes: o los aceites, o «No se cambió aceite». */}
      <div>
        <div className="lbl" id="aceite-lbl">¿Se cambió aceite?</div>
        <div className="seg" role="group" aria-labelledby="aceite-lbl" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <button type="button" aria-pressed={oilShown && !draft.noOilChange} onClick={() => { if (draft.noOilChange) dispatch({ type: "noOilChange" }); setOilOpen(true) }}>Sí, se cambió</button>
          <button type="button" aria-pressed={draft.noOilChange} onClick={() => { if (!draft.noOilChange) dispatch({ type: "noOilChange" }); setOilOpen(false) }}>No se cambió aceite</button>
        </div>
        <FieldError id="err-oil" message={errors.oil} />
        {oilShown && !draft.noOilChange ? (
          <>
            <div className="lbl lbl-sm" style={{ marginTop: 12 }}>Cuáles <small>· puedes marcar varios</small></div>
            <div className="chips" role="group" aria-label="Aceites cambiados">
              {goneOils.map((id) => <StaleChip key={id} name={draft.idNames?.[id] ?? null} noun="un aceite" onRemove={() => dispatch({ type: "toggleId", field: "oilIds", id })} />)}
              {(catalog?.oils ?? []).map((oil) => {
                const on = draft.oilIds.includes(oil.id)
                return <button key={oil.id} type="button" className="chip" aria-pressed={on} onClick={() => dispatch({ type: "toggleId", field: "oilIds", id: oil.id, name: oil.name })}><CheckBox on={on} />{oil.name}</button>
              })}
            </div>
          </>
        ) : null}
      </div>

      <div>
        <label className="lbl" htmlFor="trab">Trabajo realizado</label>
        <textarea id="trab" className={errors.description ? "inp bad" : "inp"} rows={3} value={draft.description} maxLength={4000} placeholder="Qué se hizo y por qué" aria-invalid={Boolean(errors.description)} aria-describedby={errors.description ? "err-description" : undefined}
          onChange={(event) => dispatch({ type: "patch", patch: { description: event.target.value } })} />
        <FieldError id="err-description" message={errors.description} />
      </div>

      {linked ? (
        <div>
          <div className="lbl" id="ot-chip-lbl">Orden de trabajo</div>
          <div role="group" aria-labelledby="ot-chip-lbl"><span className="dtag p mono nw" style={{ fontSize: 14 }}>{linked}</span></div>
          <p className="hint">Este trabajo queda enlazado a la OT. El ingreso y la salida de taller se registran en la OT.</p>
        </div>
      ) : paperShown ? (
        <div>
          <label className="lbl" htmlFor="orden">Nº de OT en papel <small>· si tiene</small></label>
          <input id="orden" className="inp" value={draft.workOrder} maxLength={60} autoComplete="off" onChange={(event) => dispatch({ type: "patch", patch: { workOrder: event.target.value } })} />
        </div>
      ) : (
        // Opcional y poco usado: plegado tras un enlace; con un número ya escrito (borrador) se ve abierto.
        <button type="button" className="lnk" aria-expanded={false}
          onClick={() => { setPaperOpen(true); requestAnimationFrame(() => document.getElementById("orden")?.focus()) }}>Agregar Nº de OT en papel</button>
      )}

      <DriversField draft={draft} dispatch={dispatch} drivers={catalog?.drivers ?? []} ready={ready} />

      {linked ? null : <div className="card">
        <div className="lbl" id="taller-lbl">¿El equipo sigue en taller?</div>
        <div className="seg" role="group" aria-labelledby="taller-lbl" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <button type="button" aria-pressed={draft.inWorkshop === true} onClick={() => dispatch({ type: "patch", patch: { inWorkshop: true } })}>Sí, sigue</button>
          <button type="button" aria-pressed={draft.inWorkshop === false} onClick={() => dispatch({ type: "patch", patch: { inWorkshop: false } })}>No, ya salió</button>
        </div>
        <FieldError id="err-workshop" message={errors.workshop} />
        {draft.inWorkshop ? (
          <>
            <label className="lbl" htmlFor="ingreso" style={{ marginTop: 12 }}>Entró a taller el</label>
            <input id="ingreso" type="date" className="inp" value={draft.workshopEntryDate} max={today} onChange={(event) => dispatch({ type: "patch", patch: { workshopEntryDate: event.target.value } })} />
            <label className="lbl" htmlFor="motivo" style={{ marginTop: 12 }}>¿Por qué sigue en taller?</label>
            <textarea id="motivo" className={errors.workshopReason ? "inp bad" : "inp"} rows={2} value={draft.workshopReason} maxLength={1000} placeholder="Ej: Espera un repuesto importado"
              aria-invalid={Boolean(errors.workshopReason)} aria-describedby={errors.workshopReason ? "err-workshop-reason" : undefined} onChange={(event) => dispatch({ type: "patch", patch: { workshopReason: event.target.value } })} />
            <FieldError id="err-workshop-reason" message={errors.workshopReason} />
            <p className="hint">Si pasa más de 1 día, la app te pedirá actualizar el estado cada 2 días.</p>
          </>
        ) : null}
      </div>}
    </>
  )
}
