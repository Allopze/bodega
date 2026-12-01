"use client"

import { useState, type Dispatch } from "react"
import { formatReading } from "@/lib/mantencion/format"
import type { FleetRow } from "@/lib/mantencion/client/fleet-view"
import type { FlowAction } from "@/lib/mantencion/client/flow"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import type { LectureAnalysis } from "@/lib/mantencion/client/flow-validate"
import { milestoneView } from "@/lib/mantencion/client/milestone-view"
import { EquipmentHistorySheet } from "./equipment-history-sheet"
import { FieldError } from "./ui"

// La app del mecánico tiene su propia paleta (mant-app.css): rojo de error, naranja oscuro de aviso y tinta.
const TONE_COLOR = { ok: "var(--ink)", warn: "var(--ord)", danger: "var(--err)", muted: "var(--gr)" } as const

/**
 * Recuadro «Intervalo que toca» (UI-PAN-6, la pendiente se hace siempre): dice qué mantención toca según lo que ya se hizo, no
 * según la lectura. Sólo jefatura puede hacer la que sigue (con motivo); el mecánico no elige otro intervalo. La excepción es el
 * primer registro de un equipo (sin anterior): ahí se confirma cuál toca.
 */
export function PautaBox({ draft, dispatch, row, analysis, canAdjustMilestone = false }: { draft: FlowDraft; dispatch: Dispatch<FlowAction>; row: FleetRow; analysis: LectureAnalysis; canAdjustMilestone?: boolean }) {
  const { schedule, suggestion, intervalValue, value } = analysis
  const [historyOpen, setHistoryOpen] = useState(false)
  const unit = row.eq.unit
  if (!schedule || schedule.intervals.length === 0) {
    return (
      <div className="card">
        <div className="cap">Intervalo que toca</div>
        <p className="hint">Este equipo no tiene pauta asignada. Avisa a tu supervisor; mientras tanto puedes registrar una correctiva.</p>
        <FieldError message={draft.errors.schedule} />
      </div>
    )
  }
  const view = milestoneView(analysis, row)
  if (value === null || !suggestion || intervalValue === null || !view) {
    return (
      <div className="card">
        <div className="cap">Intervalo que toca · {schedule.name}</div>
        <p className="hint">Escribe la lectura para ver qué intervalo toca.</p>
      </div>
    )
  }

  const ancla = view.mode === "ancla"
  const open = ancla && (draft.intervalOpen || analysis.manual)

  return (
    <div className="card">
      <div className="cap">Intervalo que toca · {schedule.name}</div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginTop: 8 }}>
        <div className="big">{formatReading(intervalValue, unit)}</div>
        <div className="hint" style={{ margin: 0 }}>{analysis.items.length} ítems</div>
      </div>
      <p className="hint" style={{ color: TONE_COLOR[view.tone], fontWeight: view.mode === "pendiente" ? 600 : undefined }} data-testid="hito-titular">{view.headline}</p>
      {view.hint ? <p className="hint">{view.hint}</p> : null}
      {view.previous ? <p className="hint">{view.previous}</p> : null}
      {/* La hoja se abre encima del registro: el borrador no se toca. */}
      <button type="button" className="lnk" style={{ marginTop: 2 }} aria-haspopup="dialog" aria-label="Ver historial del equipo" onClick={() => setHistoryOpen(true)}>Ver historial</button>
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
            <div className="ivchips" role="group" aria-label="Intervalo a usar">
              {schedule.intervals.map((interval, index) => (
                <button key={interval} type="button" aria-pressed={interval === intervalValue}
                  onClick={() => dispatch({ type: "patch", patch: { intervalIndex: interval === suggestion.intervalValue ? null : index } })}>
                  {formatReading(interval, unit)}{interval === suggestion.intervalValue ? <small>sugerida</small> : null}
                </button>
              ))}
            </div>
            {analysis.manual ? (
              <div style={{ marginTop: 14 }}>
                <label className="lbl" htmlFor="ivmot" style={{ fontSize: 16 }}>¿Por qué usas otro intervalo?</label>
                <input id="ivmot" className={draft.errors.ivReason ? "inp bad" : "inp"} value={draft.intervalReason} maxLength={500} placeholder="Ej: la anterior quedó incompleta" aria-invalid={Boolean(draft.errors.ivReason)}
                  onChange={(event) => dispatch({ type: "patch", patch: { intervalReason: event.target.value } })} />
                <FieldError message={draft.errors.ivReason} />
              </div>
            ) : (
              <button type="button" className="lnk" style={{ marginTop: 4 }} onClick={() => dispatch({ type: "patch", patch: { intervalOpen: false, intervalIndex: null } })}>Usar la sugerida</button>
            )}
          </>
        ) : (
          <button type="button" className="lnk" style={{ marginTop: 6 }} onClick={() => dispatch({ type: "patch", patch: { intervalOpen: true } })}>Elegir otro intervalo</button>
        )
      ) : null}
    </div>
  )
}
