"use client"

import { useId, useState } from "react"
import { shortWhen } from "@/lib/mantencion/client/home-model"
import { noteDeliveryText, splitMyNotes, statusSinceText, type MyNote, type MyNoteLine } from "@/lib/mantencion/client/parts-notes-model"
import { qtyText } from "@/lib/mantencion/client/ot-model"
import { quantityPreview } from "@/lib/mantencion/quantity"
import { discardRejectedNote } from "@/lib/mantencion/client/queue"
import { useAppData } from "./app-context"
import { CatalogStamp } from "./catalog-stamp"
import { CorrectionAction } from "./correction-request"
import { Sheet } from "./dialog"
import { IconChevronDown, IconChevronUp } from "./icons"
import { StageIcon } from "./ot-parts-section"
import { VoidNoteDialog } from "./void-note-dialog"

/**
 * «Mis notas»: las notas de pedido de repuestos del mecánico, con y sin OT, con su estado en palabras, el motivo a la vista
 * cuando está en espera, rechazada o anulada (o una línea rechazada) y el avance de lo que llegó por línea («Llegó 2 de 5»).
 * Las que aún están en el teléfono salen «Por enviar». Es una lista de lectura: pedir más se hace desde «Pedir repuestos». Lo único que se
 * hace aquí es corregir lo ya enviado: «Pedir corrección» (MEC-COR-1) y, mientras la nota siga «Enviada», «Anular el pedido» (MEC-COR-4).
 */

function LineRow({ line }: { line: MyNoteLine }) {
  // La unidad concuerda con la cantidad («2 bidones», «1,5 litros»), igual que en la web (UI-NP-9).
  const amount = line.unit && line.unit !== "unidad" ? quantityPreview(line.quantity, line.unit) : qtyText(line.quantity)
  return (
    <li className="prow">
      <span className={`pico ${line.tone}`} aria-hidden="true"><StageIcon line={line} /></span>
      <div className="prtxt">
        <div className="prname"><span className="prq">{amount}</span> <span>{line.description}</span></div>
        <div className={`pst ${line.tone}`}>{line.label}</div>
        {line.detail ? <div className="hint" style={{ marginTop: 0 }}>{line.detail}</div> : null}
      </div>
    </li>
  )
}

/** Sin OT (insumos del taller, o un pedido antiguo): la faena; con OT: el equipo y su folio. */
function whereOf(note: MyNote): string {
  if (note.workOrderFolio) return [note.equipment, note.workOrderFolio].filter(Boolean).join(" · ")
  return note.worksiteName ? `Taller · ${note.worksiteName}` : "Taller · sin OT"
}

/** El avance de lo pedido: «Llegó 1 de 3 repuestos». Las líneas rechazadas no se esperan, no cuentan. */
function arrivalsText(note: MyNote): string {
  return `${note.arrivedLines === 1 ? "Llegó" : "Llegaron"} ${note.arrivedLines} de ${note.expectedLines} ${note.expectedLines === 1 ? "repuesto" : "repuestos"}`
}

/**
 * «Pedir corrección» de una nota (MEC-COR-1): sólo la que ya está en la plataforma (tiene su código), sigue abierta y le queda alguna
 * línea por resolver. Lo que la jefatura ya resolvió no se corrige: se pide con una nota nueva.
 */
function canCorrect(note: MyNote): boolean {
  return note.code !== null && note.open && note.queueId === null && note.lines.some((line) => line.stage === "pedido")
}

/**
 * «Anular el pedido» (MEC-COR-4): sólo el que ya está en la plataforma (tiene su código) y sigue «Enviada». Pasada «Aceptada», o con alguna
 * línea resuelta, anular es de la jefatura; el mecánico pide la corrección.
 */
function canVoid(note: MyNote): boolean {
  return note.code !== null && note.queueId === null && note.state === "enviada"
}

function NoteCard({ note, now, onRead }: { note: MyNote; now: number; onRead: (key: string) => void }) {
  const heading = useId()
  const [voiding, setVoiding] = useState(false)
  const lines = note.lines
  // Como `string`: el tipo llega del modelo (`NoteStatusTone` en la base de P1d); la comparación vale igual con cualquiera de los dos.
  const tone: string = note.tone
  const arrivals = note.arrivedLines > 0 && note.state !== "por_enviar" && note.state !== "no_enviada"
  // «Llega el…» (o «Sin fecha de llegada todavía», M13) sólo mientras la nota sigue en curso: una cerrada ya no espera nada. «Desde hace N días» sólo con la nota en el servidor.
  const inProgress = note.state !== "por_enviar" && note.state !== "no_enviada" && note.state !== "cerrada" && note.state !== "rechazada" && note.state !== "anulada"
  const delivery = inProgress ? noteDeliveryText(note, now) : null
  const since = inProgress ? statusSinceText(note.statusSince, now) : null
  return (
    <section className="card" aria-labelledby={heading} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          <div id={heading} className="mono nw" style={{ fontWeight: 600, fontSize: 15 }}>{note.code ?? "Pedido de repuestos"}</div>
          <div className="hint" style={{ marginTop: 2, overflowWrap: "anywhere" }}>{whereOf(note)}</div>
          <div className="hint" style={{ marginTop: 0 }}>{shortWhen(note.createdAt, now)}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, flexShrink: 0 }}>
          {/* El estado nunca va sólo en color: es el texto de la etiqueta. Tono canónico (`NoteStatusTone`): signal, info, success, danger, neutral. */}
          <span className={`dtag t-${note.tone}`}>{note.label}</span>
          {note.urgent ? <span className="dtag t-danger">Urgente</span> : null}
        </div>
      </div>
      <div className="hint" style={{ margin: 0 }}>{note.detail}</div>
      {note.reason ? (
        <div className={tone === "danger" ? "pst danger" : "pst"}>{note.state === "en_espera" ? "Motivo de la espera" : "Motivo"}: {note.reason}</div>
      ) : null}
      {/* Con fecha, destacada; sin ella, en tono de ayuda: avisa que no se sabe, no que algo va bien. */}
      {delivery ? <div className={note.estimatedDelivery ? "pst info" : "hint"} style={note.estimatedDelivery ? undefined : { margin: 0 }}>{delivery}</div> : null}
      {since ? <div className="hint" style={{ margin: 0 }}>{since}</div> : null}
      {arrivals ? <div className="pst success">{arrivalsText(note)}</div> : null}
      {note.observation ? <div className="hint" style={{ margin: 0 }}>Tu observación: {note.observation}</div> : null}
      <ul className="prlist" aria-label={`Repuestos de ${note.code ?? "este pedido"}`}>
        {lines.map((line) => <LineRow key={line.key} line={line} />)}
      </ul>
      {note.state === "no_enviada" && note.queueId ? (
        <button type="button" className="lnk" onClick={() => { void discardRejectedNote(note.queueId!) }}>Entendido</button>
      ) : null}
      {note.needsReading && note.readKey ? (
        <button type="button" className="lnk" onClick={() => onRead(note.readKey!)}>Entendido</button>
      ) : null}
      {canCorrect(note) ? <CorrectionAction target={{ type: "note", id: note.key, label: note.code!, equipment: null }} /> : null}
      {canVoid(note) ? <button type="button" className="lnk" aria-haspopup="dialog" onClick={() => setVoiding(true)}>Anular el pedido</button> : null}
      {voiding ? <VoidNoteDialog noteId={note.key} code={note.code!} onClose={() => setVoiding(false)} /> : null}
    </section>
  )
}

function Fold({ label, count, children }: { label: string; count: number; children: React.ReactNode }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  if (count === 0) return null
  return (
    <div className="sect" style={{ gap: 8 }}>
      <button type="button" className="lnk" aria-expanded={open} aria-controls={id} onClick={() => setOpen((value) => !value)}>
        {label} ({count}){open ? <IconChevronUp /> : <IconChevronDown />}
      </button>
      {open ? <div id={id} className="sect" style={{ gap: 10 }}>{children}</div> : null}
    </div>
  )
}

/** `onRead`: el mecánico leyó una nota cerrada con una línea rechazada; deja de contar entre las abiertas. */
export function MyNotesSheet({ notes, onRead, onClose }: { notes: MyNote[]; onRead: (key: string) => void; onClose: () => void }) {
  const { now } = useAppData()
  const { open, closed } = splitMyNotes(notes)
  return (
    <Sheet title="Mis notas" onClose={onClose}>
      {/* De cuándo es lo que se ve: el estado de cada nota es el del último catálogo que bajó el teléfono (M14). */}
      <CatalogStamp />
      {notes.length === 0 ? <p className="empty">Todavía no pediste repuestos. Usa «Pedir repuestos» y tus pedidos aparecen aquí.</p> : null}
      {notes.length > 0 && open.length === 0 ? <p className="empty">No tienes pedidos en curso.</p> : null}
      {open.map((note) => <NoteCard key={note.key} note={note} now={now} onRead={onRead} />)}
      <Fold label="Cerradas, rechazadas y anuladas" count={closed.length}>
        {closed.map((note) => <NoteCard key={note.key} note={note} now={now} onRead={onRead} />)}
      </Fold>
    </Sheet>
  )
}
