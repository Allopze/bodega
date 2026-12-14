"use client"

/**
 * «Ver contenido» de un caso reservado. El contenido cifrado nunca se precarga:
 * se pide con un propósito, el servidor comprueba que quien pide es miembro del
 * caso y deja la fila de auditoría (concedida o denegada). Lo recibido vive sólo
 * en el estado de este componente y desaparece al ocultarlo o al salir.
 */
import * as React from "react"
import { LockKey } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { KARIN_REPORT_KIND_LABELS, KARIN_STEP_LABELS, type KarinReportKind } from "@/lib/prevention/karin"
import { formatDate } from "@/lib/utils"
import type { ReservedCaseStepNote } from "@/lib/services/prevention-reserved-cases"
import { useOperation } from "@/lib/hooks/use-operation"
import { readReservedCaseAction } from "../actions"

const FIELD_LABELS: Record<string, string> = {
  origen: "Origen",
  tipo: "Tipo de denuncia",
  canal: "Medio de recepción",
  relato: "Relato",
  denunciado: "A quién se denuncia",
  testigos: "Testigos",
  referencia: "Referencia",
  detalle: "Detalle",
}
const ORIGIN_LABELS: Record<string, string> = {
  denuncia: "Denuncia",
  control_alcohol: "Control de alcohol con resultado positivo",
}

function displayValue(key: string, value: unknown): string | null {
  if (typeof value === "number") return String(value)
  if (typeof value !== "string" || value.trim() === "") return null
  if (key === "tipo") return KARIN_REPORT_KIND_LABELS[value as KarinReportKind] ?? value
  if (key === "origen") return ORIGIN_LABELS[value] ?? value
  return value
}

export function ViewContent({ caseId }: { caseId: string }) {
  const purposeId = React.useId()
  const [purpose, setPurpose] = React.useState("")
  const [payload, setPayload] = React.useState<Record<string, unknown> | null>(null)
  const [stepNotes, setStepNotes] = React.useState<ReservedCaseStepNote[]>([])
  const { pending, run, message } = useOperation()

  function open(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (purpose.trim().length < 3) return
    let received: Record<string, unknown> | null = null
    let receivedNotes: ReservedCaseStepNote[] = []
    run(
      async () => {
        const result = await readReservedCaseAction({ caseId, purpose: purpose.trim() })
        received = result.ok ? (result.payload ?? null) : null
        receivedNotes = result.stepNotes ?? []
        return received
          ? { ok: true }
          : { ok: false, message: result.message ?? "No se pudo abrir el caso." }
      },
      () => { setPayload(received); setStepNotes(receivedNotes) },
    )
  }

  if (payload) {
    const rows = Object.entries(payload)
      .map(([key, value]) => [key, displayValue(key, value)] as const)
      .filter((row): row is readonly [string, string] => row[1] !== null)
    return (
      <div className="space-y-3">
        <Callout tone="info">Este acceso quedó registrado con tu nombre y el propósito que indicaste. No copies ni reenvíes el contenido.</Callout>
        <dl className="space-y-3">
          {rows.map(([key, value]) => (
            <div key={key}>
              <dt className="text-xs font-medium text-[var(--color-text-subtle)]">{FIELD_LABELS[key] ?? key}</dt>
              <dd className="mt-0.5 whitespace-pre-line text-sm text-[var(--color-text)]">{value}</dd>
            </div>
          ))}
        </dl>
        {stepNotes.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-medium text-[var(--color-text-subtle)]">Constancia por etapa</h3>
            <ul className="space-y-2">
              {stepNotes.map((entry) => (
                <li key={entry.step} className="text-sm text-[var(--color-text)]">
                  <span className="font-medium">{KARIN_STEP_LABELS[entry.step]}</span> · {formatDate(entry.stepDate)}
                  {entry.dtIntakeNumber && <span className="text-[var(--color-text-muted)]"> · N.º de ingreso DT {entry.dtIntakeNumber}</span>}
                  {entry.note && <p className="mt-0.5 whitespace-pre-line text-[var(--color-text-muted)]">{entry.note}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <Button type="button" size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={() => { setPayload(null); setStepNotes([]); setPurpose("") }}>Ocultar contenido</Button>
      </div>
    )
  }

  return (
    <form onSubmit={open} className="flex items-start gap-3 rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4">
      <LockKey aria-hidden className="mt-0.5 size-5 shrink-0 text-[var(--color-text-muted)]" />
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <p className="text-sm font-medium text-[var(--color-text)]">Contenido reservado</p>
          <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">El relato identifica a personas. Para verlo, indica para qué lo necesitas: queda registrado.</p>
          {message && <p role="alert" className="mt-1 text-sm text-[var(--color-danger-ink)]">{message}</p>}
        </div>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <Field label="Para qué lo necesitas" htmlFor={purposeId}>
            <Input id={purposeId} value={purpose} onChange={(event) => setPurpose(event.target.value)} minLength={3} maxLength={300} placeholder="Investigación del caso" required />
          </Field>
          <Button type="submit" variant="secondary" className="min-h-11 sm:min-h-0" loading={pending} disabled={purpose.trim().length < 3}>Ver contenido</Button>
        </div>
      </div>
    </form>
  )
}
