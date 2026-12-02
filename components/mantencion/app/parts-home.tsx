"use client"

import { useMemo, useState } from "react"
import { buildMyNotes, splitMyNotes } from "@/lib/mantencion/client/parts-notes-model"
import { useAppData } from "./app-context"
import { MyNotesSheet } from "./my-notes-sheet"

/**
 * «Repuestos» del inicio: sólo «Mis notas», con las notas de pedido que pidió esta persona, también las que aún están en el
 * teléfono. Desde 2026-12-02 una nota de pedido nace de una OT (ADR 0001, D35): se pide desde la orden, no desde el inicio.
 * Las notas sin OT que ya existían se siguen viendo aquí. Sin notas no ocupa lugar.
 */
export function PartsHomeSection() {
  const { account, stored, queue } = useAppData()
  const [listing, setListing] = useState(false)
  const catalog = stored?.catalog
  const notes = useMemo(() => buildMyNotes(catalog, queue, account.userId), [catalog, queue, account.userId])
  const inProgress = splitMyNotes(notes).open.length
  if (notes.length === 0) return null
  return (
    <section className="sect" aria-labelledby="h-repuestos">
      <div className="cap" id="h-repuestos">Repuestos</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 10 }}>
        <button type="button" className="btns wide" aria-haspopup="dialog" onClick={() => setListing(true)}>
          Mis notas{inProgress > 0 ? ` (${inProgress})` : ""}
        </button>
      </div>
      {listing ? <MyNotesSheet notes={notes} onClose={() => setListing(false)} /> : null}
    </section>
  )
}
