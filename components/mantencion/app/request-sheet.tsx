"use client"

import { useId, useState } from "react"
import { MECHANIC_REQUEST_TEXT_MAX } from "@/lib/mantencion/contracts"
import { StorageFullError } from "@/lib/mantencion/client/db"
import { equipmentLabel, type FleetRow } from "@/lib/mantencion/client/fleet-view"
import { enqueueSimple, newRequestItem } from "@/lib/mantencion/client/queue"
import { parseWorkOrderRequest } from "@/lib/mantencion/client/requests-model"
import { useAppActions, useAppData } from "./app-context"
import { Sheet, useSheetDirty, useSheetGuard } from "./dialog"
import { EquipmentPicker, type PickerScope } from "./equipment-picker"
import { FieldError, Label } from "./ui"

/**
 * «Avisar a mi jefatura» (MEC-OT-REQ, M19): pedir una OT desde el teléfono cuando el equipo no tiene ninguna. El mecánico elige el
 * equipo y escribe en una línea qué necesita; el pedido se valida con el MISMO esquema del servidor antes de encolarse y se envía
 * solo, también sin señal. La plataforma crea la OT «por asignar» y avisa a la jefatura: no se registra ningún trabajo hasta que
 * la OT esté asignada, como siempre (Trinorma 2026-12).
 */

function RequestForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { account, deviceId, appVersion } = useAppData()
  const { syncNow } = useAppActions()
  const { confirmThen } = useSheetGuard()
  const [picked, setPicked] = useState<FleetRow | null>(null)
  const [scope, setScope] = useState<PickerScope>("mine")
  const [query, setQuery] = useState("")
  const [text, setText] = useState("")
  const [errors, setErrors] = useState<{ vehicle?: string; text?: string; general?: string }>({})
  const [saving, setSaving] = useState(false)
  const textId = useId()
  const textErrorId = useId()
  useSheetDirty(picked !== null || text.trim() !== "")

  const submit = async () => {
    if (!picked) { setErrors({ vehicle: "Elige el equipo." }); return }
    const parsed = parseWorkOrderRequest({
      id: crypto.randomUUID(), deviceId, appVersion, createdAt: new Date().toISOString(), vehicleId: picked.eq.id, text,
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
            <button type="button" className="lnk" onClick={() => setPicked(null)} disabled={saving}>Cambiar equipo</button>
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
            onPick={(row) => { setPicked(row); setErrors({}) }}
            inputId="pedir-ot-equipo"
          />
        </>
      )}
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
      <button type="button" className="btnp" onClick={() => { void submit() }} disabled={saving}>Avisar a mi jefatura</button>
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
