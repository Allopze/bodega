"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import {
  ResponseDialog,
  type RequestItem,
} from "@/app/(app)/prevencion/higiene/programas/[programId]/occupational-health-section"
import { createAdminOrgRequestAction, saveIncidentDiepAction } from "@/app/(app)/prevencion/higiene/actions"
import { OperationMessage } from "@/components/prevention/operation-message"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { ADMIN_ORG_REQUEST_KIND_LABELS, ADMIN_ORG_REQUEST_STATUS_LABELS, type AdminOrgRequestKind } from "@/lib/prevention/occupational-health"
import { formatDate, todayInChile } from "@/lib/utils"

const NONE = "none"

interface Option { id: string; name: string }

export interface DiepValues {
  causalAgent: string
  exposureAgentId: string | null
  exposureGroupId: string | null
  workerPositionId: string | null
  symptomsStartedOn: string | null
  exposureYears: number | null
  riskEntryId: string | null
  notes: string | null
}

function OptionalSelect({ label, value, onChange, options, hint }: {
  label: string
  value: string
  onChange: (value: string) => void
  options: Option[]
  hint?: string
}) {
  return (
    <Field label={label} hint={hint}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>Sin indicar</SelectItem>
          {options.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  )
}

export function DiepForm({ incidentId, diep, agents, groups, positions, risks, workerId, canRequest, requests }: {
  incidentId: string
  diep: DiepValues | null
  agents: Option[]
  groups: { id: string; code: string; name: string }[]
  positions: Option[]
  risks: { id: string; label: string }[]
  workerId: string | null
  canRequest: boolean
  requests: RequestItem[]
}) {
  const router = useRouter()
  const save = useOperation()
  const request = useOperation()
  const [agentId, setAgentId] = React.useState(diep?.exposureAgentId ?? NONE)
  const [groupId, setGroupId] = React.useState(diep?.exposureGroupId ?? NONE)
  const [positionId, setPositionId] = React.useState(diep?.workerPositionId ?? NONE)
  const [riskId, setRiskId] = React.useState(diep?.riskEntryId ?? NONE)
  const [responding, setResponding] = React.useState<RequestItem | null>(null)
  const pick = (value: string) => (value === NONE ? null : value)

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const years = String(form.get("exposureYears") ?? "").trim()
    const symptoms = String(form.get("symptomsStartedOn") ?? "").trim()
    const notes = String(form.get("notes") ?? "").trim()
    save.run(() => saveIncidentDiepAction({
      incidentId,
      causalAgent: form.get("causalAgent"),
      exposureAgentId: pick(agentId),
      exposureGroupId: pick(groupId),
      workerPositionId: pick(positionId),
      symptomsStartedOn: symptoms || null,
      exposureYears: years ? Number(years) : null,
      riskEntryId: pick(riskId),
      notes: notes || null,
    }), () => router.refresh())
  }

  const requestSubject = pick(groupId) ? { exposureGroupId: pick(groupId), workerId: null } : { exposureGroupId: null, workerId }

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Agente causal" required hint="Qué se sospecha que causó la enfermedad." error={save.fieldError("causalAgent")}>
            <Input name="causalAgent" required minLength={3} maxLength={300} defaultValue={diep?.causalAgent ?? ""} />
          </Field>
          <OptionalSelect label="Agente de exposición del catálogo" value={agentId} onChange={setAgentId} options={agents} />
          <OptionalSelect label="Puesto" value={positionId} onChange={setPositionId} options={positions} hint="Queda el cargo tal como estaba hoy." />
          <OptionalSelect
            label="Grupo de exposición (GES)"
            value={groupId}
            onChange={setGroupId}
            options={groups.map((item) => ({ id: item.id, name: `${item.code} · ${item.name}` }))}
          />
          <Field label="Inicio de síntomas" error={save.fieldError("symptomsStartedOn")}>
            <DatePicker name="symptomsStartedOn" defaultValue={diep?.symptomsStartedOn ?? undefined} max={todayInChile()} />
          </Field>
          <Field label="Años de exposición" hint="Opcional." error={save.fieldError("exposureYears")}>
            <Input name="exposureYears" type="number" step="0.5" min={0} max={80} defaultValue={diep?.exposureYears ?? ""} />
          </Field>
          <OptionalSelect label="Riesgo de la MIPER" value={riskId} onChange={setRiskId} options={risks.map((item) => ({ id: item.id, name: item.label }))} />
        </div>
        <Field label="Observaciones" hint="Sin diagnóstico: el dato clínico vive cifrado en el expediente de salud." error={save.fieldError("notes")}>
          <Textarea name="notes" rows={2} maxLength={2000} defaultValue={diep?.notes ?? ""} />
        </Field>
        <OperationMessage operation={save} />
        <Button type="submit" className="min-h-11 sm:min-h-0" disabled={save.pending}>Guardar DIEP</Button>
      </form>

      <div className="space-y-2 border-t border-[var(--color-border)] pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium">Solicitudes al organismo administrador</h3>
          {canRequest && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11 sm:min-h-0"
              disabled={request.pending || !diep || (!requestSubject.exposureGroupId && !requestSubject.workerId)}
              onClick={() => request.run(() => createAdminOrgRequestAction({
                kind: "calificacion_enfermedad",
                incidentId,
                requestedOn: todayInChile(),
                ...requestSubject,
              }), () => router.refresh())}
            >
              Solicitar evaluación al organismo administrador
            </Button>
          )}
        </div>
        {!diep && <p className="text-xs text-[var(--color-text-subtle)]">Guarda primero la DIEP para solicitar la evaluación.</p>}
        {diep && !requestSubject.exposureGroupId && !requestSubject.workerId && (
          <p className="text-xs text-[var(--color-text-subtle)]">Vincula a la persona afectada en el incidente o elige un grupo de exposición para solicitar la evaluación.</p>
        )}
        <OperationMessage operation={request} />
        {requests.length > 0 && (
          <ul className="space-y-2">
            {requests.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {ADMIN_ORG_REQUEST_KIND_LABELS[item.kind as AdminOrgRequestKind] ?? item.kind} · {formatDate(item.requestedOn)}
                  {item.folio ? ` · folio ${item.folio}` : ""}
                </span>
                <span className="flex items-center gap-2">
                  <MetaBadge meta={{ label: ADMIN_ORG_REQUEST_STATUS_LABELS[item.status] ?? item.status, variant: item.status === "respondida" || item.status === "cerrada" ? "success" : "warning" }} />
                  {canRequest && item.status !== "cerrada" && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setResponding(item)}>Registrar respuesta</Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ResponseDialog target={responding} onClose={() => setResponding(null)} />
    </div>
  )
}
