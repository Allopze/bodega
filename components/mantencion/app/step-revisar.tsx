"use client"

import { Fragment } from "react"
import { clipText } from "@/lib/mantencion/format"
import type { FleetRow } from "@/lib/mantencion/client/fleet-view"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import { stepsFor, type FlowStep } from "@/lib/mantencion/client/flow-types"
import { reviewSections, type ReviewSection } from "@/lib/mantencion/client/flow-text"
import { useAppData } from "./app-context"
import { EquipmentSummary } from "./step-lectura"
import { Banner } from "./ui"

/**
 * Un grupo del resumen: el nombre del paso, un solo «Cambiar» que lleva a ese paso y sus datos como texto (SIM-APP-6). El grupo
 * sin paso (tipo y orden de trabajo) no se edita desde aquí y va sin tarjeta.
 */
function Group({ section, at, onChange }: { section: ReviewSection; at: (step: FlowStep) => number; onChange: (step: number) => void }) {
  if (section.rows.length === 0) return null
  const { step, title } = section
  const rows = (
    <dl className="dl">
      {section.rows.map((row) => (
        <Fragment key={row.label}>
          <dt>{row.label}</dt>
          <dd>
            <span>{row.lines.map((line, index) => <div key={index} className={row.mono ? "mono" : undefined} style={row.mono ? { fontSize: 15 } : undefined}>{line}</div>)}</span>
          </dd>
        </Fragment>
      ))}
    </dl>
  )
  if (step === null) return rows
  return (
    <div className="card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <div className="cap">{title}</div>
        <button type="button" className="lnk xs" onClick={() => onChange(at(step))} aria-label={`Cambiar ${title.toLowerCase()}`}>Cambiar</button>
      </div>
      {rows}
    </div>
  )
}

/**
 * Revisar: todo lo ingresado en un resumen; cada grupo (un paso) tiene un «Cambiar», que lleva
 * a su paso y vuelve directo aquí (salvo que el cambio invalide un paso que
 * quedó en medio: ahí se detiene).
 */
export function StepRevisar({ draft, row, onChange }: { draft: FlowDraft; row: FleetRow; onChange: (step: number) => void }) {
  const { stored, account } = useAppData()
  const catalog = stored?.catalog
  const sections = reviewSections(draft, { catalog, accountName: account.name, unit: row.eq.unit })
  // «Cambiar» lleva al paso por su nombre, no por su número: el orden de los pasos de cada tipo no es el mismo.
  const at = (step: FlowStep) => Math.max(0, stepsFor(draft.kind).indexOf(step))
  // El borrador que corrige a un registro anulado (MEC-COR-3): dice cuál y por qué se anuló, y que las fotos van de nuevo.
  const voided = draft.correctsRecordId ? catalog?.correctionSeeds?.find((seed) => seed.recordId === draft.correctsRecordId) : undefined
  const correction = voided ? (
    <Banner>
      <strong>Corriges el registro anulado{voided.folio ? ` ${voided.folio}` : ""}</strong>
      <div>Se anuló: {clipText(voided.voidReason, 300)}</div>
      <div className="hint">Los datos vienen de ese registro. Cambia lo que estaba mal y saca las fotos de nuevo: las del anulado no se reusan.</div>
    </Banner>
  ) : null

  if (draft.kind === "P") {
    const items = draft.checklist
    const count = (value: "R" | "NR" | "NA") => items.filter((item) => draft.marks[item.key] === value).length
    const [done, notDone, na] = [count("R"), count("NR"), count("NA")]
    return (
      <>
        {correction}
        <EquipmentSummary row={row} />
        {sections.filter((section) => section.step !== "fotos").map((section) => <Group key={section.title || "tipo"} section={section} at={at} onChange={onChange} />)}
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <div className="cap">Resultado de la pauta · {items.length} ítems</div>
            <button type="button" className="lnk xs" onClick={() => onChange(at("pauta"))}>Revisar ítems</button>
          </div>
          <div className="stack" aria-hidden="true">
            {done ? <div style={{ flex: done, background: "var(--gi)" }} /> : null}
            {notDone ? <div style={{ flex: notDone, background: "var(--or)" }} /> : null}
            {na ? <div style={{ flex: na, background: "var(--gr)" }} /> : null}
          </div>
          <div className="trio"><div><strong>{done}</strong>Realizados</div><div><strong>{notDone}</strong>No realizados</div><div><strong>{na}</strong>No aplica</div></div>
          {notDone > 0 ? (
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--ln3)", fontSize: 15, lineHeight: 1.4 }}>
              <strong>No realizados:</strong> {items.filter((item) => draft.marks[item.key] === "NR").map((item) => `${item.name} (${draft.reasons[item.key] ?? ""})`).join("; ")}
            </div>
          ) : null}
        </div>
        {sections.filter((section) => section.step === "fotos").map((section) => <Group key={section.title || "tipo"} section={section} at={at} onChange={onChange} />)}
      </>
    )
  }

  return (
    <>
      {correction}
      <EquipmentSummary row={row} />
      {sections.map((section) => <Group key={section.title || "tipo"} section={section} at={at} onChange={onChange} />)}
    </>
  )
}
