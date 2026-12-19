"use client"

import { useState, type ReactNode } from "react"
import { formatReading, plural } from "@/lib/mantencion/format"
import { meterLabel } from "@/lib/mantencion/format"
import { isFuture, nowLocalMax, nowLocalValue } from "@/lib/mantencion/client/ot-time"
import { discardRejectedOtOp } from "@/lib/mantencion/client/queue"
import { equipmentLabel } from "@/lib/mantencion/client/fleet-view"
import type { OtView } from "@/lib/mantencion/client/ot-model"
import { closureTextErrors, closureTextRequired, reportedFailureMissing, type ClosureTextErrors } from "@/lib/mantencion/client/ot-closure"
import { OT_ITEM_KIND_LABELS, OT_STATUS_LABELS, OT_STATUS_TONES, workOrderTypeText, type OtItemKind } from "@/lib/mantencion/work-order-states"
import { recordOptions } from "@/lib/mantencion/record-options"
import { workshopSummary } from "@/lib/mantencion/workshops"
import type { MantRecordKind } from "@/lib/mantencion/types"
import { SYNC_DETAIL, SYNC_LABEL } from "@/lib/mantencion/client/sync-labels"
import type { WorkOrderOpRequest } from "@/lib/mantencion/contracts"
import { formatDate, formatDateTime, toLocalInputValue, todayInChile } from "@/lib/utils"
import { isValidReason, REASON_MIN_LENGTH } from "@/lib/validation/reason-thresholds"
import { useAppActions, useAppData } from "./app-context"
import { CatalogStamp } from "./catalog-stamp"
import { CorrectionRequestForm, CorrectionStatusLine, correctionTitle, useCorrectionState } from "./correction-request"
import { Sheet, useSheetDirty, useSheetGuard } from "./dialog"
import { OtEntryForm } from "./ot-entry-form"
import { OtItemsEditor } from "./ot-items"
import { entregaVencida, Fold } from "./ot-lists"
import { AskPartsButton, hasPartsContent, OtPartsSection, OtPartsSheet, useOtPartsRequest } from "./ot-parts-section"
import { useOtOp, type OtOpBody } from "./use-ot-op"
import { Banner, FieldError, Label } from "./ui"

type Mode = "main" | "entry" | "estimate" | "items" | "finish" | "record" | "correction"

// «take» sigue rotulado: un «tomar» viejo de la cola (retirado en 2026-11) se muestra rechazado.
const ACTION_LABEL: Record<WorkOrderOpRequest["action"], string> = {
  take: "Tomar la OT",
  start: "Ingreso a taller",
  estimate: "Entrega estimada",
  items: "Marcas de ítems",
  finish: "Registrar salida",
}
const TITLES: Record<Mode, string | null> = { main: null, entry: "Ingreso a taller", estimate: "Entrega estimada", items: "Revisar trabajos realizados", finish: "Registrar salida de taller", record: "Registrar el trabajo", correction: correctionTitle("entry") }

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd><span>{children}</span></dd>
    </>
  )
}

function doneText(done: "si" | "no" | null): string {
  return done === "si" ? "Sí" : done === "no" ? "No" : "Sin marcar"
}

/** Cambiar la entrega estimada: el motivo es obligatorio, queda en el historial de la OT. */
function EstimateForm({ view, saving, error, onSubmit, onBack }: { view: OtView; saving: boolean; error: string | null; onSubmit: (body: OtOpBody) => void; onBack: () => void }) {
  const current = view.ot.entry?.estimatedDeliveryDate ?? ""
  const entryDay = view.ot.entry ? todayInChile(new Date(view.ot.entry.entryAt)) : undefined
  const [date, setDate] = useState(current)
  const [reason, setReason] = useState("")
  const [errors, setErrors] = useState<{ date?: string; reason?: string }>({})
  const { confirmThen } = useSheetGuard()
  useSheetDirty(date !== current || reason.trim() !== "")

  const submit = () => {
    const next: typeof errors = {}
    if (!date) next.date = "Indica la nueva fecha."
    else if (date === current) next.date = "Elige una fecha distinta a la actual."
    else if (entryDay && date < entryDay) next.date = "La entrega no puede ser antes del ingreso."
    if (!isValidReason(reason)) next.reason = `Cuenta por qué cambia la fecha (al menos ${REASON_MIN_LENGTH} caracteres).`
    setErrors(next)
    if (Object.keys(next).length === 0) onSubmit({ action: "estimate", estimatedDeliveryDate: date, reason: reason.trim() })
  }
  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>Entrega estimada actual: <strong>{current ? formatDate(current) : "sin fecha"}</strong></p>
      <div>
        <Label htmlFor="ot-nueva-fecha">Nueva entrega estimada</Label>
        <input id="ot-nueva-fecha" type="date" className={errors.date ? "inp bad" : "inp"} value={date} min={entryDay} aria-invalid={Boolean(errors.date)} onChange={(event) => { setDate(event.target.value); setErrors({}) }} />
        <FieldError message={errors.date} />
      </div>
      <div>
        <Label htmlFor="ot-motivo-fecha">Motivo del cambio</Label>
        <textarea id="ot-motivo-fecha" className={errors.reason ? "inp bad" : "inp"} rows={3} maxLength={500} value={reason} placeholder="Ej: espera un repuesto importado" aria-invalid={Boolean(errors.reason)} onChange={(event) => { setReason(event.target.value); setErrors({}) }} />
        <FieldError message={errors.reason} />
      </div>
      <FieldError message={error ?? undefined} />
      <button type="button" className="btnp" onClick={submit} disabled={saving}>Guardar fecha</button>
      <button type="button" className="btns wide" onClick={() => confirmThen(onBack)} disabled={saving}>Volver</button>
    </>
  )
}

/**
 * «Registrar salida de taller»: fecha y hora, y el diagnóstico y el trabajo realizado (Trinorma 2026-12). Una correctiva
 * de reglas v1 no termina sin ellos; los de una salida anterior o de la jefatura salen prellenados. Dice qué falta antes
 * de poder registrarla. Todo se guarda en el teléfono y se envía solo.
 */
function FinishForm({ view, saving, error, onSubmit, onBack }: { view: OtView; saving: boolean; error: string | null; onSubmit: (body: OtOpBody) => void; onBack: () => void }) {
  const [initialExitAt] = useState(nowLocalValue)
  const [exitAt, setExitAt] = useState(initialExitAt)
  const [diagnosis, setDiagnosis] = useState(view.ot.diagnosis ?? "")
  const [workPerformed, setWorkPerformed] = useState(view.ot.workPerformed ?? "")
  const [note, setNote] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const [textErrors, setTextErrors] = useState<ClosureTextErrors>({})
  const { confirmThen } = useSheetGuard()
  const savedDiagnosis = view.ot.diagnosis ?? ""
  const savedWorkPerformed = view.ot.workPerformed ?? ""
  useSheetDirty(note.trim() !== "" || exitAt !== initialExitAt || diagnosis !== savedDiagnosis || workPerformed !== savedWorkPerformed)
  const entryAt = view.ot.entry ? new Date(view.ot.entry.entryAt) : null
  const required = closureTextRequired(view.ot)
  // Lo mismo que el envío: con diagnóstico corto o trabajo vacío, la correctiva todavía no puede terminar.
  const textMissing = required && Object.keys(closureTextErrors({ diagnosis, workPerformed, required: true })).length > 0
  const failureMissing = required && reportedFailureMissing(view.ot)

  const submit = () => {
    if (view.finishBlockers.length > 0) {
      // Sólo la primera letra baja: «de esta OT» no se deforma en «de esta ot» (UI-APP-26).
      const blocker = view.finishBlockers[0] ?? ""
      setProblem(`Todavía no puedes registrar la salida: ${blocker.charAt(0).toLowerCase()}${blocker.slice(1)}.`)
      return
    }
    const when = exitAt ? new Date(exitAt) : null
    if (!when || Number.isNaN(when.getTime())) { setProblem("Indica la fecha y la hora de salida."); return }
    if (isFuture(when)) { setProblem("La salida no puede ser en el futuro."); return }
    if (entryAt && when.getTime() < entryAt.getTime()) { setProblem(`La salida no puede ser antes del ingreso (${formatDateTime(entryAt)}).`); return }
    const errors = closureTextErrors({ diagnosis, workPerformed, required })
    setTextErrors(errors)
    if (errors.diagnosis || errors.workPerformed) { setProblem(null); return }
    onSubmit({
      action: "finish", exitAt: when.toISOString(), note: note.trim() || null,
      diagnosis: diagnosis.trim() || null, workPerformed: workPerformed.trim() || null,
    })
  }
  return (
    <>
      {view.finishBlockers.length > 0 ? (
        <Banner>
          <strong>Antes de registrar la salida</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>{view.finishBlockers.map((text) => <li key={text} style={{ display: "list-item", listStyle: "disc" }}>{text}</li>)}</ul>
        </Banner>
      ) : textMissing ? (
        <p className="hint" style={{ marginTop: 0 }}>Una correctiva no termina sin el diagnóstico y el trabajo realizado.</p>
      ) : <p className="hint" style={{ marginTop: 0 }}>Todo listo: ítems marcados y trabajo registrado.</p>}
      {failureMissing ? <p className="hint" style={{ marginTop: 0 }}>La OT no tiene la falla reportada: jefatura la completa antes de cerrar.</p> : null}
      <div>
        <Label htmlFor="ot-salida">Fecha y hora de salida de taller</Label>
        <input id="ot-salida" type="datetime-local" className="inp" value={exitAt} min={entryAt ? toLocalInputValue(entryAt) : undefined} max={nowLocalMax()} onChange={(event) => { setExitAt(event.target.value); setProblem(null) }} />
      </div>
      <div>
        <Label htmlFor="ot-diagnostico" hint={required ? "obligatorio" : "opcional"}>Diagnóstico</Label>
        <textarea id="ot-diagnostico" className={textErrors.diagnosis ? "inp bad" : "inp"} rows={2} maxLength={4000} value={diagnosis} aria-invalid={Boolean(textErrors.diagnosis)} aria-describedby={textErrors.diagnosis ? "ot-diagnostico-error" : undefined}
          onChange={(event) => { setDiagnosis(event.target.value); setTextErrors((current) => ({ ...current, diagnosis: undefined })) }} />
        <FieldError message={textErrors.diagnosis} id="ot-diagnostico-error" />
      </div>
      <div>
        <Label htmlFor="ot-trabajo" hint={required ? "obligatorio" : "opcional"}>Trabajo realizado</Label>
        <textarea id="ot-trabajo" className={textErrors.workPerformed ? "inp bad" : "inp"} rows={3} maxLength={4000} value={workPerformed} aria-invalid={Boolean(textErrors.workPerformed)} aria-describedby={textErrors.workPerformed ? "ot-trabajo-error" : undefined}
          onChange={(event) => { setWorkPerformed(event.target.value); setTextErrors((current) => ({ ...current, workPerformed: undefined })) }} />
        <FieldError message={textErrors.workPerformed} id="ot-trabajo-error" />
      </div>
      <div>
        <Label htmlFor="ot-nota-salida" hint="opcional">Nota</Label>
        <textarea id="ot-nota-salida" className="inp" rows={2} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
      </div>
      <FieldError message={problem ?? error ?? undefined} />
      <button type="button" className="btnp" onClick={submit} disabled={saving}>Registrar salida y avisar</button>
      <button type="button" className="btns wide" onClick={() => confirmThen(onBack)} disabled={saving}>Volver</button>
    </>
  )
}

/** El paso que toca en la OT: lo que va en la barra de abajo como única acción principal. `null`: no hay nada que hacer. */
export type OtStep = "start" | "record" | "items" | "finish"

/**
 * El siguiente paso, con las mismas banderas que deciden qué se puede hacer (`view.flags`, las guardias del servidor):
 * asignada → ingreso a taller; en taller sin trabajo enlazado → registrar el trabajo (como la ficha web, que lo propone
 * mientras falta el registro que exige la salida); con ítems sin Sí/No → marcarlos; con todo listo → la salida.
 * La salida exige las dos cosas (ítems marcados y un registro enlazado) en cualquier orden; se propone primero el trabajo
 * porque los ítems se marcan con lo que se hizo.
 */
export function otNextStep(view: Pick<OtView, "flags" | "linked" | "unmarked">): OtStep | null {
  if (view.flags.canStart) return "start"
  if (!view.flags.canWork) return null
  if (view.linked.length === 0) return "record"
  if (view.unmarked > 0) return "items"
  return "finish"
}

/**
 * Lo que falta para la salida, en dos o tres palabras cada cosa («revisar 2 trabajos», «registrar el trabajo»). Va al pie
 * sólo cuando faltan dos o más: con una, el botón principal ya es esa cosa (SIM-APP-3).
 */
export function missingToFinish(view: Pick<OtView, "flags" | "linked" | "unmarked"> & { ot: Pick<OtView["ot"], "actionType" | "closureRulesVersion" | "repair" | "maintenance" | "diagnosis" | "workPerformed" | "repairDescription"> }): string[] {
  if (!view.flags.canWork) return []
  const missing: string[] = []
  if (view.linked.length === 0) missing.push("registrar el trabajo")
  if (view.unmarked > 0) missing.push(`revisar ${plural(view.unmarked, "trabajo", "trabajos")}`)
  // Lo que el servidor exige a una correctiva de reglas v1 (`closure-rules.ts`): el diagnóstico y el trabajo se escriben en la
  // salida; la falla reportada la completa la jefatura. Se dicen aquí para que la lista no parezca completa sin ellos.
  if (closureTextRequired(view.ot)) {
    const texts = closureTextErrors({ diagnosis: view.ot.diagnosis ?? "", workPerformed: view.ot.workPerformed ?? "", required: true })
    if (texts.diagnosis) missing.push("el diagnóstico")
    if (texts.workPerformed) missing.push("el trabajo realizado")
    if (reportedFailureMissing(view.ot)) missing.push("la falla reportada (la completa tu jefatura)")
  }
  return missing
}

const RECORD_LABEL: Record<MantRecordKind, string> = { C: "Registrar correctiva", P: "Registrar preventiva" }

/**
 * Una OT en la mano del mecánico. Lo que puede hacer depende del estado
 * (`view.flags`, las mismas guardias del servidor): registrar el ingreso a
 * taller, marcar los ítems, cambiar la entrega estimada, registrar el
 * trabajo con la correctiva o preventiva que pide la OT, y registrar la salida. Todo se guarda
 * en el teléfono y se envía solo; sin confirmaciones en lo rutinario.
 *
 * Arriba va lo que se lee de un vistazo (equipo, estado, lo pedido, la entrega y la devolución); el resto de los datos
 * queda plegado en «Datos de la orden». El paso que toca (`otNextStep`) es la única acción principal, fija al pie; lo
 * demás que se puede hacer sigue en «Más acciones», al final.
 */
export function OtSheet({ view, onClose, onRegister, onHistory }: {
  view: OtView
  onClose: () => void
  onRegister: (kind: "P" | "C", view: OtView) => void
  /** Abre el historial del equipo de la OT (quien lo pasa cierra la OT y la reabre al volver). */
  onHistory?: (vehicleId: string) => void
}) {
  const [mode, setMode] = useState<Mode>("main")
  const { ot, flags } = view
  const op = useOtOp(view)
  const { account, rows, online } = useAppData()
  const { toast } = useAppActions()
  // «Pedir corrección» del ingreso (MEC-COR-1): sólo quien tiene la OT asignada y mientras está en taller con su ingreso registrado.
  const correction = useCorrectionState({ type: "entry", id: ot.id })
  const partsRequest = useOtPartsRequest()

  const run = async (body: OtOpBody, done: string, next: Mode = "main") => {
    if (await op.submit(body, done)) setMode(next)
  }
  const go = (next: Mode) => { op.setError(null); setMode(next) }
  const title = TITLES[mode] ?? ot.folio
  const eq = equipmentLabel({ code: ot.equipmentCode, plate: ot.equipmentPlate })
  const mine = ot.assignedToUserId === account.userId
  const entry = ot.entry
  const meter = entry?.odometer != null ? formatReading(entry.odometer, "km") : entry?.hourmeter != null ? formatReading(entry.hourmeter, "h") : null

  // Qué registro pide la OT: la misma regla que la ficha web (`recordOptions`). La preventiva exige la pauta del equipo.
  const schedule = rows.find((row) => row.eq.id === ot.vehicleId)?.schedule ?? null
  const options = recordOptions({ repair: ot.repair, maintenance: ot.maintenance, hasSchedule: (schedule?.intervals.length ?? 0) > 0 })
  const enabled = options.filter((option) => !option.disabled)
  const noSchedule = options.some((option) => option.disabled)
  const direct = enabled.length === 1 ? enabled[0]?.kind ?? null : null

  const step = otNextStep(view)
  // «Revisar trabajos realizados» (antes «Marcar ítems Sí / No», que en voz alta sonaba a «marcar ídem»; 2026-12-11).
  const itemsLabel = `Revisar trabajos realizados${view.unmarked > 0 ? ` (${view.unmarked})` : ""}`
  const itemsHint = "Marca cada trabajo como hecho o no hecho antes de registrar la salida."
  const recordWork = () => { if (direct) onRegister(direct, view); else go("record") }
  const primary: { label: string; onClick: () => void; hint?: string } | null = step === "start" ? { label: "Registrar ingreso a taller", onClick: () => go("entry") }
    : step === "record" ? { label: direct ? RECORD_LABEL[direct] : "Registrar el trabajo", onClick: recordWork }
    : step === "items" ? { label: itemsLabel, onClick: () => go("items"), hint: itemsHint }
    : step === "finish" ? { label: "Registrar salida de taller", onClick: () => go("finish") }
    : null

  // Lo demás que se puede hacer en esta etapa, sin competir con la principal. Nada de lo de antes deja de estar.
  const secondary: { label: string; onClick: () => void; hint?: string }[] = []
  if (flags.canWork) {
    // Otro registro después del primero; mientras falta el primero, la principal ya lo ofrece.
    if (step !== "record") for (const option of enabled) secondary.push({ label: RECORD_LABEL[option.kind], onClick: () => onRegister(option.kind, view) })
    if (step !== "items") secondary.push({ label: itemsLabel, onClick: () => go("items"), hint: itemsHint })
    secondary.push({ label: "Cambiar entrega estimada", onClick: () => go("estimate") })
    if (step !== "finish") secondary.push({ label: "Registrar salida de taller", onClick: () => go("finish") })
    if (mine && ot.entry && correction.kind === "available") {
      secondary.push({ label: "Pedir corrección del ingreso", onClick: () => go("correction"), hint: "Si el ingreso quedó mal (la lectura, el taller, la fecha), tu jefatura lo corrige." })
    }
  }
  // «Pedir repuestos» con el equipo en taller va a la vista, como segundo botón bajo la acción principal: un equipo detenido
  // esperando un repuesto no puede tenerlo escondido al fondo, entre los otros botones de «Más acciones» (F7). En las demás
  // etapas queda en la tarjeta «Repuestos» o, sin pedidos, en «Más acciones».
  const askInFooter = flags.canRequestParts && flags.canWork && primary !== null
  const partsInBody = hasPartsContent(view) || partsRequest.saved
  const askParts = !partsInBody && flags.canRequestParts && !askInFooter
  const hasMore = secondary.length > 0 || askParts
  // Al pie, a mano del pulgar: la acción de la etapa (y, con el equipo en taller, «Pedir repuestos» bajo ella) o, al elegir
  // el registro, las dos opciones con el mismo peso.
  const missing = missingToFinish(view)
  const footer = mode === "main" && primary
    ? <>{missing.length > 1 ? <p className="hint" style={{ margin: 0 }}>Te falta para la salida: {missing.join(" · ")}.</p> : null}{primary.hint ? <p className="hint" style={{ margin: 0 }}>{primary.hint}</p> : null}<button type="button" className="btnp" onClick={primary.onClick}>{primary.label}</button>{askInFooter ? <AskPartsButton request={partsRequest} /> : null}</>
    : mode === "record"
      ? <>{enabled.map((option) => <button key={option.kind} type="button" className="btns wide" onClick={() => onRegister(option.kind, view)}>{RECORD_LABEL[option.kind]}</button>)}</>
      : null

  return (
    <Sheet title={title} onClose={onClose} stable footer={footer}>
      {mode === "entry" ? <OtEntryForm view={view} saving={op.saving} error={op.error} onSubmit={(body) => { void run(body, "Ingreso registrado.") }} onBack={() => go("main")} /> : null}
      {mode === "estimate" ? <EstimateForm view={view} saving={op.saving} error={op.error} onSubmit={(body) => { void run(body, "Entrega estimada actualizada.") }} onBack={() => go("main")} /> : null}
      {mode === "items" ? <OtItemsEditor view={view} saving={op.saving} error={op.error} onSubmit={(body) => { void run(body, "Trabajos revisados guardados.") }} onBack={() => go("main")} /> : null}
      {mode === "finish" ? <FinishForm view={view} saving={op.saving} error={op.error} onSubmit={(body) => { void run(body, "Salida registrada.") }} onBack={() => go("main")} /> : null}
      {mode === "correction" ? (
        <CorrectionRequestForm
          target={{ type: "entry", id: ot.id, label: ot.folio, equipment: { code: ot.equipmentCode, plate: ot.equipmentPlate } }}
          onClose={() => go("main")}
          onSaved={() => { go("main"); toast(online ? "Pedido guardado. Enviando a tu jefatura…" : SYNC_DETAIL.pending) }}
        />
      ) : null}
      {mode === "record" ? (
        <>
          <p className="hint" style={{ marginTop: 0 }}>Esta OT pide {workOrderTypeText(ot).toLowerCase()}. Elige abajo qué vas a registrar.</p>
          <button type="button" className="btns wide" onClick={() => go("main")}>Volver</button>
        </>
      ) : null}
      {mode === "main" ? (
        <>
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <div className="mono" style={{ fontWeight: 600, fontSize: 17 }}>{eq}</div>
              <span className={`dtag t-${OT_STATUS_TONES[ot.status]}`}>{OT_STATUS_LABELS[ot.status]}</span>
            </div>
            {(ot.assignedToName && !mine) || view.pending ? (
              <p className="hint">{[ot.assignedToName && !mine ? ot.assignedToName : null, view.pending ? `Hay cambios ${SYNC_LABEL.pending.toLowerCase()}` : null].filter(Boolean).join(" · ")}</p>
            ) : null}
            {ot.outOfWorksite ? <p className="hint">Equipo de otra faena ({ot.currentWorksiteName ?? ot.worksiteName}). Puedes trabajarla igual.</p> : null}
            {onHistory ? <button type="button" className="lnk" style={{ marginTop: 4 }} onClick={() => onHistory(ot.vehicleId)}>Historial de mantenciones</button> : null}
            {/* De cuándo es lo que se ve (la entrega, el estado de los repuestos): el de la última descarga del catálogo (M14). */}
            <CatalogStamp />
          </div>
          {view.returnedReason ? <Banner><strong>Devuelta: {view.returnedReason}</strong><div>Corrige lo que falta, registra el trabajo de nuevo y registra la salida otra vez.</div></Banner> : null}
          {view.rejected.map((rejected) => (
            <Banner key={rejected.id} action={<button type="button" className="lnk" onClick={() => { void discardRejectedOtOp(rejected.id) }}>Entendido</button>}>
              <strong>{SYNC_LABEL.rejected}: {ACTION_LABEL[rejected.action]}</strong>
              <div>{rejected.message}</div>
            </Banner>
          ))}

          {/* Lo pedido y cuándo se entrega: lo que el mecánico necesita a la vista. */}
          <dl className="dl">
            <Row label="Pide">{workOrderTypeText(ot)}</Row>
            {ot.repairDescription ? <Row label="Reparación">{ot.repairDescription}</Row> : null}
            {entry ? (
              <Row label="Entrega estimada">
                <span className="mono nw">{formatDate(entry.estimatedDeliveryDate)}</span>
                {entregaVencida(ot) ? <span className="venc"> · vencida</span> : null}
              </Row>
            ) : null}
          </dl>

          {ot.items.length > 0 ? (
            <div className="card">
              <div className="cap" style={{ marginBottom: 8 }}>Trabajos pedidos{flags.canWork ? ` · ${view.unmarked === 0 ? "todos revisados" : `${view.unmarked} sin revisar`}` : ""}</div>
              {(["anexo", "mantencion"] as OtItemKind[]).map((kind) => {
                const items = ot.items.filter((item) => item.kind === kind)
                if (items.length === 0) return null
                return (
                  <div key={kind} style={{ marginTop: 6 }}>
                    <div className="hint" style={{ marginTop: 0 }}>{OT_ITEM_KIND_LABELS[kind]}</div>
                    <ul style={{ margin: "4px 0 0", padding: 0, listStyle: "none" }}>
                      {items.map((item) => (
                        <li key={item.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "4px 0", fontSize: 16 }}>
                          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{item.description}</span>
                          <strong style={{ flexShrink: 0 }}>{doneText(item.done)}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          ) : null}

          {view.linked.length > 0 ? (
            <div className="card">
              <div className="cap" style={{ marginBottom: 8 }}>Trabajo registrado</div>
              <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
                {view.linked.map((record) => (
                  <li key={record.id} style={{ padding: "3px 0", fontSize: 16 }}>
                    {record.kind === "P" ? "Preventiva" : "Correctiva"} · <span className="mono nw" style={{ fontSize: 14 }}>{record.folio ?? "Folio pendiente"}</span>{record.pending ? ` · ${SYNC_LABEL.pending.toLowerCase()}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {correction.kind !== "available" && mine && ot.entry ? <CorrectionStatusLine state={correction} /> : null}

          {partsInBody ? <OtPartsSection view={view} request={partsRequest} askInFooter={askInFooter} /> : null}

          {/* Sin nada que hacer (OT por recibir o cerrada), los datos son el contenido: se abren solos. */}
          <Fold id={`ot-datos-${ot.id}`} label="Datos de la orden" defaultOpen={primary === null}>
            <dl className="dl">
              <Row label="Solicitó">{ot.requesterName} · <span className="mono nw">{formatDate(ot.requestDate)}</span></Row>
              {ot.observations ? <Row label="Observaciones">{ot.observations}</Row> : null}
              {entry ? (
                <>
                  <Row label="Taller">{workshopSummary({ workshopKind: entry.workshopKind, workshopName: entry.workshopName })}</Row>
                  {entry.workshopManagerName ? <Row label="Encargado">{entry.workshopManagerName}</Row> : null}
                  {entry.operatorName ? <Row label="Operador">{entry.operatorName}</Row> : null}
                  <Row label="Ingreso"><span className="mono nw">{formatDateTime(entry.entryAt)}</span></Row>
                  {meter ? <Row label={meterLabel(entry.odometer != null ? "km" : "h")}><span className="mono">{meter}</span></Row> : null}
                </>
              ) : null}
              {ot.exitAt ? <Row label="Salida de taller"><span className="mono nw">{formatDateTime(ot.exitAt)}</span></Row> : null}
            </dl>
          </Fold>

          {hasMore ? (
            <section className="sect" aria-labelledby={`ot-mas-${ot.id}`}>
              <div className="cap" id={`ot-mas-${ot.id}`}>Más acciones</div>
              {secondary.map((action) => (
                <div key={action.label} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <button type="button" className="btns wide" onClick={action.onClick}>{action.label}</button>
                  {action.hint ? <p className="hint" style={{ margin: 0 }}>{action.hint}</p> : null}
                </div>
              ))}
              {askParts ? <AskPartsButton request={partsRequest} /> : null}
              {flags.canWork && noSchedule ? <p className="hint" style={{ marginTop: 0 }}>La preventiva no está disponible: el equipo no tiene pauta.</p> : null}
            </section>
          ) : null}
          <FieldError message={op.error ?? undefined} />
          <OtPartsSheet view={view} request={partsRequest} />
        </>
      ) : null}
    </Sheet>
  )
}
