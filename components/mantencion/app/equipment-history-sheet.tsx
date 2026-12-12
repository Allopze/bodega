"use client"

import { useEffect, useRef, useState } from "react"
import { brandAndModel, dueText, EQUIPMENT_STATE_LABEL, formatReading, oilChangeText, recordKindText } from "@/lib/mantencion/format"
import { equipmentLabel } from "@/lib/mantencion/client/fleet-view"
import type { AppHistoryRecord } from "@/lib/mantencion/contracts"
import { formatDate, formatDateTime } from "@/lib/utils"
import { useAppData } from "./app-context"
import { Sheet } from "./dialog"
import { IconChevronRight } from "./icons"
import { RecordDetailBody } from "./record-detail-sheet"
import { refreshHistory } from "@/lib/mantencion/client/history-sync"
import { useFleetHistory } from "./use-history"

/** Lo que el trabajo dice en una línea: la pauta usada o, en una correctiva, qué se hizo. */
function summaryText(record: AppHistoryRecord): string {
  if (record.corrective) return record.corrective.description
  return record.schedule?.name ?? ""
}

function HistoryRow({ record, onOpen }: { record: AppHistoryRecord; onOpen: (record: AppHistoryRecord) => void }) {
  const summary = summaryText(record)
  return (
    <button type="button" className="duerow" data-record-id={record.id} onClick={() => onOpen(record)}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 16, lineHeight: 1.25 }}>{formatDate(record.workDate)} · {recordKindText(record.kind, record.schedule?.intervalValue ?? null, record.unit)}</div>
        <div className="d"><span className="mono nw" style={{ fontSize: 14 }}>{record.folio ?? "Folio pendiente"}</span> · <span className="nw">{formatReading(record.reading, record.unit)}</span></div>
        {summary ? <div className="d" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere" }}>{summary}</div> : null}
        {record.oilChanges && record.oilChanges.length > 0 ? <div className="d">Cambio de aceite: {record.oilChanges.map(oilChangeText).join(" · ")}</div> : null}
        <div className="d">{record.executorKind === "externo" ? `${record.executorName} (taller externo)` : record.executorName}</div>
      </div>
      <IconChevronRight />
    </button>
  )
}

/** El último cambio de aceite de cada componente en lo bajado (los registros vienen del más nuevo al más viejo). */
function lastOilChanges(records: readonly AppHistoryRecord[]): Array<{ component: string; liters: number | null; workDate: string }> {
  const seen = new Map<string, { component: string; liters: number | null; workDate: string }>()
  for (const record of records) for (const change of record.oilChanges ?? []) if (!seen.has(change.component)) seen.set(change.component, { ...change, workDate: record.workDate })
  return [...seen.values()]
}

/**
 * Historial de mantenciones de un equipo de la flota (de cualquier faena y de
 * cualquier mecánico), bajado al teléfono: se lee sin señal. Tocar un trabajo
 * muestra su detalle con fotos dentro de la misma hoja (no se apilan hojas: el
 * foco y «Esc» de una hoja no deben pelear con los de otra). La salida del detalle es «‹ Historial» en la cabecera fija de la
 * hoja (P0-2): en el iPhone con la app instalada no hay botón ni gesto de atrás, y un detalle con fotos se desplaza mucho.
 */
export function EquipmentHistorySheet({ vehicleId, onClose }: { vehicleId: string; onClose: () => void }) {
  const { rows, online, account } = useAppData()
  const history = useFleetHistory()
  // Al abrir, se pide el historial de nuevo (con señal): un trabajo recién firmado tiene que verse aquí sin esperar al
  // refresco periódico. Sin cambios el servidor contesta 304 por el ETag; dos aperturas seguidas comparten la petición.
  const userId = account.userId
  useEffect(() => { if (typeof navigator === "undefined" || navigator.onLine !== false) void refreshHistory(userId) }, [userId])
  const [openId, setOpenId] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const returning = useRef<string | null>(null)

  const row = rows.find((entry) => entry.eq.id === vehicleId) ?? null
  const records = history.byVehicle?.[vehicleId] ?? []
  const opened = openId ? records.find((record) => record.id === openId) ?? null : null
  const label = row ? equipmentLabel(row.eq) : null
  const worksite = row?.eq.worksiteName ?? records[0]?.worksiteName ?? null

  // El foco sigue al contenido: al abrir un detalle, a «Volver»; al volver, a la fila que se tocó.
  const openedId = opened?.id ?? null
  useEffect(() => {
    if (openedId) { document.querySelector<HTMLElement>(".sheet-back")?.focus(); return }
    const id = returning.current
    returning.current = null
    if (id) Array.from(list.current?.querySelectorAll<HTMLElement>("[data-record-id]") ?? []).find((el) => el.dataset.recordId === id)?.focus()
  }, [openedId])

  const current = row?.status.currentReading ?? null
  const state = row ? EQUIPMENT_STATE_LABEL[row.status.state] : null
  const due = row ? dueText(row.status, row.eq.unit) : ""
  // Informativo (P0-3, opción b): el cambio de aceite de una correctiva no mueve el hito de la pauta; se ve aquí, junto al estado.
  const oils = lastOilChanges(records)

  return (
    <Sheet title={opened ? opened.folio ?? "Registro" : "Historial de mantenciones"} onClose={onClose}
      back={opened ? { label: "Historial", onClick: () => { returning.current = opened.id; setOpenId(null) } } : undefined}>
      {opened ? (
        <>
          <RecordDetailBody record={opened} />
          <button type="button" className="btns wide" onClick={() => { returning.current = opened.id; setOpenId(null) }}>Volver al historial</button>
        </>
      ) : (
        <>
          <div className="eqsum" style={{ alignItems: "flex-start", flexDirection: "column", gap: 4 }}>
            <div className="c">{label ?? "Equipo"}</div>
            {row ? <div className="hint" style={{ margin: 0 }}>{brandAndModel(row.eq.brandName, row.eq.model)} · {row.eq.typeName}</div> : null}
            {worksite ? <div className="hint" style={{ margin: 0 }}>{worksite}</div> : null}
            {current && row ? (
              <div className="hint" style={{ margin: 0 }}>Última lectura: <span className="nw">{formatReading(current.value, row.eq.unit)}</span> · <span className="nw">{formatDate(current.date)}</span></div>
            ) : null}
            {state ? <div className="hint" style={{ margin: 0 }}><strong style={{ color: "var(--ink)" }}>{state}</strong>{due ? ` · ${due}` : ""}</div> : null}
            {oils.length > 0 ? (
              <div className="hint" style={{ margin: 0 }}>Último cambio de aceite: {oils.map((change) => `${oilChangeText(change)} (${formatDate(change.workDate)})`).join(" · ")}</div>
            ) : null}
          </div>

          <div ref={list} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {history.byVehicle === null ? (
              history.refreshing || online ? (
                <p className="empty" role="status">{history.failed && !history.refreshing ? "No pudimos bajar el historial. Intenta de nuevo en un rato." : "Bajando el historial…"}</p>
              ) : (
                <p className="empty">Todavía no bajamos el historial y no hay señal. Conéctate una vez para verlo; después se lee sin señal.</p>
              )
            ) : records.length === 0 ? (
              <p className="empty">Este equipo no tiene mantenciones registradas todavía. Se llena cuando registres una preventiva o correctiva.</p>
            ) : (
              <>
                <div className="cap" role="status">{records.length === 1 ? "Última mantención" : `Últimas ${records.length} mantenciones`}</div>
                {records.map((record) => <HistoryRow key={record.id} record={record} onOpen={(next) => setOpenId(next.id)} />)}
              </>
            )}
          </div>

          {history.byVehicle !== null && (history.updatedAt || history.failed) ? (
            <div className="stamp">
              {history.updatedAt ? <>Historial actualizado el <span className="mono">{formatDateTime(history.updatedAt)}</span></> : null}
              {history.failed ? <div role="status" style={{ marginTop: 4 }}>Sin señal: puede faltar lo más reciente.</div> : null}
            </div>
          ) : null}
          <button type="button" className="btns wide" onClick={onClose}>Cerrar</button>
        </>
      )}
    </Sheet>
  )
}
