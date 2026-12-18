"use client"

import { useId, useState } from "react"
import { MECHANIC_REQUEST_TEXT_MAX, type CorrectionTarget } from "@/lib/mantencion/contracts"
import { StorageFullError } from "@/lib/mantencion/client/db"
import { shortWhen } from "@/lib/mantencion/client/home-model"
import { enqueueSimple, newRequestItem } from "@/lib/mantencion/client/queue"
import { correctionStateFor, parseCorrectionRequest, type CorrectionState } from "@/lib/mantencion/client/requests-model"
import { useAppActions, useAppData } from "./app-context"
import { Sheet, useSheetDirty, useSheetGuard } from "./dialog"
import { FieldError, Label } from "./ui"
import { SYNC_DETAIL } from "@/lib/mantencion/client/sync-labels"

/**
 * «Pedir corrección» (MEC-COR-1, A5, decisión D27): lo que el mecánico ya envió y no puede editar —un registro firmado, el ingreso a
 * taller de su OT o una nota de pedido— se corrige pidiéndolo a su jefatura, con el motivo, hasta que el registro esté «revisado».
 * Es un pedido, no una edición: no cambia nada hasta que la jefatura lo corrige. Se guarda en el teléfono y se envía solo, también
 * sin señal (cola `request`, la misma de «Avisar a mi jefatura»); se valida con el MISMO esquema del servidor antes de encolarse.
 */

/** Lo que se corrige: el destino, cómo se nombra («MC-BIO-0101», «NP-2026-0003», «OT-BIO-0007») y su equipo, si lo tiene. */
export interface CorrectionTargetInfo {
  type: CorrectionTarget
  id: string
  label: string
  equipment: { code: string; plate: string } | null
}

const COPY: Record<CorrectionTarget, { title: string; hint: string; placeholder: string }> = {
  record: {
    title: "Pedir corrección del registro",
    hint: "Un registro firmado no se edita. Tu jefatura recibe tu motivo y decide: lo anula para que lo vuelvas a hacer, o te responde.",
    placeholder: "Ej: puse el odómetro mal: era 40.350 y escribí 4.035",
  },
  entry: {
    title: "Pedir corrección del ingreso",
    hint: "Tu jefatura corrige el ingreso a taller de la orden. Cuéntale qué quedó mal y cómo debe quedar.",
    placeholder: "Ej: el horómetro de ingreso era 8.120 y puse 8.210",
  },
  note: {
    title: "Pedir corrección del pedido",
    hint: "Tu jefatura revisa el pedido con tu motivo. Si hay que rehacerlo, lo rechaza y pides de nuevo.",
    placeholder: "Ej: pedí 20 rodamientos y eran 2",
  },
}

/** El título de la hoja de cada destino. */
export const correctionTitle = (type: CorrectionTarget): string => COPY[type].title

/** El formulario del pedido: el motivo y el envío. Va dentro de una hoja propia o dentro de otra (la OT). */
export function CorrectionRequestForm({ target, onClose, onSaved }: { target: CorrectionTargetInfo; onClose: () => void; onSaved: () => void }) {
  const { account, deviceId, appVersion } = useAppData()
  const { syncNow } = useAppActions()
  const { confirmThen } = useSheetGuard()
  const [text, setText] = useState("")
  const [error, setError] = useState<string | undefined>()
  const [saving, setSaving] = useState(false)
  const textId = useId()
  const errorId = useId()
  useSheetDirty(text.trim() !== "")
  const copy = COPY[target.type]

  const submit = async () => {
    const parsed = parseCorrectionRequest({
      id: crypto.randomUUID(), deviceId, appVersion, createdAt: new Date().toISOString(), target: { type: target.type, id: target.id }, text,
    })
    if (!parsed.ok) { setError(parsed.message); return }
    setError(undefined)
    setSaving(true)
    try {
      await enqueueSimple(newRequestItem({
        authorUserId: account.userId,
        payload: parsed.payload,
        summary: { equipmentCode: target.equipment?.code ?? null, equipmentPlate: target.equipment?.plate ?? null, text: text.trim(), label: target.label },
      }))
      syncNow()
      onSaved()
    } catch (cause) {
      setError(cause instanceof StorageFullError ? cause.message : "No pudimos guardar el pedido. Intenta de nuevo.")
      setSaving(false)
    }
  }

  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>{copy.hint}</p>
      <div>
        <div className="cap">{target.type === "record" ? "Registro" : target.type === "entry" ? "Orden de trabajo" : "Pedido"}</div>
        <div className="mono nw" style={{ fontWeight: 600, fontSize: 17 }}>{target.label}{target.equipment ? ` · ${target.equipment.code}` : ""}</div>
      </div>
      <div>
        <Label htmlFor={textId}>¿Qué hay que corregir?</Label>
        <textarea
          id={textId}
          className={error ? "inp bad" : "inp"}
          rows={3}
          maxLength={MECHANIC_REQUEST_TEXT_MAX}
          value={text}
          placeholder={copy.placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => { setText(event.target.value); setError(undefined) }}
        />
        <FieldError message={error} id={errorId} />
      </div>
      <button type="button" className="btnp" onClick={() => { void submit() }} disabled={saving}>Pedir corrección</button>
      <button type="button" className="btns wide" onClick={() => confirmThen(onClose)} disabled={saving}>Cancelar</button>
    </>
  )
}

/** La hoja de «Pedir corrección», sola (desde el detalle de un registro o de una nota). */
export function CorrectionRequestSheet({ target, onClose, onSaved }: { target: CorrectionTargetInfo; onClose: () => void; onSaved: () => void }) {
  return (
    <Sheet title={COPY[target.type].title} onClose={onClose} stable>
      <CorrectionRequestForm target={target} onClose={onClose} onSaved={onSaved} />
    </Sheet>
  )
}

/** Lo que se dice cuando ya se pidió: en palabras, con la hora y qué se espera; nunca sólo en color. */
export function CorrectionStatusLine({ state }: { state: Exclude<CorrectionState, { kind: "available" }> }) {
  const { now } = useAppData()
  if (state.kind === "pending") {
    return (
      <div role="status">
        <div className="pst signal">Corrección pedida · {state.label}</div>
        <div className="hint" style={{ marginTop: 0 }}>{state.detail}</div>
      </div>
    )
  }
  return (
    <div role="status">
      <div className="pst success">Corrección pedida · {shortWhen(state.createdAt, now)}</div>
      <div className="hint" style={{ marginTop: 0 }}>Tu jefatura ya lo sabe y lo revisa. Si lo corrige o lo anula, te avisamos.</div>
    </div>
  )
}

/** El estado de «Pedir corrección» de un destino, para quien usa este teléfono. */
export function useCorrectionState(target: Pick<CorrectionTargetInfo, "type" | "id">): CorrectionState {
  const { stored, queue, account } = useAppData()
  return correctionStateFor(stored?.catalog, queue, account.userId, target)
}

/**
 * La acción completa de un destino: el botón «Pedir corrección», o —si ya se pidió— lo que va del pedido. Abre su propia hoja y avisa
 * con un toque breve al guardar.
 */
export function CorrectionAction({ target, label = "Pedir corrección" }: { target: CorrectionTargetInfo; label?: string }) {
  const { online } = useAppData()
  const { toast } = useAppActions()
  const state = useCorrectionState(target)
  const [open, setOpen] = useState(false)
  if (state.kind !== "available") return <CorrectionStatusLine state={state} />
  return (
    <>
      <button type="button" className="btns wide" aria-haspopup="dialog" onClick={() => setOpen(true)}>{label}</button>
      {open ? (
        <CorrectionRequestSheet
          target={target}
          onClose={() => setOpen(false)}
          onSaved={() => { setOpen(false); toast(online ? "Pedido guardado. Enviando a tu jefatura…" : SYNC_DETAIL.pending) }}
        />
      ) : null}
    </>
  )
}
