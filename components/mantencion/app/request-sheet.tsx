"use client"

import { useId, useMemo, useState } from "react"
import { MECHANIC_REQUEST_TEXT_MAX } from "@/lib/mantencion/contracts"
import { StorageFullError } from "@/lib/mantencion/client/db"
import { equipmentLabel, type FleetRow } from "@/lib/mantencion/client/fleet-view"
import { enqueueSimple, newRequestItem } from "@/lib/mantencion/client/queue"
import { parseWorkOrderRequest, waitingOrderFor } from "@/lib/mantencion/client/requests-model"
import { useAppActions, useAppData } from "./app-context"
import { Sheet, useSheetDirty, useSheetGuard } from "./dialog"
import { EquipmentPicker, type PickerScope } from "./equipment-picker"
import { FieldError, Label } from "./ui"
import { SYNC_DETAIL } from "@/lib/mantencion/client/sync-labels"

/**
 * «Avisar a mi jefatura» (MEC-OT-REQ, M19): pedir una OT desde el teléfono cuando el equipo no tiene ninguna. El mecánico elige el
 * equipo, de su faena o de cualquier otra (2026-12-17: la OT nace en la faena del equipo y avisa a su jefatura), y escribe en una
 * línea qué necesita; el pedido se valida con el MISMO esquema del servidor antes de encolarse y se envía
 * solo, también sin señal. La plataforma crea la OT «por asignar» y avisa a la jefatura: no se registra ningún trabajo hasta que
 * la OT esté asignada, como siempre (Trinorma 2026-12).
 *
 * Si quien pide ya tiene una OT esperando para ese equipo (la que la plataforma tiene «por asignar» o la que sigue en la cola del
 * teléfono), la hoja se lo dice y no deja pedir otra hasta que elija «Pedir otra igual» (F95); sólo entonces el pedido viaja con
 * `allowDuplicate`. El servidor hace la misma comprobación, así que un pedido guardado sin señal tampoco duplica la OT.
 */

function RequestForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { account, deviceId, appVersion, stored, queue } = useAppData()
  const { syncNow } = useAppActions()
  const { confirmThen } = useSheetGuard()
  const [picked, setPicked] = useState<FleetRow | null>(null)
  const [scope, setScope] = useState<PickerScope>("mine")
  const [query, setQuery] = useState("")
  const [text, setText] = useState("")
  const [errors, setErrors] = useState<{ vehicle?: string; text?: string; general?: string }>({})
  const [saving, setSaving] = useState(false)
  /** «Pedir otra igual»: quien pide eligió, con el aviso a la vista, pedir otra OT para un equipo que ya tiene una esperando. */
  const [askAnother, setAskAnother] = useState(false)
  const waiting = useMemo(
    () => (picked ? waitingOrderFor(stored?.catalog, queue, account.userId, picked.eq.id) : null),
    [picked, stored, queue, account.userId],
  )
  const textId = useId()
  const waitingId = useId()
  const textErrorId = useId()
  // F112: sólo lo escrito se pierde al cerrar. Elegir el equipo son dos toques y se rehacen; «¿Descartar lo que escribiste?» sin haber escrito nada confunde.
  useSheetDirty(text.trim() !== "")

  const submit = async () => {
    if (!picked) { setErrors({ vehicle: "Elige el equipo." }); return }
    const parsed = parseWorkOrderRequest({
      id: crypto.randomUUID(), deviceId, appVersion, createdAt: new Date().toISOString(), vehicleId: picked.eq.id, text,
      allowDuplicate: waiting !== null && askAnother,
    })
    if (!parsed.ok) { setErrors({ [parsed.field === "vehicleId" ? "vehicle" : "text"]: parsed.message }); return }
    setErrors({})
    setSaving(true)
    try {
      await enqueueSimple(newRequestItem({
        authorUserId: account.userId,
        payload: parsed.payload,
        summary: { equipmentCode: picked.eq.code, equipmentPlate: picked.eq.plate, text: text.trim() },
      }))
      syncNow()
      onSaved()
    } catch (cause) {
      setErrors({ general: cause instanceof StorageFullError ? cause.message : "No pudimos guardar el aviso. Intenta de nuevo." })
      setSaving(false)
    }
  }

  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>
        Tu jefatura crea la orden de trabajo y te la asigna. Hasta entonces no se puede registrar el trabajo. El aviso se envía solo cuando haya señal.
      </p>
      {picked ? (
        <div>
          <div className="lbl">Equipo</div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <span className="mono" style={{ fontWeight: 600, fontSize: 17 }}>{equipmentLabel(picked.eq)}</span>
            <button type="button" className="lnk" onClick={() => { setPicked(null); setAskAnother(false) }} disabled={saving}>Cambiar equipo</button>
          </div>
        </div>
      ) : (
        <>
          <FieldError message={errors.vehicle} />
          <EquipmentPicker
            scope={scope}
            query={query}
            onScope={setScope}
            onQuery={setQuery}
            onPick={(row) => { setPicked(row); setAskAnother(false); setErrors({}) }}
            inputId="pedir-ot-equipo"
          />
        </>
      )}
      {picked && waiting ? (
        askAnother ? (
          <p className="hint" role="status" id={waitingId}>Vas a pedir otra OT para {picked.eq.code}, además de la que ya espera{waiting.folio ? ` (${waiting.folio})` : ""}.</p>
        ) : (
          <div className="ask" role="alert" id={waitingId}>
            <strong>Ya pediste una OT para {picked.eq.code} ({waiting.folio ? `${waiting.folio}, esperando` : "por enviar"}).</strong>
            <div>«{waiting.text}»</div>
            <div>
              {waiting.folio
                ? "Tu jefatura ya la tiene: no hace falta avisar de nuevo."
                : `${SYNC_DETAIL.pending} No hace falta avisar de nuevo.`}{" "}
              Si es otra falla, pide otra igual.
            </div>
            <div className="row">
              <button type="button" className="btns" onClick={() => setAskAnother(true)} disabled={saving}>Pedir otra igual</button>
              <button type="button" className="btns" onClick={() => (text.trim() === "" ? onClose() : confirmThen(onClose))} disabled={saving}>No pedir otra</button>
            </div>
          </div>
        )
      ) : null}
      <div>
        <Label htmlFor={textId}>¿Qué necesitas?</Label>
        <textarea
          id={textId}
          className={errors.text ? "inp bad" : "inp"}
          rows={3}
          maxLength={MECHANIC_REQUEST_TEXT_MAX}
          value={text}
          placeholder="Ej: se cortó una manguera del turbo y perdió aceite"
          aria-invalid={Boolean(errors.text)}
          aria-describedby={errors.text ? textErrorId : undefined}
          onChange={(event) => { setText(event.target.value); setErrors((current) => ({ ...current, text: undefined })) }}
        />
        <FieldError message={errors.text} id={textErrorId} />
      </div>
      <FieldError message={errors.general} />
      <button
        type="button" className="btnp" onClick={() => { void submit() }} disabled={saving || (waiting !== null && !askAnother)}
        aria-describedby={waiting && !askAnother ? waitingId : undefined}
      >Avisar a mi jefatura</button>
      <button type="button" className="btns wide" onClick={() => confirmThen(onClose)} disabled={saving}>Cancelar</button>
    </>
  )
}

/** La hoja de «Avisar a mi jefatura»: alto fijo, con guarda de cambios sin guardar. `onSaved` la llama al dejar el pedido en la cola. */
export function RequestSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  return (
    <Sheet title="Avisar a mi jefatura" onClose={onClose} stable>
      <RequestForm onClose={onClose} onSaved={onSaved} />
    </Sheet>
  )
}
