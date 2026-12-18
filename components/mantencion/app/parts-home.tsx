"use client"

import { useEffect, useMemo, useState } from "react"
import { loadReadNotes, saveReadNotes } from "@/lib/mantencion/client/note-reads"
import { buildMyNotes, splitMyNotes } from "@/lib/mantencion/client/parts-notes-model"
import { canRequestWorkshopSupplies } from "@/lib/mantencion/client/parts-request-model"
import { useAppActions, useAppData } from "./app-context"
import { MyNotesSheet } from "./my-notes-sheet"
import { PartsNoteSheet } from "./parts-note-sheet"
import { useNotesLink } from "./use-notes-link"
import { SYNC_DETAIL } from "@/lib/mantencion/client/sync-labels"

/**
 * «Repuestos» del inicio: «Insumos para el taller» (destino taller, sin OT: soldadura, discos, herramientas; 2026-12-11) y
 * «Mis notas», con las notas de pedido que pidió esta persona, también las que aún están en el teléfono. Los repuestos de un
 * equipo se piden desde su OT (destino faena, ADR 0001 D35). Sin permiso ni notas no ocupa lugar.
 */
export function PartsHomeSection() {
  const { account, stored, queue } = useAppData()
  const { toast } = useAppActions()
  const [asking, setAsking] = useState(false)
  const [listing, setListing] = useState(false)
  const catalog = stored?.catalog
  // Lo que el mecánico ya leyó de las notas cerradas con una línea rechazada: vive en el teléfono y se lee al abrir el inicio.
  const [read, setRead] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let alive = true
    void loadReadNotes().then((saved) => { if (alive) setRead((current) => new Set([...saved, ...current])) })
    return () => { alive = false }
  }, [])
  const notes = useMemo(() => buildMyNotes(catalog, queue, account.userId, read), [catalog, queue, account.userId, read])
  const markRead = (key: string) => {
    const next = new Set(read).add(key)
    setRead(next)
    void saveReadNotes(next, notes.flatMap((note) => (note.readKey ? [note.readKey] : [])))
  }
  // `?notas=1` (el aviso de estado de una nota): abre «Mis notas» en cuanto el teléfono tiene su catálogo. Sin notas que mostrar sólo
  // se limpia el enlace: la sección no ocupa lugar y la hoja diría «todavía no pediste repuestos» sobre un catálogo que no bajó.
  const { linked: notesLinked, clear: clearNotesLink } = useNotesLink()
  useEffect(() => {
    if (!notesLinked || !stored) return
    if (notes.length > 0) setListing(true)
    clearNotesLink()
    // `clearNotesLink` cambia en cada render; la apertura depende sólo del enlace y del catálogo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notesLinked, stored, notes.length])
  const canAsk = canRequestWorkshopSupplies(catalog)
  const inProgress = splitMyNotes(notes).open.length
  if (!canAsk && notes.length === 0) return null
  return (
    <section className="sect" aria-labelledby="h-repuestos">
      <div className="cap" id="h-repuestos">Repuestos</div>
      <div style={{ display: "grid", gridTemplateColumns: canAsk && notes.length > 0 ? "1fr 1fr" : "1fr", gap: 10 }}>
        {canAsk ? <button type="button" className="btns wide" aria-haspopup="dialog" onClick={() => setAsking(true)}>Insumos para el taller</button> : null}
        {notes.length > 0 ? (
          <button type="button" className="btns wide" aria-haspopup="dialog" onClick={() => setListing(true)}>
            Mis notas{inProgress > 0 ? ` (${inProgress})` : ""}
          </button>
        ) : null}
      </div>
      {asking ? <PartsNoteSheet onClose={() => setAsking(false)} onSaved={() => { setAsking(false); toast(SYNC_DETAIL.pending) }} /> : null}
      {listing ? <MyNotesSheet notes={notes} onRead={markRead} onClose={() => setListing(false)} /> : null}
    </section>
  )
}
