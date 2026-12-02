"use client"

import { useId, useMemo, useRef, useState, type RefObject } from "react"
import { MANT_PARTS_NOTE_MAX_LINES, partsNoteSchema } from "@/lib/mantencion/contracts"
import { StorageFullError } from "@/lib/mantencion/client/db"
import { equipmentLabel } from "@/lib/mantencion/client/fleet-view"
import type { OtView } from "@/lib/mantencion/client/ot-model"
import { partsNoteInput } from "@/lib/mantencion/client/parts-request-model"
import { enqueueSimple, newPartsNoteItem } from "@/lib/mantencion/client/queue"
import { buildSparePartIndex, catalogSpareParts } from "@/lib/mantencion/client/spare-part-search"
import { useAppActions, useAppData } from "./app-context"
import { Sheet, useSheetDirty, useSheetGuard } from "./dialog"
import { blankLine, errorsFrom, LineCard, linesDirty, quantityOf, type FormErrors, type LineState } from "./parts-note-form"
import { FieldError, Label } from "./ui"

/**
 * El pedido de repuestos de UNA OT (ADR 0001, D35, 2026-12-02): la faena y el equipo salen de la OT. Se valida con el MISMO
 * esquema del servidor antes de encolar: lo que no pasa aquí no se guarda como «pendiente» para que el servidor lo rechace
 * horas después. Se encola igual que siempre (sin señal también), con su id: el mismo en cada reintento.
 */

function PartsNoteForm({ view, firstRef, onClose, onSaved }: { view: OtView; firstRef: RefObject<HTMLInputElement | null>; onClose: () => void; onSaved: () => void }) {
  const { account, deviceId, appVersion, stored } = useAppData()
  const { syncNow } = useAppActions()
  const { confirmThen } = useSheetGuard()
  const catalog = stored?.catalog
  const ot = view.ot
  // El catálogo de repuestos se normaliza una vez; sin él (catálogo antiguo o sin permiso) la línea es sólo texto libre.
  const parts = useMemo(() => { const list = catalogSpareParts(catalog); return list.length > 0 ? buildSparePartIndex(list) : null }, [catalog])
  const nextKey = useRef(2)
  const [lines, setLines] = useState<LineState[]>(() => [blankLine(1)])
  const [focusKey, setFocusKey] = useState<number | null>(null)
  const [stopped, setStopped] = useState(false)
  const [notes, setNotes] = useState("")
  const [errors, setErrors] = useState<FormErrors>({ lines: {} })
  const [saving, setSaving] = useState(false)
  const flagId = useId()
  const notesId = useId()
  const full = lines.length >= MANT_PARTS_NOTE_MAX_LINES

  useSheetDirty(linesDirty(lines) || stopped || notes.trim() !== "")

  const change = (key: number, patch: Partial<LineState>) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))
    setErrors((current) => (Object.keys(current.lines).length === 0 && !current.general ? current : { ...current, lines: { ...current.lines, [key]: {} } }))
  }

  const submit = async () => {
    const parsed = partsNoteSchema.safeParse(partsNoteInput({
      id: crypto.randomUUID(), deviceId, appVersion, createdAt: new Date().toISOString(),
      workOrderId: ot.id, equipmentStopped: stopped, notes,
      lines: lines.map((line) => ({ description: line.description, quantity: quantityOf(line), partNumber: line.partNumber, productId: line.productId, unit: line.unit })),
    }))
    const found: FormErrors = parsed.success ? { lines: {} } : errorsFrom(parsed.error.issues, lines)
    if (!parsed.success) { setErrors(found); return }
    setErrors({ lines: {} })
    setSaving(true)
    try {
      await enqueueSimple(newPartsNoteItem({
        authorUserId: account.userId,
        payload: parsed.data,
        summary: { workOrderId: ot.id, folio: ot.folio, equipmentCode: ot.equipmentCode, equipmentPlate: ot.equipmentPlate },
      }, parsed.data.id))
      syncNow()
      onSaved()
    } catch (cause) {
      setErrors({ lines: {}, general: cause instanceof StorageFullError ? cause.message : "No pudimos guardar el pedido. Intenta de nuevo." })
      setSaving(false)
    }
  }

  return (
    <>
      <p className="hint" style={{ margin: 0 }}>Para <strong>{equipmentLabel({ code: ot.equipmentCode, plate: ot.equipmentPlate })}</strong> · <span className="mono nw">{ot.folio}</span></p>
      {lines.map((line, index) => (
        <LineCard key={line.key} line={line} number={index + 1} errors={errors.lines[line.key]} removable={lines.length > 1} firstRef={index === 0 ? firstRef : null} focusNow={line.key === focusKey} parts={parts}
          onChange={(patch) => change(line.key, patch)} onRemove={() => setLines((current) => current.filter((entry) => entry.key !== line.key))} />
      ))}
      <button type="button" className="btns wide" style={{ borderStyle: "dashed" }} disabled={full}
        onClick={() => { const key = nextKey.current++; setLines((current) => [...current, blankLine(key)]); setFocusKey(key) }}>+ Otro repuesto</button>
      {full ? <p className="hint" style={{ margin: 0 }}>Máximo {MANT_PARTS_NOTE_MAX_LINES} repuestos por pedido.</p> : null}

      <div>
        <label className="check" htmlFor={flagId}>
          <input id={flagId} type="checkbox" role="switch" checked={stopped} onChange={(event) => setStopped(event.target.checked)} />
          <span>El equipo está detenido esperando esto</span>
        </label>
        {stopped ? <p className="hint">Se avisará como urgente.</p> : null}
      </div>
      <div>
        <Label htmlFor={notesId} size="sm" hint="opcional">Comentario</Label>
        <textarea id={notesId} className="inp" rows={2} maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} />
      </div>

      <FieldError message={errors.general} />
      <button type="button" className="btnp" onClick={() => { void submit() }} disabled={saving}>Enviar pedido</button>
      <button type="button" className="btns wide" onClick={() => confirmThen(onClose)} disabled={saving}>Cancelar</button>
    </>
  )
}

/**
 * «Pedir repuestos»: una hoja de alto fijo, con guarda de cambios sin guardar. `onSaved` lo llama al dejar el pedido en la
 * cola. Es el pedido de UNA OT (ADR 0001, D35, 2026-12-02): no hay pedido sin OT desde el teléfono.
 */
export function PartsNoteSheet({ view, onClose, onSaved }: { view: OtView; onClose: () => void; onSaved: () => void }) {
  const first = useRef<HTMLInputElement>(null)
  return (
    <Sheet title="Pedir repuestos" onClose={onClose} initialFocus={first} stable>
      <PartsNoteForm view={view} firstRef={first} onClose={onClose} onSaved={onSaved} />
    </Sheet>
  )
}
