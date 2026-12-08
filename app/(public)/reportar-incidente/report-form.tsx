"use client"

/**
 * INC-001: el formulario del trabajador. La casilla de anonimato es el punto
 * del hallazgo, no un extra: sin ella el canal existe sólo para quien no teme
 * dar su nombre.
 */

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { Copy } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { INCIDENT_REPORT_CATEGORY_LABELS } from "@/lib/prevention/incident-report-categories"
import { cn, todayInChile } from "@/lib/utils"
import { submitPublicIncidentReportAction } from "./actions"
import { cardSurface } from "@/components/ui/card"

const CATEGORIES = Object.entries(INCIDENT_REPORT_CATEGORY_LABELS)

/** El borrador sobrevive a una recarga, que es la salida que elige quien ve el
 *  botón sin respuesta. Vive en el teléfono y no sale de él: el canal es anónimo.
 *
 *  M19 (revisión 2026-12-08): el nombre y el contacto NO entran al borrador. La
 *  casilla promete «No se guarda tu nombre», el teléfono suele ser compartido en
 *  faena y el borrador quedaba en `localStorage` sin vencer; además nunca se
 *  restauraban, porque esos campos no existen hasta que se desmarca la casilla.
 *  Lo que sí se guarda (faena, tipo, fecha, lugar y relato) se restaura y vence
 *  a los `DRAFT_TTL_MS`. */
export const DRAFT_KEY = "chome:reportar-incidente:borrador"
const DRAFT_FIELDS = ["occurredAt", "location", "narrative"] as const
/** Una semana: alcanza para volver por señal o al día siguiente, no para quedar en un teléfono ajeno. */
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000

type Draft = {
  worksiteId: string
  category: string
  isAnonymous: boolean
  fields: Record<(typeof DRAFT_FIELDS)[number], string>
  /** Epoch en ms de la última escritura; sin él (borradores anteriores a M19) el borrador se descarta. */
  savedAt: number
}

const OFFLINE_MESSAGE = "Sin conexión: tu reporte no se envió. Revisa la señal y vuelve a intentarlo."
const GENERIC_MESSAGE = "No se pudo enviar el reporte. Vuelve a intentarlo."

function readDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Draft>
    const savedAt = typeof parsed.savedAt === "number" ? parsed.savedAt : NaN
    const age = Date.now() - savedAt
    // Vencido, sin fecha (formato viejo, que además guardaba el nombre) o con un
    // reloj imposible: se borra en vez de restaurarlo.
    if (!Number.isFinite(age) || age < 0 || age > DRAFT_TTL_MS) {
      clearDraft()
      return null
    }
    const fields = {} as Draft["fields"]
    for (const name of DRAFT_FIELDS) fields[name] = String(parsed.fields?.[name] ?? "")
    return {
      worksiteId: String(parsed.worksiteId ?? ""),
      category: String(parsed.category ?? ""),
      isAnonymous: parsed.isAnonymous !== false,
      fields,
      savedAt,
    }
  } catch {
    return null
  }
}

function clearDraft() {
  try { localStorage.removeItem(DRAFT_KEY) } catch { /* sin almacenamiento no hay borrador que borrar */ }
}

function isOffline(error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true
  return error instanceof TypeError && /failed to fetch|fetch failed|network|load failed/i.test(error.message)
}

export function IncidentReportForm({ worksites, initialWorksiteId }: {
  worksites: { id: string; name: string }[]
  initialWorksiteId: string
}) {
  const [worksiteId, setWorksiteId] = useState(initialWorksiteId)
  const [category, setCategory] = useState("cuasi_accidente")
  const [isAnonymous, setIsAnonymous] = useState(true)
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; message: string; code?: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  // Sólo se escribe después de que la persona tocó algo: abrir la página no
  // puede renovar el plazo de un borrador viejo ni crear uno vacío.
  const touchedRef = useRef(false)
  useEffect(() => {
    const draft = readDraft()
    if (!draft) return
    const known = worksites.some((w) => w.id === draft.worksiteId)
    if (known) setWorksiteId(draft.worksiteId)
    if (CATEGORIES.some(([value]) => value === draft.category)) setCategory(draft.category)
    setIsAnonymous(draft.isAnonymous)
    const elements = formRef.current?.elements
    if (!elements) return
    for (const name of DRAFT_FIELDS) {
      const control = elements.namedItem(name)
      if (control && "value" in control && draft.fields[name]) {
        ;(control as unknown as { value: string }).value = draft.fields[name]
      }
    }
  }, [worksites])
  const saveDraft = useCallback(() => {
    const form = formRef.current
    if (!form || !touchedRef.current) return
    const data = new FormData(form)
    const fields = {} as Draft["fields"]
    for (const name of DRAFT_FIELDS) fields[name] = String(data.get(name) ?? "")
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ worksiteId, category, isAnonymous, fields, savedAt: Date.now() } satisfies Draft))
    } catch { /* sin almacenamiento: el formulario sigue funcionando sin borrador */ }
  }, [worksiteId, category, isAnonymous])
  // Faena, tipo y casilla son estado de React: el `onChange` del formulario no
  // ve los `Select` y, en la casilla, corre con el valor anterior. Se guardan
  // cuando el estado ya cambió.
  useEffect(() => { saveDraft() }, [saveDraft])
  const onFormChange = useCallback(() => {
    touchedRef.current = true
    saveDraft()
  }, [saveDraft])
  const touch = useCallback(<T,>(set: (value: T) => void) => (value: T) => {
    touchedRef.current = true
    set(value)
  }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    setResult(null)
    try {
      const response = await submitPublicIncidentReportAction({
        worksiteId,
        category,
        occurredAt: form.get("occurredAt"),
        location: form.get("location"),
        narrative: form.get("narrative"),
        isAnonymous,
        reporterName: isAnonymous ? null : form.get("reporterName"),
        reporterContact: isAnonymous ? null : form.get("reporterContact"),
      })
      if (response.ok) clearDraft()
      setResult(response)
    } catch (error) {
      // Una caída de red no puede dejar el botón bloqueado ni el envío en
      // silencio: lo ya escrito queda en el formulario y en el borrador.
      setResult({ ok: false, message: isOffline(error) ? OFFLINE_MESSAGE : GENERIC_MESSAGE })
    } finally {
      setPending(false)
    }
  }
  async function copyFolio(code: string) {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  function reportAnother() {
    touchedRef.current = false
    clearDraft()
    setResult(null)
    setCopied(false)
    formRef.current?.reset()
  }
  if (result?.ok) {
    return (
      <div className={cn(cardSurface(), "p-4")}>
        <p className="text-sm font-medium">Reporte recibido.</p>
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">
          Guarda este folio: es la única forma de referirte a tu reporte sin identificarte.
        </p>
        {result.code && (
          <p className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-2">
            <span className="font-mono text-lg font-semibold tabular-nums text-[var(--color-text)]">{result.code}</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => copyFolio(result.code!)}>
              <Copy size={14} aria-hidden /> Copiar folio
            </Button>
          </p>
        )}
        <p role="status" className="mt-2 text-xs text-[var(--color-success-ink)]">
          {copied ? "Folio copiado." : ""}
        </p>
        <div className="mt-4">
          <Button type="button" variant="secondary" onClick={reportAnother}>Reportar otro</Button>
        </div>
      </div>
    )
  }
  return (
    <form ref={formRef} onSubmit={submit} onChange={onFormChange} className="space-y-4">
      <Field label="Faena" helper={!worksiteId ? "Elige la faena para poder enviar el reporte." : undefined} required>
        <Select value={worksiteId} onValueChange={touch(setWorksiteId)}>
          <SelectTrigger aria-label="Faena"><SelectValue placeholder="Selecciona la faena" /></SelectTrigger>
          <SelectContent>{worksites.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Qué estás reportando">
        <Select value={category} onValueChange={touch(setCategory)}>
          <SelectTrigger aria-label="Qué estás reportando"><SelectValue /></SelectTrigger>
          <SelectContent>{CATEGORIES.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Cuándo ocurrió" required helper="No puedes elegir una fecha futura.">
        <Input name="occurredAt" type="date" required max={todayInChile()} />
      </Field>
      <Field label="Dónde ocurrió" required><Input name="location" required minLength={3} /></Field>
      <Field label="Qué pasó" required><Textarea name="narrative" required minLength={10} rows={5} /></Field>

      <label className="flex min-h-11 items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={isAnonymous}
          onChange={(event) => { touchedRef.current = true; setIsAnonymous(event.currentTarget.checked) }}
        />
        <span>
          Enviar de forma anónima.
          <span className="block text-xs text-[var(--color-text-muted)]">
            No se guarda tu nombre, tu sesión ni tu conexión: nadie podrá saber quién envió este reporte.
          </span>
        </span>
      </label>

      {!isAnonymous && (
        <div className="grid gap-3">
          <Field label="Tu nombre" required><Input name="reporterName" required minLength={3} /></Field>
          <Field label="Cómo contactarte (opcional)"><Input name="reporterContact" /></Field>
        </div>
      )}

      {result && !result.ok && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{result.message}</p>}
      <Button
        type="submit"
        disabled={pending || !worksiteId}
        aria-describedby={!worksiteId ? "enviar-reporte-requisito" : undefined}
        className="w-full"
      >
        {pending ? "Enviando…" : "Enviar reporte"}
      </Button>
      {!worksiteId && (
        <p id="enviar-reporte-requisito" className="text-xs text-[var(--color-text-muted)]">
          Para enviar, elige primero la faena donde ocurrió.
        </p>
      )}
      {result && !result.ok && (
        <p className="text-xs text-[var(--color-text-muted)]">
          Lo que escribiste sigue aquí: corrige lo que falte o vuelve a enviar cuando tengas señal.
        </p>
      )}
    </form>
  )
}
