"use client"

import type { ReactNode } from "react"
import { clipText, formatHours, formatReading, parseReadingInput } from "@/lib/mantencion/format"
import type { FleetRow } from "@/lib/mantencion/client/fleet-view"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import { stepsFor, totalHours, type FlowStep } from "@/lib/mantencion/client/flow-types"
import { findWorkOrder } from "@/lib/mantencion/client/ot-model"
import { jobSummaryLine, names } from "@/lib/mantencion/client/flow-text"
import { formatDate } from "@/lib/utils"
import { useAppData } from "./app-context"
import { EquipmentSummary } from "./step-lectura"
import { Banner } from "./ui"

function Row({ label, children, step, onChange }: { label: string; children: ReactNode; step: number; onChange: (step: number) => void }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <span>{children}</span>
        <button type="button" className="lnk xs" onClick={() => onChange(step)} aria-label={`Cambiar ${label.toLowerCase()}`}>Cambiar</button>
      </dd>
    </>
  )
}

/**
 * Revisar: todo lo ingresado en un resumen; cada dato tiene «Cambiar», que lleva
 * a su paso y vuelve directo aquí (salvo que el cambio invalide un paso que
 * quedó en medio: ahí se detiene).
 */
export function StepRevisar({ draft, row, onChange }: { draft: FlowDraft; row: FleetRow; onChange: (step: number) => void }) {
  const { stored, account } = useAppData()
  const catalog = stored?.catalog
  const unit = row.eq.unit
  const reading = parseReadingInput(draft.readingText).value ?? 0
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
    const manual = draft.intervalValue !== null && draft.intervalValue !== draft.suggestedIntervalValue
    return (
      <>
        {correction}
        <EquipmentSummary row={row} />
        <dl className="dl">
          <dt>Tipo</dt><dd>Preventiva</dd>
          {draft.workOrderId ? <><dt>Orden de trabajo</dt><dd><span className="mono nw" style={{ fontSize: 15 }}>{findWorkOrder(catalog, draft.workOrderId)?.folio ?? "Enlazada"}</span></dd></> : null}
          <Row label="Intervalo" step={at("lectura")} onChange={onChange}>{draft.intervalValue ? formatReading(draft.intervalValue, unit) : "—"}{draft.skipNext ? " · decisión de jefatura: se hace en lugar de la pendiente" : manual ? " (elegido a mano)" : ""}</Row>
          {draft.skipNext ? <Row label="Motivo" step={at("lectura")} onChange={onChange}>{draft.intervalReason}</Row> : null}
          <Row label="Lectura" step={at("lectura")} onChange={onChange}><span className="mono" style={{ fontSize: 15 }}>{formatReading(reading, unit)}</span></Row>
          <Row label="Fecha" step={at("lectura")} onChange={onChange}>{formatDate(draft.workDate)}</Row>
          <Row label="Fotos" step={at("fotos")} onChange={onChange}>{[draft.photos.filtros, draft.photos.sticker].filter(Boolean).length} de 2</Row>
          <Row label="Notas" step={at("fotos")} onChange={onChange}>{draft.notes}</Row>
        </dl>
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
      </>
    )
  }

  const who = draft.executorKind === "yo"
    ? account.name
    : draft.executorKind === "otro_mecanico"
      ? names([draft.executorUserId], catalog?.mechanics ?? []).join("")
      : `${names([draft.executorWorkshopId], catalog?.workshops ?? []).join("")} (externo)`
  const oil = draft.noOilChange ? "No se cambió" : names(draft.oilIds, catalog?.oils ?? []).join(", ")
  const workTypes = catalog?.workTypes ?? []
  const jobLines = draft.jobs.map((job) => jobSummaryLine(job, workTypes))
  return (
    <>
      {correction}
      <EquipmentSummary row={row} />
      <dl className="dl">
        <Row label="Lectura" step={at("lectura")} onChange={onChange}><span className="mono" style={{ fontSize: 15 }}>{formatReading(reading, unit)}</span></Row>
        <Row label="Fecha" step={at("lectura")} onChange={onChange}>{formatDate(draft.workDate)}</Row>
        <Row label="Hecho por" step={at("trabajo")} onChange={onChange}>{who}</Row>
        <Row label="Aceite" step={at("trabajo")} onChange={onChange}>{oil}</Row>
        <Row label="Detalle" step={at("trabajo")} onChange={onChange}>{draft.description}</Row>
        {/* Un solo «Cambiar» para los trabajos y su total: antes eran tres filas que repetían lo mismo (UI-APP-27). */}
        <Row label="Trabajos" step={at("trabajo")} onChange={onChange}>
          {jobLines.map((line) => <div key={line}>{line}</div>)}
          <div>Total: {formatHours(totalHours(draft.jobs))}</div>
        </Row>
        {draft.workOrderId
          ? <><dt>Orden de trabajo</dt><dd><span className="mono nw" style={{ fontSize: 15 }}>{findWorkOrder(catalog, draft.workOrderId)?.folio ?? "Enlazada"}</span></dd></>
          : <Row label="En taller" step={at("trabajo")} onChange={onChange}>{draft.inWorkshop ? `Sí, desde ${formatDate(draft.workshopEntryDate)}. ${draft.workshopReason.trim()}` : "No"}</Row>}
        <Row label="Fotos" step={at("fotos")} onChange={onChange}>{draft.photos.correctiva.length}</Row>
      </dl>
    </>
  )
}
