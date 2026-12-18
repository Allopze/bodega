"use client"

import { useId, useState } from "react"
import { clipText, dueText, plural } from "@/lib/mantencion/format"
import { daysInWorkshopText, RECENT_STATE_LABEL, shortWhen, type RecentRow, type RejectedNote } from "@/lib/mantencion/client/home-model"
import { equipmentLabel, isWorkOrderEntry, workshopWorkOrderId, type FleetRow, type WorkshopEntry } from "@/lib/mantencion/client/fleet-view"
import type { AppHistoryRecord, CatalogObservation, CorrectionSeed } from "@/lib/mantencion/contracts"
import type { FlowDraft } from "@/lib/mantencion/client/flow-types"
import type { QueueRecordItem } from "@/lib/mantencion/client/types"
import { SYNC_LABEL } from "@/lib/mantencion/client/sync-labels"
import { IconCheck, IconChevronDown, IconChevronRight, IconChevronUp } from "./icons"
import { Banner } from "./ui"

/** Cuántos equipos que tocan se ven de entrada; el resto queda tras «Ver los N equipos». */
export const DUE_HOME_LIMIT = 5

/**
 * «Le toca mantención». `rows` trae TODOS los que tocan (ya ordenados): la sección dice cuántos son y, si pasan del límite, corta
 * y termina en «Ver los N equipos», que los despliega en el mismo lugar (SIM-APP-2: antes se cortaba en 5 sin avisar).
 */
export function DueSection({ rows, onPick, limit = DUE_HOME_LIMIT }: { rows: FleetRow[]; onPick: (row: FleetRow) => void; limit?: number }) {
  const [all, setAll] = useState(false)
  const listId = useId()
  if (rows.length === 0) return null
  const capped = rows.length > limit
  const shown = capped && !all ? rows.slice(0, limit) : rows
  return (
    <section className="sect" aria-labelledby="h-due">
      {/* El total va fuera del rótulo de la región: ésta se sigue llamando «Le toca mantención». */}
      <div className="cap"><span id="h-due">Le toca mantención</span> · {rows.length}</div>
      <div id={listId} className="sect">
      {shown.map((row) => (
        <button key={row.eq.id} type="button" className="duerow" onClick={() => onPick(row)}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="c">{equipmentLabel(row.eq)}</div>
            {/* Cada tramo («Toca la de 160.000 km», «pasada por 2.831 km») va entero, pero la frase sí puede partir en
                dos líneas: con `nw` en el contenedor entero se metía debajo de la etiqueta (UIUX-110, UI-FIC-8). */}
            <div className="d">{dueText(row.status, row.eq.unit).split(" · ").map((part, index) => (
              <span key={index}>{index > 0 ? " · " : ""}<span className="nw">{part}</span></span>
            ))}</div>
          </div>
          {row.status.state === "vencida" ? <span className="dtag v">Vencida</span> : <span className="dtag p">Próxima</span>}
          <IconChevronRight />
        </button>
      ))}
      </div>
      {capped ? (
        <button type="button" className="lnk" aria-expanded={all} aria-controls={listId} onClick={() => setAll((value) => !value)}>
          {all ? "Ver menos" : `Ver los ${rows.length} equipos`}{all ? <IconChevronUp /> : <IconChevronDown />}
        </button>
      ) : null}
    </section>
  )
}

export function WorkshopSection({ entries, onUpdate, onOpenWorkOrder }: {
  entries: WorkshopEntry[]
  onUpdate: (entry: WorkshopEntry) => void
  /** Abre la OT del equipo: su ingreso, ítems y salida se registran ahí. */
  onOpenWorkOrder: (workOrderId: string) => void
}) {
  if (entries.length === 0) return null
  return (
    <section className="sect" aria-labelledby="h-taller">
      <div className="cap" id="h-taller">{entries.length === 1 ? "Equipo en taller" : "Equipos en taller"}</div>
      {entries.map((entry) => {
        // En taller por una orden de trabajo: el ingreso y la salida se registran
        // en la OT, no con «Sigue en taller» / «Ya salió» (que son de la correctiva).
        const viaWorkOrder = isWorkOrderEntry(entry)
        const stale = entry.stale && !viaWorkOrder
        return (
          <div key={entry.recordId} className={stale ? "trow stale" : "trow"}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="mono nw" style={{ fontWeight: 600, fontSize: 15 }}>{equipmentLabel({ code: entry.equipmentCode, plate: entry.equipmentPlate })}</div>
              <div style={{ fontSize: 15, color: "var(--gr)", marginTop: 3 }}>
                {daysInWorkshopText(entry.daysStopped)}
                {/* De dónde viene el taller: la regla de negocio no cambia, pero la tarjeta lo dice (SIM-APP-11). */}
                {" · "}{viaWorkOrder ? `Por ${entry.folio ?? "OT"}` : `Por correctiva${entry.folio ? ` ${entry.folio}` : ""}`}
                {stale ? <>. <strong style={{ color: "var(--ink)" }}>Toca actualizar.</strong></> : null}
              </div>
            </div>
            {viaWorkOrder
              ? <button type="button" className="obtn" onClick={() => onOpenWorkOrder(workshopWorkOrderId(entry))} aria-label={`Abrir la OT de ${entry.equipmentCode}`}>Abrir la OT</button>
              : <button type="button" className="obtn" onClick={() => onUpdate(entry)} aria-label={`Actualizar estado de ${entry.equipmentCode}`}>Actualizar estado</button>}
          </div>
        )
      })}
    </section>
  )
}

function PillFor({ row }: { row: RecentRow }) {
  // «Anulado» se pinta como en la web: rojo (danger), no ámbar como «Por enviar» (SIM-APP-4).
  if (row.voided) return <span className="dtag t-danger">Anulado</span>
  if (row.state === "sent") return <span className="pill sent"><IconCheck />{RECENT_STATE_LABEL.sent}</span>
  if (row.state === "sending") return <span className="pill sending">{RECENT_STATE_LABEL.sending}</span>
  if (row.state === "rejected") return <span className="pill rej">{RECENT_STATE_LABEL.rejected}</span>
  return <span className="pill pend">{RECENT_STATE_LABEL[row.state]}</span>
}

/**
 * «Mis últimos registros». Si el registro está en el historial bajado al teléfono
 * (`records`, por id), la fila se toca y abre su detalle; si no, queda como
 * siempre: sólo informa (un registro sin enviar o muy antiguo no tiene detalle).
 */
export function RecentSection({ rows, now, records, onOpen }: {
  rows: RecentRow[]
  now: number
  records?: ReadonlyMap<string, AppHistoryRecord>
  onOpen?: (record: AppHistoryRecord) => void
}) {
  return (
    <section className="sect tight" aria-labelledby="h-mios">
      <div className="cap" id="h-mios" style={{ marginBottom: 4 }}>Mis últimos registros</div>
      {rows.length === 0 ? <p className="empty">Aún no tienes registros.</p> : rows.map((row) => {
        const record = onOpen ? records?.get(row.id) : undefined
        const content = (
          <>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="c">{equipmentLabel({ code: row.equipmentCode, plate: row.equipmentPlate })}</div>
              <div className="d">
                {row.title} · {shortWhen(row.when, now)} · <span className="mono nw" style={{ fontSize: 14 }}>{row.folio ?? "Folio pendiente"}</span>
              </div>
            </div>
            <PillFor row={row} />
          </>
        )
        return record && onOpen ? (
          <button key={row.id} type="button" className="rrow" style={{ width: "100%", minHeight: 64, background: "transparent", borderTop: 0, borderInline: 0, textAlign: "left", color: "inherit" }} onClick={() => onOpen(record)}>
            {content}
            <IconChevronRight />
          </button>
        ) : <div key={row.id} className="rrow">{content}</div>
      })}
    </section>
  )
}

export function RejectedSection({ items, onFix, onDiscard }: {
  items: QueueRecordItem[]
  onFix: (item: QueueRecordItem) => void
  onDiscard: (item: QueueRecordItem) => void
}) {
  if (items.length === 0) return null
  return (
    <section className="sect" aria-labelledby="h-rej">
      <div className="cap" id="h-rej">Por corregir</div>
      {items.map((item) => (
        <div key={item.id} className="banner" style={{ flexDirection: "column", alignItems: "stretch" }}>
          <div className="banner-text">
            <strong>{item.summary.equipmentCode} · {item.summary.kind === "P" ? "Preventiva" : "Correctiva"}</strong>
            <div>La plataforma no lo aceptó: {item.rejection?.message ?? item.lastError ?? "revisa los datos."}</div>
            <div className="hint">Está guardado en el teléfono: no se perdió nada.</div>
          </div>
          <div className="banner-actions">
            <button type="button" className="btns" onClick={() => onFix(item)} aria-label={`Corregir y reenviar ${item.summary.equipmentCode}`}>Corregir y reenviar</button>
            <button type="button" className="btns" onClick={() => onDiscard(item)} aria-label={`Descartar ${item.summary.equipmentCode}`}>Descartar</button>
          </div>
        </div>
      ))}
    </section>
  )
}

/** El motivo de una anulación puede ser largo: la tarjeta lleva el comienzo; el registro, su detalle. */
const VOID_REASON_CLIP = 200

/**
 * Registros míos que la jefatura anuló y todavía no tienen su corrección (MEC-COR-3, D28). «Crear registro corregido» abre el
 * registro nuevo con los datos del anulado, parado en Revisar; las fotos se sacan de nuevo.
 */
export function VoidedSection({ seeds, equipmentOf, onCorrect }: {
  seeds: CorrectionSeed[]
  equipmentOf: (vehicleId: string) => string | null
  onCorrect: (seed: CorrectionSeed) => void
}) {
  if (seeds.length === 0) return null
  return (
    <section className="sect" aria-labelledby="h-anulados">
      <div className="cap" id="h-anulados">{seeds.length === 1 ? "Registro anulado" : "Registros anulados"}</div>
      {seeds.map((seed) => {
        const equipment = equipmentOf(seed.vehicleId)
        const what = `${seed.kind === "P" ? "Preventiva" : "Correctiva"}${seed.folio ? ` ${seed.folio}` : ""}`
        return (
          <div key={seed.recordId} className="banner" style={{ flexDirection: "column", alignItems: "stretch" }}>
            <div className="banner-text">
              <strong>{equipment ? `${equipment} · ` : ""}{what}</strong>
              <div>Se anuló: {clipText(seed.voidReason, VOID_REASON_CLIP)}</div>
              <div className="hint">Se rehace con los mismos datos: cambia lo que estaba mal y saca las fotos de nuevo.</div>
            </div>
            <div className="banner-actions">
              <button type="button" className="btns" onClick={() => onCorrect(seed)} aria-label={`Crear registro corregido de ${what}${equipment ? ` de ${equipment}` : ""}`}>Crear registro corregido</button>
            </div>
          </div>
        )
      })}
    </section>
  )
}

/** Rechazos que no son registros (taller, respuesta, OT): se leen y se quitan con «Entendido». */
export function RejectedNotesSection({ notes, onDismiss }: { notes: RejectedNote[]; onDismiss: (note: RejectedNote) => void }) {
  if (notes.length === 0) return null
  return (
    <section className="sect" aria-labelledby="h-rej-notes">
      <div className="cap" id="h-rej-notes">{SYNC_LABEL.rejected}s</div>
      {notes.map((note) => (
        <Banner key={note.id} action={<button type="button" className="lnk" onClick={() => onDismiss(note)} aria-label={`Entendido: ${note.title}`}>Entendido</button>}>
          <strong>{note.title}</strong>
          <div>{note.message}</div>
        </Banner>
      ))}
    </section>
  )
}

/**
 * Observaciones de la supervisión por responder: una línea, no una franja de aviso (crítica 2026-12-01, R2). Con OT abiertas va
 * bajo ellas; sin OT, en el mismo lugar de antes. Abre la misma hoja para ver y responder.
 */
export function ObservationLine({ observations, onOpen }: { observations: CatalogObservation[]; onOpen: () => void }) {
  if (observations.length === 0) return null
  return (
    <button type="button" className="obsl" aria-haspopup="dialog" onClick={onOpen}>
      <span className="obsl-t">{plural(observations.length, "observación por responder", "observaciones por responder")}</span>
      <span className="obsl-v">Ver<IconChevronRight /></span>
    </button>
  )
}

export function DraftBanners({ drafts, equipmentOf, onResume, onDiscard }: {
  drafts: FlowDraft[]
  equipmentOf: (vehicleId: string | null) => string | null
  onResume: (draft: FlowDraft) => void
  onDiscard: (draft: FlowDraft) => void
}) {
  if (drafts.length === 0) return null
  return (
    <section className="sect" aria-label="Registros sin terminar">
      {drafts.map((draft) => {
        const label = equipmentOf(draft.vehicleId)
        const what = `${draft.kind === "P" ? "Preventiva" : "Correctiva"} sin terminar${label ? ` · ${label}` : ""}`
        return (
          <Banner key={draft.id} tone="ok">
            <strong>{what}</strong>
            <div>Tu avance está guardado en este teléfono.</div>
            <div className="banner-actions">
              <button type="button" className="btns" onClick={() => onResume(draft)} aria-label={`Seguir ${what}`}>Seguir</button>
              <button type="button" className="btns" onClick={() => onDiscard(draft)} aria-label={`Descartar ${what}`}>Descartar</button>
            </div>
          </Banner>
        )
      })}
    </section>
  )
}
