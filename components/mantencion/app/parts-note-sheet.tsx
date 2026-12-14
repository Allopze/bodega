"use client"

import { useId, useMemo, useRef, useState, type RefObject } from "react"
import { MANT_PARTS_NOTE_MAX_LINES, partsNoteSchema } from "@/lib/mantencion/contracts"
import { StorageFullError } from "@/lib/mantencion/client/db"
import { equipmentLabel } from "@/lib/mantencion/client/fleet-view"
import type { OtView } from "@/lib/mantencion/client/ot-model"
import { partsNoteInput, requestWorksites } from "@/lib/mantencion/client/parts-request-model"
import { formatReading } from "@/lib/mantencion/format"
import { formatDate } from "@/lib/utils"
import { enqueueSimple, newPartsNoteItem } from "@/lib/mantencion/client/queue"
import { buildSparePartIndex, catalogSpareParts, equipmentSpareParts } from "@/lib/mantencion/client/spare-part-search"
import { useAppActions, useAppData } from "./app-context"
import { Sheet, useSheetDirty, useSheetGuard } from "./dialog"
import { blankLine, errorsFrom, LineCard, linesDirty, quantityOf, type FormErrors, type LineState } from "./parts-note-form"
import { FieldError, Label } from "./ui"

/**
 * El pedido de repuestos del teléfono: con `view`, el de UNA OT (destino «faena», ADR 0001 D35: la faena y el equipo salen de
 * la OT, y se muestra la última lectura del equipo); sin `view`, insumos para el taller (destino «taller», 2026-12-11: sin OT,
 * a una faena de su alcance, sin odómetro). Se valida con el MISMO
 * esquema del servidor antes de encolar: lo que no pasa aquí no se guarda como «pendiente» para que el servidor lo rechace
 * horas después. Se encola igual que siempre (sin señal también), con su id: el mismo en cada reintento.
 */

type Worksite = { id: string; name: string }

function PartsNoteForm({ view, firstRef, onClose, onSaved }: { view: OtView | null; firstRef: RefObject<HTMLInputElement | null>; onClose: () => void; onSaved: () => void }) {
  const { account, deviceId, appVersion, stored, rows } = useAppData()
  const { syncNow } = useAppActions()
  const { confirmThen } = useSheetGuard()
  const catalog = stored?.catalog
  const ot = view?.ot ?? null
  const sites = useMemo(() => requestWorksites(catalog), [catalog])
  const [worksiteId, setWorksiteId] = useState(() => (!ot && sites.length === 1 ? sites[0]!.id : ""))
  const [urgent, setUrgent] = useState(false)
  const siteId = useId()
  const site = sites.find((entry) => entry.id === worksiteId) ?? null
  // La última lectura del equipo de la OT (la misma que muestra el ingreso a taller). Taller: no hay equipo ni odómetro.
  const row = ot ? rows.find((entry) => entry.eq.id === ot.vehicleId) ?? null : null
  const last = row?.status.currentReading ?? null
  // La del ingreso a taller de esta OT es la más fresca (la vigente sale de los registros firmados y puede ir atrás).
  const entryReading = ot?.entry?.odometer != null ? formatReading(ot.entry.odometer, "km") : ot?.entry?.hourmeter != null ? formatReading(ot.entry.hourmeter, "h") : null
  // El catálogo de repuestos se normaliza una vez; sin él (catálogo antiguo o sin permiso) la línea es sólo texto libre.
  const parts = useMemo(() => { const list = catalogSpareParts(catalog); return list.length > 0 ? buildSparePartIndex(list) : null }, [catalog])
  // Lo ya comprado para el equipo de la OT va primero en la búsqueda (M9); sin OT («Insumos para el taller») no hay equipo.
  const forEquipment = useMemo(() => equipmentSpareParts(catalog, ot?.vehicleId, parts), [catalog, ot?.vehicleId, parts])
  const nextKey = useRef(2)
  const [lines, setLines] = useState<LineState[]>(() => [blankLine(1)])
  const [focusKey, setFocusKey] = useState<number | null>(null)
  const [stopped, setStopped] = useState(false)
  const flagged = ot ? stopped : urgent
  const [notes, setNotes] = useState("")
  const [errors, setErrors] = useState<FormErrors>({ lines: {} })
  const [saving, setSaving] = useState(false)
  const flagId = useId()
  const notesId = useId()
  const full = lines.length >= MANT_PARTS_NOTE_MAX_LINES

  useSheetDirty(linesDirty(lines) || stopped || urgent || notes.trim() !== "")

  const change = (key: number, patch: Partial<LineState>) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))
    setErrors((current) => (Object.keys(current.lines).length === 0 && !current.general ? current : { ...current, lines: { ...current.lines, [key]: {} } }))
  }

  const submit = async () => {
    const parsed = partsNoteSchema.safeParse(partsNoteInput({
      id: crypto.randomUUID(), deviceId, appVersion, createdAt: new Date().toISOString(),
      ...(ot ? { workOrderId: ot.id, destination: "faena" as const } : { worksiteId, destination: "taller" as const, urgent }),
      equipmentStopped: ot ? stopped : false, notes,
      lines: lines.map((line) => ({ description: line.description, quantity: quantityOf(line), partNumber: line.partNumber, productId: line.productId, unit: line.unit })),
    }))
    const found: FormErrors = parsed.success ? { lines: {} } : errorsFrom(parsed.error.issues, lines)
    if (!ot && !site) found.worksite = "Elige la faena del taller."
    if (!parsed.success || found.worksite) { setErrors(found); return }
    setErrors({ lines: {} })
    setSaving(true)
    try {
      await enqueueSimple(newPartsNoteItem({
        authorUserId: account.userId,
        payload: parsed.data,
        summary: ot
          ? { workOrderId: ot.id, folio: ot.folio, equipmentCode: ot.equipmentCode, equipmentPlate: ot.equipmentPlate }
          : { workOrderId: null, folio: null, equipmentCode: null, equipmentPlate: null, worksiteName: site?.name ?? null },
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
      {ot ? (
        <div>
          <p className="hint" style={{ margin: 0 }}>Para <strong>{equipmentLabel({ code: ot.equipmentCode, plate: ot.equipmentPlate })}</strong> · <span className="mono nw">{ot.folio}</span></p>
          {entryReading ? <p className="hint" style={{ margin: 0 }}>Lectura al ingresar a taller: <span className="mono nw">{entryReading}</span></p> : null}
          {last && row ? <p className="hint" style={{ margin: 0 }}>Última lectura registrada: <span className="mono nw">{formatReading(last.value, row.eq.unit)}</span> · {formatDate(last.date)}</p> : null}
          {!entryReading && !last ? <p className="hint" style={{ margin: 0 }}>El equipo todavía no tiene lecturas registradas.</p> : null}
        </div>
      ) : sites.length === 1 ? (
        <p className="hint" style={{ margin: 0 }}>Insumos para el taller de <strong>{sites[0]!.name}</strong> · sin orden de trabajo</p>
      ) : (
        <WorksiteSelect id={siteId} sites={sites} value={worksiteId} error={errors.worksite} onChange={(id) => { setWorksiteId(id); setErrors((current) => ({ ...current, worksite: undefined })) }} />
      )}
      {lines.map((line, index) => (
        <LineCard key={line.key} line={line} number={index + 1} errors={errors.lines[line.key]} removable={lines.length > 1} firstRef={index === 0 ? firstRef : null} focusNow={line.key === focusKey} parts={parts} forEquipment={forEquipment}
          onChange={(patch) => change(line.key, patch)} onRemove={() => setLines((current) => current.filter((entry) => entry.key !== line.key))} />
      ))}
      <button type="button" className="btns wide" style={{ borderStyle: "dashed" }} disabled={full}
        onClick={() => { const key = nextKey.current++; setLines((current) => [...current, blankLine(key)]); setFocusKey(key) }}>+ Otro repuesto</button>
      {full ? <p className="hint" style={{ margin: 0 }}>Máximo {MANT_PARTS_NOTE_MAX_LINES} repuestos por pedido.</p> : null}

      <div>
        <label className="check" htmlFor={flagId}>
          <input id={flagId} type="checkbox" role="switch" checked={flagged} onChange={(event) => (ot ? setStopped(event.target.checked) : setUrgent(event.target.checked))} />
          <span>{ot ? "El equipo está detenido esperando esto" : "Es urgente"}</span>
        </label>
        {flagged ? <p className="hint">Se avisará como urgente.</p> : null}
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

/** «Faena»: con varias faenas se elige una a propósito (no hay una por omisión que se pueda pedir por error). */
function WorksiteSelect({ id, sites, value, error, onChange }: { id: string; sites: Worksite[]; value: string; error: string | undefined; onChange: (id: string) => void }) {
  const errId = useId()
  return (
    <div>
      <Label htmlFor={id} size="sm">Faena del taller</Label>
      <select id={id} className={error ? "inp bad" : "inp"} value={value} aria-invalid={Boolean(error)} aria-describedby={error ? errId : undefined} onChange={(event) => onChange(event.target.value)}>
        <option value="">Elige la faena</option>
        {sites.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
      </select>
      <FieldError message={error} id={errId} />
    </div>
  )
}

/**
 * «Pedir repuestos» (con `view`, de esa OT) o «Insumos para el taller» (sin `view`): una hoja de alto fijo, con guarda de
 * cambios sin guardar. `onSaved` lo llama al dejar el pedido en la cola (se envía cuando haya señal).
 */
export function PartsNoteSheet({ view = null, onClose, onSaved }: { view?: OtView | null; onClose: () => void; onSaved: () => void }) {
  const first = useRef<HTMLInputElement>(null)
  return (
    <Sheet title={view ? "Pedir repuestos" : "Insumos para el taller"} onClose={onClose} initialFocus={first} stable>
      <PartsNoteForm view={view} firstRef={first} onClose={onClose} onSaved={onSaved} />
    </Sheet>
  )
}
