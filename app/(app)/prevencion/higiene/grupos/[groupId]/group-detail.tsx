"use client"

import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { DatePicker } from "@/components/ui/date-picker"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  AGENT_TYPE_LABELS,
  MEASUREMENT_OUTCOME_LABELS,
  ACTION_LEVEL_DEFAULT_LABEL,
  NOISE_BASIS_LABEL,
  assessMeasurement,
  formatActionLevel,
  isNoiseUnit,
  measurementOutcomeBadgeVariant,
} from "@/lib/prevention/hygiene"
import { EditActionLevelDialog } from "../../hygiene-dialogs"
import { addExposureGroupMemberAction, recordExposureMeasurementAction } from "../../actions"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatQty, todayInChile } from "@/lib/utils"
import { OperationMessage } from "@/components/prevention/operation-message"

interface GroupInfo {
  id: string
  code: string
  name: string
  processDescription: string
  surveillanceRequired: boolean
  surveillanceReason: string | null
  isActive: boolean
}

interface AgentInfo {
  id: string
  name: string
  agentType: string
  unit: string
  permissibleLimit: string | null
  actionLevelFactor: string
  /** RIE-18: nivel de acción en la unidad del agente (manda sobre el factor). */
  actionLevelValue: string | null
  limitBasis: string
}

interface MemberInfo {
  id: string
  workerName: string
  workerPosition: string | null
  joinedOn: string
  leftOn: string | null
}

interface MeasurementInfo {
  id: string
  measuredOn: string
  value: string
  unit: string
  permissibleLimitSnapshot: string | null
  actionLevelSnapshot: string | null
  outcome: string
  method: string
  laboratoryName: string | null
  equipmentTag: string
}

interface WorkerOption {
  id: string
  name: string
  position: string | null
}

function agentLimit(agent: AgentInfo) {
  return {
    permissibleLimit: agent.permissibleLimit === null ? null : Number(agent.permissibleLimit),
    actionLevelFactor: Number(agent.actionLevelFactor),
    actionLevelValue: agent.actionLevelValue === null ? null : Number(agent.actionLevelValue),
  }
}

/** Mismo valor en la ficha y en la medición: sale de `formatActionLevel`, no de un cálculo local. */
function ActionLevelValue({ agent }: { agent: AgentInfo }) {
  const level = formatActionLevel({ ...agentLimit(agent), unit: agent.unit }, (value) => formatQty(value, undefined, { maximumFractionDigits: 4 }))
  return (
    <>
      {level.text}
      {level.isDefault && <span className="mt-0.5 block text-xs font-normal text-[var(--color-warning-ink)]">{ACTION_LEVEL_DEFAULT_LABEL}</span>}
      {isNoiseUnit(agent.unit) && <span className="mt-0.5 block text-xs font-normal text-[var(--color-text-subtle)]">Se evalúa contra 85 dB(A) lento para 8 h. Verificar el nivel de acción de PREXOR con el organismo administrador.</span>}
    </>
  )
}

export function GroupDetail({ group, worksiteName, agent, members, measurements, eligibleWorkers, canAssess, canMeasure, canManageAgent = false }: {
  group: GroupInfo
  worksiteName: string
  agent: AgentInfo
  members: MemberInfo[]
  measurements: MeasurementInfo[]
  eligibleWorkers: WorkerOption[]
  canAssess: boolean
  canMeasure: boolean
  /** `prevention:hygiene:manage`: el catálogo de agentes es global. */
  canManageAgent?: boolean
}) {
  const activeMembers = members.filter((item) => !item.leftOn)
  const facts = [
    { label: "Faena", value: worksiteName },
    { label: "Agente", value: `${agent.name} (${AGENT_TYPE_LABELS[agent.agentType] ?? agent.agentType})` },
    { label: "Límite permisible", value: agent.permissibleLimit ? `${agent.permissibleLimit} ${agent.unit}${isNoiseUnit(agent.unit) ? ` · ${NOISE_BASIS_LABEL}` : ""}` : "No comparable: sin límite declarado" },
    { label: "Nivel de acción", value: <ActionLevelValue agent={agent} /> },
    { label: "Fundamento", value: agent.limitBasis },
    { label: "Expuestos activos", value: formatQty(activeMembers.length) },
  ]
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-px overflow-hidden border-y border-[var(--color-border)] bg-[var(--color-border)] md:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label} className="bg-[var(--color-surface-1)] px-4 py-3">
            <span className="text-eyebrow">{fact.label}</span>
            <span className="mt-1 block text-sm font-medium">{fact.value}</span>
          </div>
        ))}
      </div>
      {canManageAgent && (
        <div className="flex justify-end">
          <EditActionLevelDialog agentId={agent.id} agentName={agent.name} unit={agent.unit} current={agent.actionLevelValue} />
        </div>
      )}

      <div className="rounded-lg border border-[var(--color-border)] p-4 text-sm">
        <p><strong>Proceso:</strong> {group.processDescription}</p>
        <p className="mt-2">
          <strong>Vigilancia:</strong>{" "}
          {group.surveillanceRequired ? <MetaBadge meta={{ label: "Requerida", variant: "danger" }} /> : <MetaBadge meta={{ label: "No requerida", variant: "success" }} />}
        </p>
        {group.surveillanceReason && <p className="mt-1 text-[var(--color-text-subtle)]">{group.surveillanceReason}</p>}
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Integrantes ({activeMembers.length} activos)</h2>
          {canAssess && group.isActive && eligibleWorkers.length > 0 && (
            <AddMemberDialog groupId={group.id} eligibleWorkers={eligibleWorkers} existingNames={activeMembers.map((m) => m.workerName)} />
          )}
        </div>
        {members.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin integrantes incorporados.</p>
        ) : (
          <>
          <div className="space-y-3 md:hidden">
            {members.map((member) => (
              <ResponsiveDataListCard key={member.id} title={member.workerName} description={member.workerPosition ?? undefined}>
                <ResponsiveDataListField label="Incorporado">{member.joinedOn}</ResponsiveDataListField>
                <ResponsiveDataListField label="Retirado">{member.leftOn ?? "—"}</ResponsiveDataListField>
              </ResponsiveDataListCard>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Persona</TableHead>
                  <TableHead>Incorporado</TableHead>
                  <TableHead>Retirado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell className="text-sm">
                      {member.workerName}
                      {member.workerPosition && <span className="block text-xs text-[var(--color-text-subtle)]">{member.workerPosition}</span>}
                    </TableCell>
                    <TableCell className="text-sm tabular-nums">{member.joinedOn}</TableCell>
                    <TableCell className="text-sm tabular-nums">{member.leftOn ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          </>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Mediciones ({measurements.length})</h2>
          {canMeasure && <AddMeasurementDialog groupId={group.id} agent={agent} />}
        </div>
        {measurements.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin mediciones registradas.</p>
        ) : (
          <>
          <div className="space-y-3 md:hidden">
            {measurements.map((item) => (
              <ResponsiveDataListCard
                key={item.id}
                title={`${item.value} ${item.unit}`}
                description={item.measuredOn}
                status={<MetaBadge meta={{ label: `${MEASUREMENT_OUTCOME_LABELS[item.outcome] ?? item.outcome}`, variant: measurementOutcomeBadgeVariant(item.outcome) }} />}
              >
                <ResponsiveDataListField label="Límite / nivel de acción" className="col-span-2">
                  {item.permissibleLimitSnapshot ? `${item.permissibleLimitSnapshot} / ${item.actionLevelSnapshot} ${item.unit}` : "Sin límite a la fecha"}
                  {isNoiseUnit(item.unit) && ` · ${NOISE_BASIS_LABEL}`}
                </ResponsiveDataListField>
                <ResponsiveDataListField label="Método">{item.method}{item.laboratoryName && ` · ${item.laboratoryName}`}</ResponsiveDataListField>
                <ResponsiveDataListField label="Equipo">{item.equipmentTag}</ResponsiveDataListField>
              </ResponsiveDataListCard>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Límite / nivel de acción vigente</TableHead>
                  <TableHead>Resultado</TableHead>
                  <TableHead>Método</TableHead>
                  <TableHead>Equipo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {measurements.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-sm tabular-nums">{item.measuredOn}</TableCell>
                    <TableCell className="text-right font-mono text-sm tabular-nums">{item.value} {item.unit}</TableCell>
                    <TableCell className="text-sm tabular-nums">
                      {item.permissibleLimitSnapshot ? `${item.permissibleLimitSnapshot} / ${item.actionLevelSnapshot} ${item.unit}` : "Sin límite a la fecha"}
                      {isNoiseUnit(item.unit) && <span className="block text-xs text-[var(--color-text-subtle)]">{NOISE_BASIS_LABEL}</span>}
                    </TableCell>
                    <TableCell><MetaBadge meta={{ label: `${MEASUREMENT_OUTCOME_LABELS[item.outcome] ?? item.outcome}`, variant: measurementOutcomeBadgeVariant(item.outcome) }} /></TableCell>
                    <TableCell className="text-sm">{item.method}{item.laboratoryName && ` · ${item.laboratoryName}`}</TableCell>
                    <TableCell className="text-sm">{item.equipmentTag}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          </>
        )}
      </section>
    </div>
  )
}

/* ── Alta de integrante ───────────────────────────────────────────────────── */

function AddMemberDialog({ groupId, eligibleWorkers, existingNames }: {
  groupId: string
  eligibleWorkers: WorkerOption[]
  existingNames: string[]
}) {
  const [open, setOpen] = React.useState(false)
  const [defaultValue, setDefaultValue] = React.useState("")
  const [workerId, setWorkerId] = React.useState("")
  const operation = useOperation()
  const existing = new Set(existingNames)
  const available = eligibleWorkers.filter((worker) => !existing.has(worker.name))
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => addExposureGroupMemberAction({
      groupId,
      workerId: form.get("workerId"),
      joinedOn: form.get("joinedOn"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) setDefaultValue(todayInChile()); setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm">Agregar integrante</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Agregar integrante al GES</DialogTitle>
            <DialogDescription>La matrícula de vigilancia se deriva de esta pertenencia: nadie expuesto queda fuera por omisión.</DialogDescription>
          </DialogHeader>
          {available.length === 0 ? (
            <p className="text-sm text-[var(--color-text-subtle)]">Toda la dotación elegible ya integra el grupo.</p>
          ) : (
            <>
              <Field label="Persona">
                <Select value={workerId} onValueChange={setWorkerId}><SelectTrigger><SelectValue placeholder="Selecciona persona" /></SelectTrigger><SelectContent>{available.map((worker) => <SelectItem key={worker.id} value={worker.id}>{worker.name}{worker.position ? ` · ${worker.position}` : ""}</SelectItem>)}</SelectContent></Select><input type="hidden" name="workerId" value={workerId} />
              </Field>
              <Field label="Incorporado el" required><DatePicker name="joinedOn" defaultValue={defaultValue} /></Field>
            </>
          )}
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || available.length === 0}>Agregar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Registro de medición ─────────────────────────────────────────────────── */

function AddMeasurementDialog({ groupId, agent }: { groupId: string; agent: AgentInfo }) {
  const [open, setOpen] = React.useState(false)
  const [defaultValue, setDefaultValue] = React.useState("")
  const [value, setValue] = React.useState("")
  const [evidencePath, setEvidencePath] = React.useState("")
  const [evidenceName, setEvidenceName] = React.useState("")
  const [uploadingEvidence, setUploadingEvidence] = React.useState(false)
  const [evidenceError, setEvidenceError] = React.useState<string | null>(null)
  /* Se sube apenas se elige y no al enviar, para que un error de subida se vea
   * en su propio campo en vez de arrastrar consigo el registro de la medición.
   * A diferencia de Campañas y CGRD acá no se acepta pegar una URL: la
   * evidencia lleva sha256 y estado, y un enlace externo no tiene ninguno de
   * los dos. */
  async function uploadEvidence(file: File | null) {
    if (!file) return
    setEvidenceError(null)
    setUploadingEvidence(true)
    try {
      const body = new FormData()
      body.set("file", file)
      const response = await fetch("/api/prevencion/higiene/evidence", { method: "POST", body })
      const json = await response.json().catch(() => ({})) as { path?: string; error?: string }
      if (!response.ok || !json.path) {
        setEvidenceError(json.error ?? "No se pudo subir el informe.")
        return
      }
      setEvidencePath(json.path)
      setEvidenceName(file.name)
    } catch {
      setEvidenceError("No se pudo subir el informe.")
    } finally {
      setUploadingEvidence(false)
    }
  }
  const operation = useOperation()
  const preview = value.trim() && !Number.isNaN(Number(value))
    ? assessMeasurement(Number(value), agentLimit(agent))
    : null
    function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const calibrationDate = String(form.get("calibrationDate") ?? "").trim()
    const laboratoryName = String(form.get("laboratoryName") ?? "").trim()
    const sampleDuration = String(form.get("sampleDurationMinutes") ?? "").trim()
    const reportReference = String(form.get("reportReference") ?? "").trim()
    operation.run(() => recordExposureMeasurementAction({
      groupId,
      measuredOn: form.get("measuredOn"),
      value: Number(value),
      method: form.get("method"),
      laboratoryName: laboratoryName || null,
      equipmentTag: form.get("equipmentTag"),
      calibrationDate: calibrationDate || null,
      sampleDurationMinutes: sampleDuration ? Number(sampleDuration) : null,
      reportReference: reportReference || null,
      evidencePath,
    }), () => { setOpen(false); setValue(""); setEvidencePath(""); setEvidenceName("") })
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) setDefaultValue(todayInChile()); setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm" variant="secondary">Registrar medición</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nueva medición</DialogTitle>
            <DialogDescription>El límite y el nivel de acción vigentes quedan congelados en esta fila.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Fecha" required><DatePicker name="measuredOn" defaultValue={defaultValue} /></Field>
            <Field label={`Valor (${agent.unit})`}>
              <Input name="value" type="number" step="any" min={0} required value={value} onChange={(event) => setValue(event.target.value)} />
            </Field>
          </div>
          {preview && (
            <p className="text-sm">
              Resultado previsto: <MetaBadge meta={{ label: `${MEASUREMENT_OUTCOME_LABELS[preview.outcome] ?? preview.outcome}`, variant: measurementOutcomeBadgeVariant(preview.outcome) }} />
              {preview.triggersSurveillance && <span className="ml-2 text-xs text-[var(--color-warning-ink)]">Obliga a vigilancia</span>}
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Método"><Input name="method" required minLength={3} maxLength={300} /></Field>
            <Field label="Equipo"><Input name="equipmentTag" required maxLength={200} /></Field>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Laboratorio" hint="Opcional."><Input name="laboratoryName" maxLength={200} /></Field>
            <Field label="Fecha de calibración" hint="Opcional."><DatePicker name="calibrationDate" /></Field>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Duración de muestra (min)" hint="Opcional."><Input name="sampleDurationMinutes" type="number" min={1} /></Field>
            <Field label="Referencia de informe" hint="El folio del laboratorio. Opcional."><Input name="reportReference" maxLength={2000} /></Field>
          </div>
          {/* El folio no es el documento: un número escrito a mano no se puede
            * abrir en una fiscalización, y con eso se acreditaba la N°45. */}
          <Field label="Informe de laboratorio" required hint="PDF, documento o foto del informe que respalda esta medición.">
            <FileInput
              accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
              disabled={operation.pending || uploadingEvidence}
              onChange={(file) => uploadEvidence(file)}
            />
          </Field>
          {uploadingEvidence && <p className="text-xs text-[var(--color-text-subtle)]">Subiendo el informe…</p>}
          {evidenceName && !uploadingEvidence && (
            <p className="text-xs text-[var(--color-text-muted)]">Informe adjunto: {evidenceName}</p>
          )}
          {evidenceError && <p role="alert" className="text-xs text-[var(--color-danger-ink)]">{evidenceError}</p>}
          <OperationMessage operation={operation} />
          <DialogFooter>
            {/* Sin informe no hay medición: es el mismo gate que ya tienen
              * capacitación, simulacros y alcotest para declarar algo hecho. */}
            <Button type="submit" disabled={operation.pending || uploadingEvidence || !evidencePath}>Registrar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
