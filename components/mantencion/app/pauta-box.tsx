"use client"

import { useId, useState, type Dispatch } from "react"
import { formatReading } from "@/lib/mantencion/format"
import type { FleetRow } from "@/lib/mantencion/client/fleet-view"
import type { FlowAction } from "@/lib/mantencion/client/flow"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import type { LectureAnalysis } from "@/lib/mantencion/client/flow-validate"
import { milestoneView } from "@/lib/mantencion/client/milestone-view"
import type { MantScheduleSnapshot } from "@/lib/mantencion/types"
import { EquipmentHistorySheet } from "./equipment-history-sheet"
import { IconChevronDown, IconChevronUp } from "./icons"
import { FieldError } from "./ui"

/**
 * Lo que toca hacer (UI-PAN-6, la pendiente se hace siempre): qué mantención toca según lo que ya se hizo, no según la lectura.
 * En la app es una sola línea, «Toca la de 10.000 km · 26 ítems» (crítica 2026-12-01, R3); el atraso, lo que está por confirmar
 * y la anterior van tras «Ver detalle». El mecánico no elige otra mantención ni salta a la que sigue: sólo jefatura (con motivo). La
 * excepción es la primera del equipo (sin anterior): ahí se confirma cuál toca.
 *
 * La PAUTA sí la elige el mecánico entre las del tipo del equipo (`pautas`), sin motivo (Trinorma 2026-12): la sugerida va marcada.
 * Cambiarla recalcula el servicio y el checklist (el de la pauta elegida).
 */
export function PautaBox({ draft, dispatch, row, analysis, canAdjustMilestone = false, pautas = [] }: {
  draft: FlowDraft
  dispatch: Dispatch<FlowAction>
  row: FleetRow
  analysis: LectureAnalysis
  canAdjustMilestone?: boolean
  /** Pautas que el mecánico puede elegir; la primera es la sugerida (la del equipo). */
  pautas?: readonly MantScheduleSnapshot[]
}) {
  const { schedule, suggestion, intervalValue, value } = analysis
  const [historyOpen, setHistoryOpen] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const detailId = useId()
  const pautaLabelId = useId()
  const suggestedPautaId = row.schedule?.id ?? null
  const unit = row.eq.unit
  if (!schedule || schedule.intervals.length === 0) {
    return (
      <div className="card">
        <p className="pbox-line">Este equipo no tiene pauta</p>
        <p className="hint">Avisa a tu supervisor; mientras tanto puedes registrar una correctiva.</p>
        <FieldError message={draft.errors.schedule} />
      </div>
    )
  }
  const view = milestoneView(analysis, row)
  if (value === null || !suggestion || intervalValue === null || !view) {
    return <p className="hint" style={{ margin: 0 }}>Escribe la lectura para ver qué mantención toca.</p>
  }

  const ancla = view.mode === "ancla"
  const open = ancla && (draft.intervalOpen || analysis.manual)

  return (
    <div className="card pbox">
      <div className="pbox-row">
        <p className="pbox-line" data-testid="hito-titular">{view.summary}</p>
        <button type="button" className="lnk" aria-expanded={detailOpen} aria-controls={detailId} onClick={() => setDetailOpen((shown) => !shown)}>
          {detailOpen ? "Ocultar detalle" : "Ver detalle"}{detailOpen ? <IconChevronUp /> : <IconChevronDown />}
        </button>
      </div>
      {view.confirm ? <p className="hint">{view.confirm}</p> : null}
      {pautas.length > 1 && schedule ? (
        <div style={{ marginTop: 12 }}>
          <p id={pautaLabelId} className="hint" style={{ margin: "0 0 4px", fontWeight: 600 }}>Pauta a usar</p>
          <div className="ivchips" role="group" aria-labelledby={pautaLabelId}>
            {pautas.map((pauta) => (
              <button key={pauta.id} type="button" aria-pressed={pauta.id === schedule.id}
                onClick={() => dispatch({ type: "pickSchedule", schedule: pauta })}>
                {pauta.name}{pauta.id === suggestedPautaId ? <small>Sugerida</small> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {detailOpen ? (
        <div id={detailId} className="pbox-detail">
          {view.details.map((line) => <p key={line} className="hint">{line}</p>)}
          {/* La hoja se abre encima del registro: el borrador no se toca. */}
          <button type="button" className="lnk" aria-haspopup="dialog" aria-label="Ver historial del equipo" onClick={() => setHistoryOpen(true)}>Ver historial</button>
        </div>
      ) : null}
      {historyOpen ? <EquipmentHistorySheet vehicleId={row.eq.id} onClose={() => setHistoryOpen(false)} /> : null}

      {view.mode === "pendiente" && canAdjustMilestone ? (
        draft.skipNext ? (
          <div style={{ marginTop: 14 }}>
            <p className="hint" style={{ fontWeight: 600 }}>{view.skipping}</p>
            <label className="lbl" htmlFor="ivmot" style={{ fontSize: 16 }}>¿Por qué se hace la que sigue?</label>
            <input id="ivmot" className={draft.errors.ivReason ? "inp bad" : "inp"} value={draft.intervalReason} maxLength={500} placeholder="Ej: se adelantó por la parada del contrato" aria-invalid={Boolean(draft.errors.ivReason)}
              onChange={(event) => dispatch({ type: "patch", patch: { intervalReason: event.target.value } })} />
            <FieldError message={draft.errors.ivReason} />
            <button type="button" className="lnk" style={{ marginTop: 4 }} onClick={() => dispatch({ type: "patch", patch: { skipNext: false, intervalReason: "" } })}>Volver a la que toca</button>
          </div>
        ) : (
          <button type="button" className="lnk" style={{ marginTop: 6 }} onClick={() => dispatch({ type: "patch", patch: { skipNext: true } })}>{view.skipLabel}</button>
        )
      ) : null}

      {ancla ? (
        open ? (
          <>
            <div className="ivchips" role="group" aria-label="Mantención a usar">
              {schedule.intervals.map((interval, index) => (
                <button key={interval} type="button" aria-pressed={interval === intervalValue}
                  onClick={() => dispatch({ type: "patch", patch: { intervalIndex: interval === suggestion.intervalValue ? null : index } })}>
                  {formatReading(interval, unit)}{interval === suggestion.intervalValue ? <small>sugerida</small> : null}
                </button>
              ))}
            </div>
            {analysis.manual ? (
              <div style={{ marginTop: 14 }}>
                <label className="lbl" htmlFor="ivmot" style={{ fontSize: 16 }}>¿Por qué haces otra?</label>
                <input id="ivmot" className={draft.errors.ivReason ? "inp bad" : "inp"} value={draft.intervalReason} maxLength={500} placeholder="Ej: la anterior quedó incompleta" aria-invalid={Boolean(draft.errors.ivReason)}
                  onChange={(event) => dispatch({ type: "patch", patch: { intervalReason: event.target.value } })} />
                <FieldError message={draft.errors.ivReason} />
              </div>
            ) : (
              <button type="button" className="lnk" style={{ marginTop: 4 }} onClick={() => dispatch({ type: "patch", patch: { intervalOpen: false, intervalIndex: null } })}>Usar la sugerida</button>
            )}
          </>
        ) : (
          <button type="button" className="lnk" style={{ marginTop: 6 }} onClick={() => dispatch({ type: "patch", patch: { intervalOpen: true } })}>Elegir otra</button>
        )
      ) : null}
    </div>
  )
}
