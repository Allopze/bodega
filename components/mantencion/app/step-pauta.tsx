"use client"

import { useEffect, useRef, type CSSProperties, type Dispatch } from "react"
import { groupChecklist } from "@/lib/mantencion/schedule"
import { formatReading, plural } from "@/lib/mantencion/format"
import type { FleetRow } from "@/lib/mantencion/client/fleet-view"
import type { FlowAction } from "@/lib/mantencion/client/flow"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import type { MantChecklistItem } from "@/lib/mantencion/types"
import { checklistCounts, groupDone } from "@/lib/mantencion/client/flow-validate"
import { IconCheck, IconChevronDown, IconChevronUp } from "./icons"
import { FieldError } from "./ui"

/** Atajos para el motivo de un «No realizado». */
export const REASON_SHORTCUTS = ["Falta repuesto", "Sin herramienta", "Requiere taller", "Equipo en operación"] as const

/** Barra fija sobre la lista: equipo, intervalo y cuántos ítems van. */
export function PautaStatus({ draft, row }: { draft: FlowDraft; row: FleetRow }) {
  const { total, done } = checklistCounts(draft)
  return (
    <div className="pstat" role="status">
      <div className="row">
        <div className="mono" style={{ fontWeight: 600, fontSize: 15 }}>{row.eq.code} · {draft.intervalValue ? formatReading(draft.intervalValue, row.eq.unit) : ""}</div>
        <div style={{ fontSize: 15 }}><strong>{done}</strong> de {total}</div>
      </div>
      <div className="bar" aria-hidden="true"><span style={{ width: `${Math.round((done / Math.max(1, total)) * 100)}%` }} /></div>
    </div>
  )
}

const focusLater = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true }))

/** Detalle del punto y nota de la marca: texto secundario bajo el nombre (matrices de pautas, 2026-12). Color de la app del mecánico. */
const SECONDARY: CSSProperties = { fontSize: 14, lineHeight: 1.35, color: "var(--mu)" }

/** Texto de «marcar todo»: con la pauta intacta dice cuántos son; si ya hay marcas, cuántos faltan. */
function markAllLabel(left: number, total: number, groupName: string | null): string {
  if (left !== total) return left === 1 ? "Marcar el que falta como realizado" : `Marcar los ${left} que faltan como realizados`
  if (groupName === null) return total === 1 ? "Marcar el ítem como realizado" : `Marcar los ${plural(total, "ítem", "ítems")} como realizados`
  return `Todo realizado en ${groupName} (${left})`
}

/** «Marcar todo» y su recordatorio: lo marcado se corrige después, ítem por ítem. */
function MarkAll({ label, onMark }: { label: string; onMark: () => void }) {
  return (
    <div className="gall">
      <button type="button" className="gallb" onClick={onMark}><IconCheck />{label}</button>
      <p className="hint" style={{ margin: 0 }}>Después corrige solo lo que no se hizo o no aplica.</p>
    </div>
  )
}

/** Un ítem de la pauta: sus tres marcas y, si no se realizó, el motivo con sus atajos. */
function PautaItem({ item, draft, dispatch }: { item: MantChecklistItem; draft: FlowDraft; dispatch: Dispatch<FlowAction> }) {
  const value = draft.marks[item.key]
  const reasonId = `mot-${item.key}`
  return (
    <div className="it">
      <div className="itl">{item.name}{item.manufacturerWarning ? <span className="warn">Confirmar con pauta del fabricante</span> : null}</div>
      {item.detail ? <div style={SECONDARY}>{item.detail}</div> : null}
      {item.brandNote ? <div style={SECONDARY}>{"Para esta marca: " + item.brandNote}</div> : null}
      <div className="tri" role="group" aria-label={item.name}>
        <button type="button" className="r" aria-pressed={value === "R"} onClick={() => dispatch({ type: "mark", key: item.key, value: "R" })}>Realizado</button>
        <button type="button" className="nr" aria-pressed={value === "NR"} onClick={() => { dispatch({ type: "mark", key: item.key, value: "NR" }); if (value !== "NR") focusLater(reasonId) }}>No realizado</button>
        <button type="button" className="na" aria-pressed={value === "NA"} onClick={() => dispatch({ type: "mark", key: item.key, value: "NA" })}>No aplica</button>
      </div>
      {value === "NR" ? (
        <div className="mot">
          <label className="lbl lbl-sm" htmlFor={reasonId}>¿Por qué no se realizó?</label>
          <input id={reasonId} className="inp" value={draft.reasons[item.key] ?? ""} maxLength={300} placeholder="O escribe el motivo" onChange={(event) => dispatch({ type: "reason", key: item.key, text: event.target.value })} />
          <div className="chips motq" role="group" aria-label={`Motivos rápidos para ${item.name}`}>
            {REASON_SHORTCUTS.map((reason) => (
              <button key={reason} type="button" className="chip xs" aria-pressed={(draft.reasons[item.key] ?? "") === reason} onClick={() => dispatch({ type: "reason", key: item.key, text: reason })}>{reason}</button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

/**
 * Paso 3 (preventiva): ítems por sistema. Un sistema abierto a la vez, con la
 * cabecera pegada arriba y un botón para marcar todo como realizado; después se
 * corrigen sólo las excepciones. Al completar un sistema (con «Todo realizado» o
 * ítem por ítem) se abre el siguiente y la pantalla baja hasta él; la cabecera
 * sigue abriendo y cerrando a mano, y no hay un segundo botón de «Listo»
 * (SIM-APP-1). Con un solo sistema (la pauta que usa producción) la lista va
 * plana: sin cabecera ni cierre.
 */
export function StepPauta({ draft, dispatch }: { draft: FlowDraft; dispatch: Dispatch<FlowAction> }) {
  const groups = groupChecklist(draft.checklist)
  const previousOpen = useRef(draft.openGroup)
  // Al tocar «Continuar» con ítems sin marcar, el aviso va dentro del primer sistema incompleto (que el reductor deja abierto).
  const firstPending = groups.findIndex((group) => !groupDone(draft, group.items))
  const flat = groups.length === 1

  useEffect(() => {
    if (previousOpen.current === draft.openGroup) return
    previousOpen.current = draft.openGroup
    if (draft.openGroup < 0) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    requestAnimationFrame(() => document.getElementById(`g-${draft.openGroup}`)?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" }))
  }, [draft.openGroup])

  if (flat) {
    const only = groups[0]!
    const left = only.items.filter((item) => !draft.marks[item.key]).length
    return (
      <>
        <FieldError message={draft.errors.pauta} />
        {left > 0 ? <MarkAll label={markAllLabel(left, only.items.length, null)} onMark={() => dispatch({ type: "markGroup", group: 0 })} /> : null}
        {only.items.map((item) => <PautaItem key={item.key} item={item} draft={draft} dispatch={dispatch} />)}
      </>
    )
  }

  return (
    <>
      {firstPending < 0 ? <FieldError message={draft.errors.pauta} /> : null}
      {groups.map((group, index) => {
        const open = draft.openGroup === index
        const done = groupDone(draft, group.items)
        const marked = group.items.filter((item) => draft.marks[item.key]).length
        const left = group.items.length - marked
        return (
          <section key={group.group} className={`grp${open ? " open" : ""}${done ? " done" : ""}`} id={`g-${index}`}>
            <button type="button" className="grph" aria-expanded={open} aria-controls={`gb-${index}`} onClick={() => dispatch({ type: "toggleGroup", group: index })}>
              {done ? <span className="okdot" style={{ width: 24, height: 24 }}><IconCheck /></span> : null}
              <span className="n">{group.group}</span>
              <span className="cnt">{marked}/{group.items.length}</span>
              {open ? <IconChevronUp /> : <IconChevronDown />}
            </button>
            {open ? (
              <div id={`gb-${index}`}>
                {index === firstPending ? <div style={{ padding: "0 14px" }}><FieldError message={draft.errors.pauta} /></div> : null}
                {left > 0 ? <MarkAll label={markAllLabel(left, group.items.length, group.group)} onMark={() => dispatch({ type: "markGroup", group: index })} /> : null}
                {group.items.map((item) => <PautaItem key={item.key} item={item} draft={draft} dispatch={dispatch} />)}
              </div>
            ) : null}
          </section>
        )
      })}
    </>
  )
}
