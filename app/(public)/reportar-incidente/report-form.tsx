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
import { todayInChile } from "@/lib/utils"
import { submitPublicIncidentReportAction } from "./actions"

const CATEGORIES = Object.entries(INCIDENT_REPORT_CATEGORY_LABELS)

/** El borrador sobrevive a una recarga, que es la salida que elige quien ve el
 *  botón sin respuesta. Vive en el teléfono y no sale de él: el canal es anónimo. */
const DRAFT_KEY = "chome:reportar-incidente:borrador"
const DRAFT_FIELDS = ["occurredAt", "location", "narrative", "reporterName", "reporterContact"] as const

type Draft = {
  worksiteId: string
  category: string
  isAnonymous: boolean
  fields: Record<(typeof DRAFT_FIELDS)[number], string>
}

const OFFLINE_MESSAGE = "Sin conexión: tu reporte no se envió. Revisa la señal y vuelve a intentarlo."
const GENERIC_MESSAGE = "No se pudo enviar el reporte. Vuelve a intentarlo."

function readDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Draft>
    const fields = {} as Draft["fields"]
    for (const name of DRAFT_FIELDS) fields[name] = String(parsed.fields?.[name] ?? "")
    return {
      worksiteId: String(parsed.worksiteId ?? ""),
      category: String(parsed.category ?? ""),
      isAnonymous: parsed.isAnonymous !== false,
      fields,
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
    if (!form) return
    const data = new FormData(form)
    const fields = {} as Draft["fields"]
    for (const name of DRAFT_FIELDS) fields[name] = String(data.get(name) ?? "")
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ worksiteId, category, isAnonymous, fields } satisfies Draft))
    } catch { /* sin almacenamiento: el formulario sigue funcionando sin borrador */ }
  }, [worksiteId, category, isAnonymous])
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
    clearDraft()
    setResult(null)
    setCopied(false)
    formRef.current?.reset()
  }
  if (result?.ok) {
    return (
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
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
    <form ref={formRef} onSubmit={submit} onChange={saveDraft} className="space-y-4">
      <Field label="Faena" helper={!worksiteId ? "Elige la faena para poder enviar el reporte." : undefined} required>
        <Select value={worksiteId} onValueChange={setWorksiteId}>
          <SelectTrigger aria-label="Faena"><SelectValue placeholder="Selecciona la faena" /></SelectTrigger>
          <SelectContent>{worksites.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Qué estás reportando">
        <Select value={category} onValueChange={setCategory}>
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
          onChange={(event) => setIsAnonymous(event.currentTarget.checked)}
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
