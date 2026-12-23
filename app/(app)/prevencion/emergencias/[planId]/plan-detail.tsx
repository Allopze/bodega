"use client"

import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { DatePicker } from "@/components/ui/date-picker"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Button } from "@/components/ui/button"
import { FileInput } from "@/components/ui/file-input"
import { ProgramSlotList, type ProgramSlotRow } from "@/components/prevention/program-slot-list"
import type { PdtpPeriod } from "@/lib/services/pdtp/period"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Combobox } from "@/components/ui/combobox"
import { Callout } from "@/components/ui/callout"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { assessDrillCompletion } from "@/lib/prevention/emergency"
import {
  EMERGENCY_CONTACT_ROLE_CODES,
  EMERGENCY_CONTACT_ROLE_LABELS,
  emergencyContactRoleLabel,
  MISSING_SCENARIOS_JUSTIFICATION_MIN,
  PLAN_DIFFUSION_MEDIA,
  PLAN_DIFFUSION_MEDIUM_LABELS,
  planDiffusionMediumLabel,
  type MinimumScenarioCoverage,
  type PlanDiffusionMedium,
  EMERGENCY_DRILL_OUTCOME_LABELS,
  EMERGENCY_DRILL_STATUS_LABELS,
  EMERGENCY_PLAN_STATUS_LABELS,
  EMERGENCY_RESOURCE_STATUS_LABELS,
  emergencyScenarioTypeLabel,
  emergencyPlanStatusBadgeVariant,
} from "@/lib/prevention/emergency"
import { formatDate, formatDateTime } from "@/lib/utils"
import {
  addEmergencyContactAction,
  recordEmergencyPlanDiffusionAction,
  linkResourcesToPlanAction,
  addEmergencyRoleAction,
  addEmergencyScenarioAction,
  approveEmergencyPlanAction,
  archiveEmergencyPlanAction,
  cancelEmergencyDrillAction,
  completeEmergencyDrillAction,
  scheduleEmergencyDrillAction,
  setEmergencyPlanPdtpActivitiesAction,
  updateEmergencyResourceAction,
  recordDrillSlotStatusAction,
} from "../actions"
import { Field } from "@/components/ui/field"
import { useOperation } from "@/lib/hooks/use-operation"
import { todayInChile, toLocalInputValue } from "@/lib/utils"
import { PdtpActivityPicker, type PdtpActivityPickerOption } from "@/components/prevention/pdtp-activity-picker"
import { ProgramaPreventivoSection } from "@/components/prevention/pdtp-links/programa-preventivo-section"
import { OperationMessage } from "@/components/prevention/operation-message"

interface PlanInfo {
  id: string
  code: string
  title: string
  status: string
  description: string | null
  createdByUserId: string
  version: number
  /** Actividades del PDTP que acredita cada simulacro de este plan. */
  pdtpActivityNumbers: number[]
  /** RIE-13: quién y cuándo aprobó, y la difusión a las personas trabajadoras. */
  approvedAt: string | null
  approverName: string | null
  diffusedOn: string | null
  diffusionMedium: string | null
  diffusionEvidencePath: string | null
}

interface ScenarioInfo { id: string; type: string; typeLabelSnapshot: string; title: string; description: string | null; responseProcedure: string; riskLabel: string | null; vep: number | null }
interface RoleInfo { id: string; roleName: string; assigneeName: string; backupName: string | null }
interface ResourceInfo { id: string; name: string; kind: string; location: string; serialNumber: string | null; lastInspectedAt: string | null; nextInspectionAt: string | null; expiresAt: string | null; status: string }
interface ContactInfo { id: string; name: string; org: string; role: string | null; roleCode: string | null; lastPlanExchangeOn: string | null; phone: string }
interface DrillInfo { id: string; scenarioType: string; scenarioTypeLabelSnapshot: string; scheduledFor: string; status: string; outcome: string | null; version: number; activeEvidenceCount: number; participantsCount: number | null; simulatesRealEmergency: boolean }
interface ScenarioTypeOption { code: string; label: string; isActive: boolean }
interface WorkerOption { id: string; name: string; position: string | null }
interface RiskOption { id: string; label: string; vep: number | null }

interface Props {
  plan: PlanInfo
  worksiteName: string
  readiness: { ready: boolean; blockers: string[] }
  scenarios: ScenarioInfo[]
  scenarioTypes: ScenarioTypeOption[]
  roles: RoleInfo[]
  resources: ResourceInfo[]
  /** Inventario de la faena que este plan aún no declara (Admin → Inventario de faena). */
  linkableResources: { id: string; name: string; kind: string; location: string }[]
  contacts: ContactInfo[]
  drills: DrillInfo[]
  drillSlots: ProgramSlotRow[]
  slotYear: number
  activationPeriod: PdtpPeriod | null
  eligibleWorkers: WorkerOption[]
  assignees: { id: string; name: string }[]
  currentUserId: string
  canManage: boolean
  canApprove: boolean
  canExecuteDrill: boolean
  catalogActivities: PdtpActivityPickerOption[]
  catalogActivityIds: string[]
  /** RIE-12: cuáles de los escenarios mínimos de Chome declara el plan. */
  minimumCoverage: MinimumScenarioCoverage[]
  /** Por qué se aprobó sin todos los escenarios mínimos, si fue el caso. */
  missingScenariosJustification: string | null
  /** Riesgos de la MIPER vigente de la faena, para vincular un escenario. */
  riskOptions: RiskOption[]
  /** «Pueden aprobar…» (Server Component montado por la página). */
  approvalNote?: React.ReactNode
}

export function PlanDetail({
  plan, worksiteName, readiness, scenarios, scenarioTypes, roles, resources, linkableResources, contacts, drills, drillSlots, slotYear, activationPeriod,
  eligibleWorkers, assignees, currentUserId, canManage, canApprove, canExecuteDrill,
  catalogActivities, catalogActivityIds, minimumCoverage, missingScenariosJustification, riskOptions, approvalNote,
}: Props) {
  const isDraft = plan.status === "draft"
  const isApproved = plan.status === "approved"
  const canApproveThis = canApprove && isDraft && plan.createdByUserId !== currentUserId
  const missingScenarios = minimumCoverage.filter((item) => !item.covered)
  const facts = [
    { label: "Estado", value: EMERGENCY_PLAN_STATUS_LABELS[plan.status] ?? plan.status },
    { label: "Faena", value: worksiteName },
    { label: "Código", value: plan.code },
    // RIE-13: quién aprobó, cuándo y qué versión es.
    { label: "Aprobación", value: plan.approvedAt ? `${plan.approverName ?? "Aprobado"} · ${formatDate(plan.approvedAt)}` : "Sin aprobar" },
    { label: "Versión", value: `Versión ${plan.version}` },
    // Sólo el vínculo general de catálogo: lo que el plan acredita en cada programa, por actividad
    // y faena, está en «Programa preventivo» más abajo y no cabe en una línea.
    {
      label: "Acreditación general",
      value: catalogActivityIds.length > 0 ? `${catalogActivityIds.length} actividad(es) de catálogo` : plan.pdtpActivityNumbers.length > 0 ? `N° ${plan.pdtpActivityNumbers.join(", ")} (histórico)` : "Ninguna",
    },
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

      {plan.description && <p className="text-sm text-[var(--color-text-subtle)]">{plan.description}</p>}

      {isDraft && !readiness.ready && (
        <div className="rounded-md border border-[var(--color-warning-line)] bg-[var(--color-surface-2)] p-4 text-sm">
          <p className="font-medium">El plan no puede aprobarse todavía:</p>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {readiness.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
          </ul>
        </div>
      )}

      {isApproved && (
        <p className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4 text-sm text-[var(--color-text-subtle)]">
          El plan está aprobado: su contenido quedó congelado. Para cambiarlo, archívalo y emite el plan siguiente de la faena.
          El inventario de equipos sí se mantiene, porque pertenece a la faena y no al documento.
        </p>
      )}

      {plan.status !== "archived" && (
        <div className="flex flex-wrap items-center gap-3">
          <MetaBadge meta={{ label: `${EMERGENCY_PLAN_STATUS_LABELS[plan.status]}`, variant: emergencyPlanStatusBadgeVariant(plan.status) }} />
          {canApproveThis && (
            <ApprovePlanControl planId={plan.id} version={plan.version} ready={readiness.ready} missing={missingScenarios} />
          )}
          {canApprove && <ArchivePlanDialog planId={plan.id} code={plan.code} version={plan.version} />}
        </div>
      )}
      {/* FR-20: quién puede aprobar. Quien creó el plan no lo aprueba. */}
      {isDraft && approvalNote}

      {/* Qué actividades del programa preventivo cuenta cada simulacro completado con acta. El
          editor del vínculo general de catálogo (el diálogo de siempre) vive aquí. Disponible con
          el plan aprobado, no sólo en borrador: los simulacros sólo existen sobre un plan
          aprobado, y el cableado al programa anual no es contenido del documento congelado. */}
      <ProgramaPreventivoSection
        instrument={{ sourceType: "emergencia", sourceId: plan.id, eventType: "complete_drill" }}
        instrumentLabel={`${plan.code} · ${worksiteName}`}
        kindLabel="Plan de emergencia"
        catalogEditor={canManage && plan.status !== "archived"
          ? <PdtpActivitiesDialog planId={plan.id} code={plan.code} version={plan.version} current={catalogActivityIds} options={catalogActivities} />
          : undefined}
      />

      <MinimumScenariosCard coverage={minimumCoverage} justification={missingScenariosJustification} isDraft={isDraft} />

      {isApproved && (
        <DiffusionSection plan={plan} canManage={canManage} />
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Escenarios ({scenarios.length})</h2>
          {canManage && isDraft && <AddScenarioDialog planId={plan.id} scenarioTypes={scenarioTypes} riskOptions={riskOptions} />}
        </div>
        {scenarios.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin escenarios declarados.</p>
        ) : (
          <>
            {/* RIE-30: en el teléfono cada escenario es una tarjeta con su procedimiento desplegable. */}
            <div className="space-y-2 md:hidden">
              {scenarios.map((scenario) => (
                <ResponsiveDataListCard
                  key={scenario.id}
                  title={scenario.title}
                  description={scenario.typeLabelSnapshot || emergencyScenarioTypeLabel(scenario.type)}
                  status={scenario.vep ? <MetaBadge meta={{ label: `VEP ${scenario.vep}`, variant: scenario.vep >= 8 ? "warning" : "outline" }} /> : undefined}
                >
                  {scenario.riskLabel && <ResponsiveDataListField label="Riesgo de la MIPER" className="col-span-2">{scenario.riskLabel}</ResponsiveDataListField>}
                  <div className="col-span-2">
                    <details>
                      <summary className="flex min-h-11 cursor-pointer items-center text-xs font-medium text-[var(--color-primary-ink)]">Procedimiento de respuesta</summary>
                      <p className="whitespace-pre-line pb-2 text-sm text-[var(--color-text-muted)]">{scenario.responseProcedure}</p>
                    </details>
                  </div>
                </ResponsiveDataListCard>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Título</TableHead>
                    <TableHead>Riesgo de la MIPER</TableHead>
                    <TableHead className="text-right">VEP</TableHead>
                    <TableHead>Procedimiento de respuesta</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {scenarios.map((scenario) => (
                    <TableRow key={scenario.id}>
                      <TableCell className="text-sm">{scenario.typeLabelSnapshot || emergencyScenarioTypeLabel(scenario.type)}</TableCell>
                      <TableCell className="text-sm font-medium">{scenario.title}</TableCell>
                      <TableCell className="max-w-xs text-sm text-[var(--color-text-subtle)]">{scenario.riskLabel ?? "—"}</TableCell>
                      <TableCell className="text-right font-mono text-sm tabular-nums">{scenario.vep ?? "—"}</TableCell>
                      <TableCell className="max-w-md text-sm text-[var(--color-text-subtle)]">{scenario.responseProcedure}</TableCell>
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
          <h2 className="text-sm font-semibold">Organigrama de emergencia ({roles.length})</h2>
          {canManage && isDraft && eligibleWorkers.length > 0 && <AddRoleDialog planId={plan.id} eligibleWorkers={eligibleWorkers} />}
        </div>
        {roles.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin roles designados.</p>
        ) : (
          <>
            <div className="space-y-2 md:hidden">
              {roles.map((role) => (
                <ResponsiveDataListCard key={role.id} title={role.roleName}>
                  <ResponsiveDataListField label="Titular">{role.assigneeName}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Reemplazo">{role.backupName ?? "Sin declarar"}</ResponsiveDataListField>
                </ResponsiveDataListCard>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Rol</TableHead>
                    <TableHead>Titular</TableHead>
                    <TableHead>Reemplazo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roles.map((role) => (
                    <TableRow key={role.id}>
                      <TableCell className="text-sm font-medium">{role.roleName}</TableCell>
                      <TableCell className="text-sm">{role.assigneeName}</TableCell>
                      <TableCell className="text-sm text-[var(--color-text-subtle)]">{role.backupName ?? "Sin declarar"}</TableCell>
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
          <h2 className="text-sm font-semibold">Recursos ({resources.length})</h2>
          {canManage && isDraft && <LinkResourcesDialog planId={plan.id} options={linkableResources} />}
        </div>
        {resources.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin recursos declarados.</p>
        ) : (
          <>
            <div className="space-y-2 md:hidden">
              {resources.map((resource) => (
                <ResponsiveDataListCard
                  key={resource.id}
                  title={resource.name}
                  description={resource.kind}
                  status={<MetaBadge meta={{ label: `${EMERGENCY_RESOURCE_STATUS_LABELS[resource.status] ?? resource.status}`, variant: resource.status === "operational" ? "success" : resource.status === "out_of_service" ? "danger" : "warning" }} />}
                  actions={canManage ? <EditResourceDialog resource={resource} /> : undefined}
                >
                  <ResponsiveDataListField label="Ubicación" className="col-span-2">{resource.location}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Próxima inspección">{resource.nextInspectionAt ?? "—"}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Vence">{resource.expiresAt ?? "—"}</ResponsiveDataListField>
                </ResponsiveDataListCard>
              ))}
            </div>
            <div className="hidden md:block">
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nombre</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Ubicación</TableHead>
                  <TableHead>Próxima inspección</TableHead>
                  <TableHead>Vence</TableHead>
                  <TableHead>Estado</TableHead>
                  {canManage && <TableHead className="text-right">Acción</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {resources.map((resource) => (
                  <TableRow key={resource.id}>
                    <TableCell className="text-sm font-medium">{resource.name}</TableCell>
                    <TableCell className="text-sm">{resource.kind}</TableCell>
                    <TableCell className="text-sm">{resource.location}</TableCell>
                    <TableCell className="text-sm tabular-nums">{resource.nextInspectionAt ?? "—"}</TableCell>
                    <TableCell className="text-sm tabular-nums">{resource.expiresAt ?? "—"}</TableCell>
                    <TableCell>
                      <MetaBadge meta={{ label: `${EMERGENCY_RESOURCE_STATUS_LABELS[resource.status] ?? resource.status}`, variant: resource.status === "operational" ? "success" : resource.status === "out_of_service" ? "danger" : "warning" }} />
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <EditResourceDialog resource={resource} />
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
            </div>
          </>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Contactos ({contacts.length})</h2>
          {canManage && isDraft && <AddContactDialog planId={plan.id} />}
        </div>
        {contacts.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin contactos registrados.</p>
        ) : (
          <>
            <div className="space-y-2 md:hidden">
              {contacts.map((contact) => (
                <ResponsiveDataListCard
                  key={contact.id}
                  title={contact.name}
                  description={emergencyContactRoleLabel(contact.roleCode) ?? contact.role ?? contact.org}
                  actions={<a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--color-primary-ink)] hover:underline">Llamar {contact.phone}</a>}
                >
                  <ResponsiveDataListField label="Organización">{contact.org}</ResponsiveDataListField>
                  {contact.lastPlanExchangeOn && <ResponsiveDataListField label="Último intercambio del plan">{formatDate(contact.lastPlanExchangeOn)}</ResponsiveDataListField>}
                </ResponsiveDataListCard>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nombre</TableHead>
                    <TableHead>Organización</TableHead>
                    <TableHead>Rol</TableHead>
                    <TableHead>Último intercambio del plan</TableHead>
                    <TableHead>Teléfono</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {contacts.map((contact) => (
                    <TableRow key={contact.id}>
                      <TableCell className="text-sm font-medium">{contact.name}</TableCell>
                      <TableCell className="text-sm">{contact.org}</TableCell>
                      <TableCell className="text-sm">{emergencyContactRoleLabel(contact.roleCode) ?? contact.role ?? "—"}</TableCell>
                      <TableCell className="text-sm tabular-nums">{contact.lastPlanExchangeOn ? formatDate(contact.lastPlanExchangeOn) : "—"}</TableCell>
                      <TableCell className="text-sm tabular-nums">{contact.phone}</TableCell>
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
          <h2 className="text-sm font-semibold">Simulacros ({drills.length})</h2>
          {canExecuteDrill && isApproved && <ScheduleDrillDialog planId={plan.id} scenarioTypes={scenarioTypes} />}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-medium">Simulacros que el programa espera</h3>
          <ProgramSlotList
            rows={drillSlots}
            year={slotYear}
            canRecord={canExecuteDrill}
            emptyHint="Esta faena todavía no tiene casillas del programa; se generan al activarla."
            activationPeriod={activationPeriod}
            onRecord={(input) => recordDrillSlotStatusAction(input)}
          />
        </div>
        {drills.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">
            {isApproved ? "Sin simulacros programados." : "Sólo un plan aprobado puede programar simulacros."}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Escenario</TableHead>
                  <TableHead>Programado</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Resultado</TableHead>
                  <TableHead>Participantes</TableHead>
                  {canExecuteDrill && <TableHead className="text-right">Acción</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {drills.map((drill) => (
                  <TableRow key={drill.id}>
                    <TableCell className="text-sm">{drill.scenarioTypeLabelSnapshot || emergencyScenarioTypeLabel(drill.scenarioType)}</TableCell>
                    <TableCell className="text-sm tabular-nums">{formatDateTime(drill.scheduledFor)}</TableCell>
                    <TableCell>
                      <MetaBadge meta={{ label: `${EMERGENCY_DRILL_STATUS_LABELS[drill.status] ?? drill.status}`, variant: drill.status === "completed" ? "success" : drill.status === "cancelled" ? "outline" : "default" }} />
                    </TableCell>
                    <TableCell>
                      {drill.outcome
                        ? <MetaBadge meta={{ label: `${EMERGENCY_DRILL_OUTCOME_LABELS[drill.outcome] ?? drill.outcome}`, variant: drill.outcome === "satisfactory" ? "success" : "warning" }} />
                        : <span className="text-sm text-[var(--color-text-subtle)]">—</span>}
                    </TableCell>
                    <TableCell className="text-sm tabular-nums">
                      {drill.participantsCount ?? "—"}
                      {drill.simulatesRealEmergency && <span className="block text-xs text-[var(--color-text-subtle)]">Simuló una emergencia real</span>}
                    </TableCell>
                    {canExecuteDrill && (
                      <TableCell className="text-right">
                        {drill.status === "scheduled" && (
                          <div className="flex justify-end gap-2">
                            <CompleteDrillDialog drill={drill} assignees={assignees} workers={eligibleWorkers} openSlots={drillSlots.filter((slot) => slot.status !== "completed")} />
                            <CancelDrillDialog drill={drill} />
                          </div>
                        )}
                        {drill.status === "completed" && (
                          <div className="flex justify-end gap-2">
                            <CancelDrillDialog drill={drill} annul />
                          </div>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  )
}

/* ── Aprobación del plan ──────────────────────────────────────────────────────
 * RIE-12: bloqueo blando. Con todos los escenarios mínimos de Chome el botón
 * aprueba directo; si falta alguno, abre un diálogo que exige escribir por qué
 * no aplican en esta faena (queda en la bitácora de la aprobación).
 */

function ApprovePlanControl({ planId, version, ready, missing }: {
  planId: string
  version: number
  ready: boolean
  missing: MinimumScenarioCoverage[]
}) {
  const [open, setOpen] = React.useState(false)
  const [justification, setJustification] = React.useState("")
  const operation = useOperation()
  function approve(withJustification: string | null) {
    operation.run(
      () => approveEmergencyPlanAction({ planId, expectedVersion: version, missingScenariosJustification: withJustification }),
      () => setOpen(false),
    )
  }
  if (missing.length === 0) {
    return (
      <>
        <Button size="sm" disabled={!ready || operation.pending} onClick={() => approve(null)}>Aprobar plan</Button>
        <OperationMessage operation={operation} />
      </>
    )
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) { setJustification(""); operation.setMessage("") } setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm" disabled={!ready}>Aprobar plan</Button></DialogTrigger>
      <DialogContent>
        <form
          onSubmit={(event) => { event.preventDefault(); approve(justification) }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>Aprobar sin todos los escenarios mínimos</DialogTitle>
            <DialogDescription>
              Faltan: {missing.map((item) => item.label.toLowerCase()).join(", ")}. Puedes volver y declararlos, o aprobar dejando escrito
              por qué no aplican en esta faena.
            </DialogDescription>
          </DialogHeader>
          <Field
            label="No aplica en esta faena porque…"
            required
            hint={`Mínimo ${MISSING_SCENARIOS_JUSTIFICATION_MIN} caracteres. Queda registrado con la aprobación.`}
            error={operation.fieldError("missingScenariosJustification")}
          >
            <Textarea value={justification} onChange={(event) => setJustification(event.target.value)} rows={4} maxLength={2000} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter>
            <Button type="submit" disabled={operation.pending || justification.trim().length < MISSING_SCENARIOS_JUSTIFICATION_MIN}>Aprobar plan</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Escenarios mínimos de Chome (RIE-12) ─────────────────────────────────── */

function MinimumScenariosCard({ coverage, justification, isDraft }: {
  coverage: MinimumScenarioCoverage[]
  justification: string | null
  isDraft: boolean
}) {
  const missing = coverage.filter((item) => !item.covered)
  return (
    <section aria-labelledby="minimum-scenarios-title" className="space-y-2">
      <h2 id="minimum-scenarios-title" className="text-sm font-semibold">
        Escenarios mínimos de Chome ({coverage.length - missing.length} de {coverage.length})
      </h2>
      <ul className="grid gap-1 sm:grid-cols-2">
        {coverage.map((item) => (
          <li key={item.code} className="flex items-center gap-2 text-sm">
            <MetaBadge meta={{ label: item.covered ? "Cubierto" : "Falta", variant: item.covered ? "success" : "warning" }} />
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
      {isDraft && missing.length > 0 && (
        <p className="text-xs text-[var(--color-text-muted)]">
          Si falta alguno, al aprobar se pide escribir por qué no aplica en la faena. Confirma con Prevención cuáles aplican.
        </p>
      )}
      {!isDraft && justification && (
        <Callout tone="info">
          <span className="font-medium">Aprobado sin todos los escenarios mínimos.</span> No aplica en esta faena porque: {justification}
        </Callout>
      )}
    </section>
  )
}

/* ── Difusión del plan (RIE-13) ───────────────────────────────────────────── */

function DiffusionSection({ plan, canManage }: { plan: PlanInfo; canManage: boolean }) {
  const evidenceName = plan.diffusionEvidencePath?.split("/").pop()
  return (
    <section aria-labelledby="plan-diffusion-title" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="plan-diffusion-title" className="text-sm font-semibold">Difusión del plan</h2>
        {canManage && <PlanDiffusionDialog planId={plan.id} current={plan} />}
      </div>
      {plan.diffusedOn ? (
        <p className="text-sm text-[var(--color-text-muted)]">
          Difundido el {formatDate(plan.diffusedOn)} · {planDiffusionMediumLabel(plan.diffusionMedium) ?? "medio no indicado"}
          {evidenceName && (
            <> · <a href={`/api/prevencion/emergencias/difusion/${evidenceName}`} className="text-[var(--color-primary-ink)] underline-offset-4 hover:underline">Ver respaldo</a></>
          )}
        </p>
      ) : (
        <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">
          El plan todavía no se difunde a las personas trabajadoras. Registra la fecha, el medio y el respaldo (lista de asistencia, correo o foto del panel).
        </p>
      )}
    </section>
  )
}

function PlanDiffusionDialog({ planId, current }: { planId: string; current: PlanInfo }) {
  const [open, setOpen] = React.useState(false)
  const [diffusedOn, setDiffusedOn] = React.useState("")
  const [medium, setMedium] = React.useState<PlanDiffusionMedium | "">("")
  const [evidencePath, setEvidencePath] = React.useState("")
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!diffusedOn) { operation.setMessage("Indica cuándo se difundió el plan.", "error"); return }
    if (!medium) { operation.setMessage("Elige el medio de difusión.", "error"); return }
    if (!evidencePath) { operation.setMessage("Adjunta el respaldo de la difusión.", "error"); return }
    operation.run(
      () => recordEmergencyPlanDiffusionAction({ planId, diffusedOn, medium, evidencePath }),
      () => setOpen(false),
    )
  }
  return (
    <Dialog open={open} onOpenChange={(value) => {
      if (value) {
        setDiffusedOn(current.diffusedOn ?? "")
        setMedium((PLAN_DIFFUSION_MEDIA as readonly string[]).includes(current.diffusionMedium ?? "") ? current.diffusionMedium as PlanDiffusionMedium : "")
        setEvidencePath("")
        operation.setMessage("")
      }
      setOpen(value)
    }}>
      <DialogTrigger asChild><Button size="sm" variant="secondary">{current.diffusedOn ? "Actualizar difusión" : "Registrar difusión"}</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Registrar difusión del plan</DialogTitle>
            <DialogDescription>Deja constancia de cuándo y cómo se informó el plan a las personas trabajadoras.</DialogDescription>
          </DialogHeader>
          <Field label="Fecha de difusión" required error={operation.fieldError("diffusedOn")}>
            <DatePicker value={diffusedOn} onChange={setDiffusedOn} max={todayInChile()} />
          </Field>
          <Field label="Medio" required error={operation.fieldError("medium")}>
            <Select value={medium} onValueChange={(value) => setMedium(value as PlanDiffusionMedium)}>
              <SelectTrigger><SelectValue placeholder="Elige el medio" /></SelectTrigger>
              <SelectContent>{PLAN_DIFFUSION_MEDIA.map((item) => <SelectItem key={item} value={item}>{PLAN_DIFFUSION_MEDIUM_LABELS[item]}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <EvidenceField
            label="Respaldo"
            helper="Lista de asistencia, correo o foto del panel (PDF o imagen)."
            uploadUrl="/api/prevencion/emergencias/difusion"
            value={evidencePath}
            onChange={setEvidencePath}
            disabled={operation.pending}
          />
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Guardar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Alta de escenario ────────────────────────────────────────────────────── */

function AddScenarioDialog({ planId, scenarioTypes, riskOptions }: { planId: string; scenarioTypes: ScenarioTypeOption[]; riskOptions: RiskOption[] }) {
  const [open, setOpen] = React.useState(false)
  const [type, setType] = React.useState("")
  const [riskEntryId, setRiskEntryId] = React.useState("")
  const [vep, setVep] = React.useState("_none")
  const operation = useOperation()
  // RIE-12: con un riesgo de la MIPER con P y C, el VEP sale de ahí (P × C) y no se teclea.
  const risk = riskOptions.find((option) => option.id === riskEntryId)
  const derivedVep = risk?.vep ?? null
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const description = String(form.get("description") ?? "").trim()
    operation.run(() => addEmergencyScenarioAction({
      planId,
      type: form.get("type"),
      title: form.get("title"),
      description: description || null,
      responseProcedure: form.get("responseProcedure"),
      riskEntryId: riskEntryId || null,
      vep: derivedVep ?? (vep === "_none" ? null : Number(vep)),
    }), () => setOpen(false))
  }
  // El diálogo sigue montado tras guardar: parte de cero al abrir.
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) { setType(""); setRiskEntryId(""); setVep("_none") } setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm">Agregar escenario</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Agregar escenario</DialogTitle>
            <DialogDescription>Cada escenario declara su propio procedimiento de respuesta.</DialogDescription>
          </DialogHeader>
          <Field label="Tipo">
            <Select value={type} onValueChange={setType}><SelectTrigger><SelectValue placeholder="Selecciona un tipo" /></SelectTrigger><SelectContent>{scenarioTypes.filter((item) => item.isActive).map((item) => <SelectItem key={item.code} value={item.code}>{item.label}</SelectItem>)}</SelectContent></Select><input type="hidden" name="type" value={type} />
          </Field>
          <Field label="Título"><Input name="title" required minLength={3} maxLength={200} /></Field>
          <Field label="Descripción" hint="Opcional."><Textarea name="description" maxLength={3000} /></Field>
          <Field label="Procedimiento de respuesta" hint="Mínimo 10 caracteres.">
            <Textarea name="responseProcedure" required minLength={10} maxLength={10_000} />
          </Field>
          <Field label="Riesgo de la MIPER que origina el escenario" hint="Opcional. Debe ser un riesgo de la MIPER vigente de la faena.">
            <Combobox
              options={riskOptions.map((option) => ({ value: option.id, label: option.label }))}
              value={riskEntryId}
              onChange={setRiskEntryId}
              placeholder={riskOptions.length > 0 ? "Buscar riesgo" : "La faena no tiene MIPER vigente"}
              clearLabel="Sin riesgo vinculado"
              disabled={riskOptions.length === 0}
            />
          </Field>
          <Field label="VEP (probabilidad × consecuencia)" hint={derivedVep ? "Calculado desde el riesgo de la MIPER." : "Opcional: 1, 2, 4, 8 o 16."}>
            {derivedVep
              ? <p className="text-sm font-medium tabular-nums">{derivedVep}</p>
              : (
                <Select value={vep} onValueChange={setVep}>
                  <SelectTrigger><SelectValue placeholder="Sin valorar" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_none">Sin valorar</SelectItem>
                    {[1, 2, 4, 8, 16].map((value) => <SelectItem key={value} value={String(value)}>{value}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Agregar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Alta de rol de organigrama ───────────────────────────────────────────── */

function AddRoleDialog({ planId, eligibleWorkers }: { planId: string; eligibleWorkers: WorkerOption[] }) {
  const [open, setOpen] = React.useState(false)
  const [assigneeWorkerId, setAssigneeWorkerId] = React.useState(eligibleWorkers[0]?.id ?? "")
  const [backupWorkerId, setBackupWorkerId] = React.useState("_none")
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const backupWorkerId = String(form.get("backupWorkerId") ?? "").trim()
    operation.run(() => addEmergencyRoleAction({
      planId,
      roleName: form.get("roleName"),
      assigneeWorkerId: form.get("assigneeWorkerId"),
      backupWorkerId: backupWorkerId || null,
    }), () => setOpen(false))
  }
  // El diálogo sigue montado tras guardar: parte de cero al abrir.
  return (
    <Dialog open={open} onOpenChange={(value) => {
      if (value) {
        setAssigneeWorkerId(eligibleWorkers[0]?.id ?? "")
        setBackupWorkerId("_none")
      }
      setOpen(value)
    }}>
      <DialogTrigger asChild><Button size="sm">Agregar rol</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Agregar rol del organigrama</DialogTitle>
            <DialogDescription>Titular y reemplazo deben pertenecer a la faena del plan.</DialogDescription>
          </DialogHeader>
          <Field label="Rol" hint="Ej: Jefe de emergencia, Encargado de evacuación.">
            <Input name="roleName" required minLength={2} maxLength={120} />
          </Field>
          <Field label="Titular">
            <Select value={assigneeWorkerId} onValueChange={setAssigneeWorkerId}><SelectTrigger><SelectValue placeholder="Selecciona titular" /></SelectTrigger><SelectContent>{eligibleWorkers.map((worker) => <SelectItem key={worker.id} value={worker.id}>{worker.name}{worker.position ? ` · ${worker.position}` : ""}</SelectItem>)}</SelectContent></Select><input type="hidden" name="assigneeWorkerId" value={assigneeWorkerId} />
          </Field>
          <Field label="Reemplazo" hint="Opcional.">
            <Select value={backupWorkerId} onValueChange={setBackupWorkerId}><SelectTrigger><SelectValue placeholder="Sin declarar" /></SelectTrigger><SelectContent><SelectItem value="_none">Sin declarar</SelectItem>{eligibleWorkers.map((worker) => <SelectItem key={worker.id} value={worker.id}>{worker.name}{worker.position ? ` · ${worker.position}` : ""}</SelectItem>)}</SelectContent></Select><input type="hidden" name="backupWorkerId" value={backupWorkerId === "_none" ? "" : backupWorkerId} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Agregar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Alta de recurso ──────────────────────────────────────────────────────── */

/**
 * Declara en el plan recursos que YA existen en el inventario de la faena.
 *
 * Antes esto era un alta: el plan creaba el extintor. Eso ataba la realidad
 * física al estado de un documento —con el plan aprobado no se podía registrar
 * un equipo nuevo— y ponía el padrón dentro de Prevención, que sólo lo consume.
 * El inventario se carga en Admin → Inventario de faena; acá se elige.
 */
function LinkResourcesDialog({ planId, options }: {
  planId: string
  options: { id: string; name: string; kind: string; location: string }[]
}) {
  const [open, setOpen] = React.useState(false)
  const [selected, setSelected] = React.useState<string[]>([])
  const operation = useOperation()
  function toggle(id: string) {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (!next) setSelected([]) }}>
      <DialogTrigger asChild><Button size="sm">Declarar recursos</Button></DialogTrigger>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            operation.run(
              () => linkResourcesToPlanAction({ planId, resourceIds: selected }),
              () => { setOpen(false); setSelected([]) },
            )
          }}
        >
          <DialogHeader>
            <DialogTitle>Declarar recursos del inventario</DialogTitle>
            <DialogDescription>
              Los equipos instalados en la faena se cargan en Administración → Inventario de faena. Acá se declara
              cuáles cubre este plan de emergencias.
            </DialogDescription>
          </DialogHeader>
          {options.length === 0 ? (
            <p className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-xs">
              No queda ningún recurso de esta faena sin declarar. Si falta un equipo, cárgalo primero en
              Administración → Inventario de faena.
            </p>
          ) : (
            <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-[var(--color-border)] p-2">
              {options.map((option) => (
                <label key={option.id} className="flex items-start gap-2 rounded p-1.5 text-sm hover:bg-[var(--color-surface-2)]">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={selected.includes(option.id)}
                    onChange={() => toggle(option.id)}
                  />
                  <span>
                    <span className="block font-medium">{option.name}</span>
                    <span className="text-xs text-[var(--color-text-subtle)]">{option.kind} · {option.location}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
          <OperationMessage operation={operation} />
          <DialogFooter>
            <Button type="submit" disabled={operation.pending || selected.length === 0}>
              Declarar {selected.length > 0 ? `(${selected.length})` : ""}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
/* ── Mantención y baja de un recurso ──────────────────────────────────────────
 * El equipo pertenece a la faena, no al documento: se mantiene aunque el plan
 * esté aprobado o archivado. Actualizar las fechas es lo que apaga el aviso de
 * vencimiento en la bandeja de Prevención; darlo de baja lo saca del control de
 * inspecciones y lo deja contado como fuera de servicio.
 */

const RESOURCE_STATUSES = Object.keys(EMERGENCY_RESOURCE_STATUS_LABELS)

function EditResourceDialog({ resource }: { resource: ResourceInfo }) {
  const [open, setOpen] = React.useState(false)
  const [status, setStatus] = React.useState(resource.status)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const optional = (key: string) => String(form.get(key) ?? "").trim() || null
    operation.run(() => updateEmergencyResourceAction({
      resourceId: resource.id,
      name: form.get("name"),
      kind: form.get("kind"),
      location: form.get("location"),
      serialNumber: optional("serialNumber"),
      lastInspectedAt: optional("lastInspectedAt"),
      nextInspectionAt: optional("nextInspectionAt"),
      expiresAt: optional("expiresAt"),
      status,
    }), () => setOpen(false))
  }
  // Al abrir se parte del estado guardado, no de una edición abandonada.
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) setStatus(resource.status); setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm" variant="ghost">Editar</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="max-h-[75vh] space-y-4 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar {resource.name}</DialogTitle>
            <DialogDescription>
              Registra la recarga, la inspección o la baja del equipo. Actualizar las fechas retira el aviso de vencimiento.
            </DialogDescription>
          </DialogHeader>
          <Field label="Nombre"><Input name="name" required minLength={2} maxLength={200} defaultValue={resource.name} /></Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Tipo"><Input name="kind" required minLength={2} maxLength={120} defaultValue={resource.kind} /></Field>
            <Field label="Ubicación"><Input name="location" required minLength={2} maxLength={300} defaultValue={resource.location} /></Field>
          </div>
          <Field label="Número de serie" hint="Opcional."><Input name="serialNumber" maxLength={120} defaultValue={resource.serialNumber ?? ""} /></Field>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Última inspección" hint="Opcional."><DatePicker name="lastInspectedAt" defaultValue={resource.lastInspectedAt ?? ""} /></Field>
            <Field label="Próxima inspección" hint="Opcional."><DatePicker name="nextInspectionAt" defaultValue={resource.nextInspectionAt ?? ""} /></Field>
            <Field label="Vencimiento" hint="Carga o caducidad."><DatePicker name="expiresAt" defaultValue={resource.expiresAt ?? ""} /></Field>
          </div>
          <Field label="Estado" hint="Fuera de servicio da de baja el equipo.">
            <Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{RESOURCE_STATUSES.map((value) => <SelectItem key={value} value={value}>{EMERGENCY_RESOURCE_STATUS_LABELS[value]}</SelectItem>)}</SelectContent></Select>
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Guardar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Acreditación PDTP de los simulacros ──────────────────────────────────────
 * `pdtpActivityNumbers` del plan no tenía escritor: `completeEmergencyDrill` lo
 * leía, encontraba vacío y salía sin acreditar, así que ningún simulacro cerró
 * jamás la N°84 del programa anual. Mismo cableado y mismo formulario que el
 * catálogo de inspecciones (EMERGENCIAS-05).
 */

function PdtpActivitiesDialog({ planId, code, version, current, options }: {
  planId: string
  code: string
  version: number
  current: string[]
  options: PdtpActivityPickerOption[]
}) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  const [selected, setSelected] = React.useState(current)
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    operation.run(
      () => setEmergencyPlanPdtpActivitiesAction({ planId, expectedVersion: version, pdtpActivityNumbers: [], catalogActivityIds: selected }),
      () => setOpen(false),
    )
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) setSelected(current) }}>
      <DialogTrigger asChild><Button type="button" size="sm" variant="secondary">Editar acreditación general</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Acreditación PDTP · {code}</DialogTitle>
            <DialogDescription>
              Actividades corporativas que acredita cada simulacro completado de este plan.
            </DialogDescription>
          </DialogHeader>
          <PdtpActivityPicker multiple label="Actividades que acredita" options={options} value={selected} onChange={setSelected} />
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Guardar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Archivo del plan ─────────────────────────────────────────────────────────
 * Sólo un plan no archivado por faena: archivar el vigente es lo que habilita
 * emitir el siguiente, y también la vía para cambiar un plan ya aprobado.
 */

function ArchivePlanDialog({ planId, code, version }: { planId: string; code: string; version: number }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => archiveEmergencyPlanAction({
      planId,
      expectedVersion: version,
      reason: form.get("reason"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost">Archivar plan</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Archivar {code}</DialogTitle>
            <DialogDescription>
              El plan deja de estar vigente y la faena queda libre para emitir el siguiente. El inventario de equipos se conserva.
            </DialogDescription>
          </DialogHeader>
          <Field label="Motivo" htmlFor="archive-plan-reason" hint="Mínimo 10 caracteres.">
            <Textarea id="archive-plan-reason" name="reason" required minLength={10} maxLength={1000} rows={3} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Archivar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Alta de contacto ─────────────────────────────────────────────────────── */

function AddContactDialog({ planId }: { planId: string }) {
  const [open, setOpen] = React.useState(false)
  const [roleCode, setRoleCode] = React.useState("_none")
  const [lastExchange, setLastExchange] = React.useState("")
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const role = String(form.get("role") ?? "").trim()
    operation.run(() => addEmergencyContactAction({
      planId,
      name: form.get("name"),
      org: form.get("org"),
      role: role || null,
      roleCode: roleCode === "_none" ? null : roleCode,
      lastPlanExchangeOn: lastExchange || null,
      phone: form.get("phone"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) { setRoleCode("_none"); setLastExchange("") } setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm">Agregar contacto</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Agregar contacto</DialogTitle>
            <DialogDescription>Internos, mandante, mutualidad o autoridades.</DialogDescription>
          </DialogHeader>
          <Field label="Nombre"><Input name="name" required minLength={2} maxLength={200} /></Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Organización"><Input name="org" required minLength={2} maxLength={200} /></Field>
            <Field label="Cargo" hint="Opcional."><Input name="role" maxLength={120} /></Field>
          </div>
          <Field label="Rol en la emergencia" hint="Opcional. Con el mandante, coordina el intercambio de planes (art. 20 DS 44).">
            <Select value={roleCode} onValueChange={setRoleCode}>
              <SelectTrigger><SelectValue placeholder="Sin tipificar" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="_none">Sin tipificar</SelectItem>
                {EMERGENCY_CONTACT_ROLE_CODES.map((code) => <SelectItem key={code} value={code}>{EMERGENCY_CONTACT_ROLE_LABELS[code]}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Último intercambio del plan" hint="Opcional: cuándo se compartió el plan con este contacto." error={operation.fieldError("lastPlanExchangeOn")}>
            <DatePicker value={lastExchange} onChange={setLastExchange} max={todayInChile()} />
          </Field>
          <Field label="Teléfono"><Input name="phone" required minLength={3} maxLength={60} /></Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Agregar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Programación de simulacro ────────────────────────────────────────────── */

function ScheduleDrillDialog({ planId, scenarioTypes }: { planId: string; scenarioTypes: ScenarioTypeOption[] }) {
  const [open, setOpen] = React.useState(false)
  const [scheduledFor, setScheduledFor] = React.useState("")
  const [scenarioType, setScenarioType] = React.useState("")
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // El `DateTimePicker` no es un input nativo `required`: sin esta guarda un
    // valor vacío llegaba a `new Date("")` y `toISOString()` lanzaba.
    if (!scheduledFor) { operation.setMessage("Indica la fecha y hora del simulacro.", "error"); return }
    operation.run(() => scheduleEmergencyDrillAction({
      planId,
      scenarioType,
      scheduledFor: new Date(scheduledFor).toISOString(),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) { setScheduledFor(toLocalInputValue(new Date())); setScenarioType(""); operation.setMessage("") } setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm">Programar simulacro</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Programar simulacro</DialogTitle>
            <DialogDescription>Sólo un plan aprobado puede programar simulacros.</DialogDescription>
          </DialogHeader>
          <Field label="Escenario" error={operation.fieldError("scenarioType")}>
            <Select value={scenarioType} onValueChange={setScenarioType}><SelectTrigger><SelectValue placeholder="Selecciona un tipo" /></SelectTrigger><SelectContent>{scenarioTypes.map((item) => <SelectItem key={item.code} value={item.code}>{item.label}{item.isActive ? "" : " · inactivo"}</SelectItem>)}</SelectContent></Select>
          </Field>
          <Field label="Fecha y hora" required error={operation.fieldError("scheduledFor")}>
            <DateTimePicker value={scheduledFor} onChange={setScheduledFor} error={Boolean(operation.fieldError("scheduledFor"))} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Programar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Cierre de simulacro ──────────────────────────────────────────────────── */

const MONTH_LABELS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
]

function CompleteDrillDialog({ drill, assignees, workers, openSlots }: {
  drill: DrillInfo
  assignees: { id: string; name: string }[]
  /** Dotación de la faena, para nombrar a las personas participantes. */
  workers: WorkerOption[]
  /** Las casillas del programa que este simulacro podría llenar. */
  openSlots: ProgramSlotRow[]
}) {
  const [open, setOpen] = React.useState(false)
  const [slotId, setSlotId] = React.useState("_none")
  const [executedAt, setExecutedAt] = React.useState("")
  const [files, setFiles] = React.useState<File[]>([])
  const [outcome, setOutcome] = React.useState<"" | "satisfactory" | "needs_improvement">("")
  const [responsibleUserId, setResponsibleUserId] = React.useState("_none")
  // RIE-14: quiénes participaron (dotación por id, externos por nombre), cuántos y si simuló una emergencia real.
  const [participantIds, setParticipantIds] = React.useState<string[]>([])
  const [externalNames, setExternalNames] = React.useState<string[]>([])
  const [externalDraft, setExternalDraft] = React.useState("")
  const [declaredCount, setDeclaredCount] = React.useState("")
  const [simulatesRealEmergency, setSimulatesRealEmergency] = React.useState(false)
  const operation = useOperation()
  const namedCount = participantIds.length + externalNames.length
  /* El gate era el checklist de dotación; pasó a ser el acta. La cuenta local
   * incluye los archivos elegidos, que se suben antes de cerrar. */
  const readiness = React.useMemo(() => assessDrillCompletion({
    activeEvidenceCount: drill.activeEvidenceCount + files.length,
    evacuationSeconds: null,
    outcome: outcome || null,
  }), [drill.activeEvidenceCount, files, outcome])
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!executedAt) { operation.setMessage("Indica cuándo se realizó el simulacro.", "error"); return }
    const form = new FormData(event.currentTarget)
    const durationMinutes = String(form.get("durationMinutes") ?? "").trim()
    const evacuationSeconds = String(form.get("evacuationSeconds") ?? "").trim()
    const observations = String(form.get("observations") ?? "").trim()
    const responsibleUserId = String(form.get("responsibleUserId") ?? "").trim()
    const targetDate = String(form.get("targetDate") ?? "").trim()
    operation.run(async () => {
      /* La evidencia se sube antes de cerrar: el servicio exige al menos una
       * activa, y subirla después dejaría el simulacro cerrado sin acta. */
      for (const file of files) {
        const upload = new FormData()
        upload.set("drillId", drill.id)
        upload.set("file", file)
        const response = await fetch("/api/prevencion/emergencias/simulacros/evidencia", { method: "POST", body: upload })
        if (!response.ok) {
          const payload = await response.json().catch(() => ({})) as { error?: string }
          return { ok: false as const, message: payload.error ?? "No se pudo subir una evidencia." }
        }
      }
      return completeEmergencyDrillAction({
        drillId: drill.id,
        expectedVersion: drill.version,
        slotId: slotId === "_none" ? null : slotId,
        executedAt: new Date(executedAt).toISOString(),
        durationMinutes: durationMinutes ? Number(durationMinutes) : null,
        evacuationSeconds: evacuationSeconds ? Number(evacuationSeconds) : null,
        observations: observations || null,
        outcome: outcome || null,
        responsibleUserId: responsibleUserId || null,
        targetDate: targetDate || null,
        participants: [
          ...participantIds.map((workerId) => ({ workerId })),
          ...externalNames.map((name) => ({ workerId: null, name })),
        ],
        participantsCount: declaredCount ? Number(declaredCount) : null,
        simulatesRealEmergency,
      })
    }, () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={(value) => {
      if (value) {
        setExecutedAt(toLocalInputValue(new Date()))
        setParticipantIds([]); setExternalNames([]); setExternalDraft(""); setDeclaredCount(""); setSimulatesRealEmergency(false)
        operation.setMessage("")
      }
      setOpen(value)
    }}>
      <DialogTrigger asChild><Button size="sm" variant="secondary">Completar</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="max-h-[75vh] space-y-4 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Completar simulacro</DialogTitle>
            <DialogDescription>Un resultado &ldquo;requiere mejora&rdquo; deriva una acción CAPA con responsable y plazo.</DialogDescription>
          </DialogHeader>

          {readiness.blockers.length > 0 && (
            <p className="text-sm text-[var(--color-warning-ink)]">{readiness.blockers.join(" ")}</p>
          )}

          {/* Acotado entre la fecha programada y ahora, que es lo mismo que
              valida el servicio: no ofrecer una fecha que va a rechazar. */}
          <Field label="Realizado el" required hint="Entre la fecha programada y ahora." error={operation.fieldError("executedAt")}>
            <DateTimePicker
              value={executedAt}
              min={toLocalInputValue(new Date(drill.scheduledFor))}
              max={toLocalInputValue(new Date())}
              onChange={setExecutedAt}
              error={Boolean(operation.fieldError("executedAt"))}
            />
          </Field>

          <Field
            label="Evidencia"
            required={drill.activeEvidenceCount === 0}
            hint="Acta, registro fotográfico o informe del simulacro. Máximo 25 MB por archivo."
          >
            <FileInput
              multiple
              accept=".pdf,.docx,.xls,.xlsx,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/jpeg,image/png"
              onFilesChange={setFiles}
              disabled={operation.pending}
            />
          </Field>
          {drill.activeEvidenceCount > 0 && (
            <p className="text-xs text-[var(--color-text-subtle)]">
              Este simulacro ya tiene {drill.activeEvidenceCount} evidencia(s) adjunta(s).
            </p>
          )}

          {/* Sin casilla el simulacro se registra igual: un extraordinario —el
              que se corre después de un incidente— no llena ninguna y no
              cuenta en el denominador del programa. */}
          <Field label="Casilla del programa" hint="Opcional: deja «Ninguna» si es un simulacro extraordinario.">
            <Select value={slotId} onValueChange={setSlotId}>
              <SelectTrigger><SelectValue placeholder="Ninguna" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="_none">Ninguna (simulacro extraordinario)</SelectItem>
                {openSlots.map((slot) => (
                  <SelectItem key={slot.id} value={slot.id}>
                    {MONTH_LABELS[slot.scheduledMonth - 1]} · semana {slot.scheduledWeek}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Duración (min)" hint="Opcional." error={operation.fieldError("durationMinutes")}><Input name="durationMinutes" type="number" min={1} /></Field>
            <Field label="Tiempo de evacuación (s)" hint="Opcional." error={operation.fieldError("evacuationSeconds")}><Input name="evacuationSeconds" type="number" min={1} /></Field>
          </div>

          <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
            <p className="text-sm font-medium">Personas participantes</p>
            <Field label="Agregar persona de la dotación" hint="Opcional.">
              <Combobox
                options={workers.filter((worker) => !participantIds.includes(worker.id)).map((worker) => ({ value: worker.id, label: worker.name, hint: worker.position ?? undefined }))}
                value=""
                onChange={(id) => { if (id) setParticipantIds((current) => [...current, id]) }}
                placeholder="Buscar persona"
                disabled={workers.length === 0}
              />
            </Field>
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label="Agregar participante externo" hint="Por nombre: mandante, bomberos u otras personas.">
                  <Input value={externalDraft} onChange={(event) => setExternalDraft(event.target.value)} maxLength={200} />
                </Field>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={externalDraft.trim().length < 2}
                onClick={() => { setExternalNames((current) => [...current, externalDraft.trim()]); setExternalDraft("") }}
              >
                Agregar
              </Button>
            </div>
            {namedCount > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="Participantes agregados">
                {participantIds.map((id) => (
                  <li key={id}>
                    <button
                      type="button"
                      onClick={() => setParticipantIds((current) => current.filter((item) => item !== id))}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[var(--color-border)] px-3 text-xs hover:bg-[var(--color-surface-2)] sm:min-h-0 sm:py-1"
                      aria-label={`Quitar a ${workers.find((worker) => worker.id === id)?.name ?? "la persona"}`}
                    >
                      {workers.find((worker) => worker.id === id)?.name ?? id} ×
                    </button>
                  </li>
                ))}
                {externalNames.map((name, index) => (
                  <li key={`${name}-${index}`}>
                    <button
                      type="button"
                      onClick={() => setExternalNames((current) => current.filter((_, position) => position !== index))}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full border border-[var(--color-border)] px-3 text-xs hover:bg-[var(--color-surface-2)] sm:min-h-0 sm:py-1"
                      aria-label={`Quitar a ${name}`}
                    >
                      {name} (externo) ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Field label="Cantidad de participantes" hint={namedCount > 0 ? `Mínimo ${namedCount}, las personas nombradas. Súmale quienes no nombraste.` : "Opcional: si no nombras a las personas, indica cuántas fueron."} error={operation.fieldError("participantsCount")}>
              <Input type="number" min={Math.max(1, namedCount)} value={declaredCount} onChange={(event) => setDeclaredCount(event.target.value)} />
            </Field>
            <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-0">
              <input type="checkbox" checked={simulatesRealEmergency} onChange={(event) => setSimulatesRealEmergency(event.target.checked)} />
              Simuló una emergencia real (art. 19 DS 44)
            </label>
          </div>

          <Field label="Resultado" error={operation.fieldError("outcome")}>
            <Select value={outcome || "_none"} onValueChange={(v) => setOutcome(v === "_none" ? "" : v as "satisfactory" | "needs_improvement")}><SelectTrigger><SelectValue placeholder="Selecciona un resultado" /></SelectTrigger><SelectContent><SelectItem value="_none" className="hidden">Selecciona un resultado</SelectItem><SelectItem value="satisfactory">Satisfactorio</SelectItem><SelectItem value="needs_improvement">Requiere mejora</SelectItem></SelectContent></Select>
          </Field>

          <Field label="Observaciones" hint="Opcional." error={operation.fieldError("observations")}><Textarea name="observations" maxLength={5000} /></Field>

          {outcome === "needs_improvement" && (
            <div className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
              <p className="text-sm font-medium">Acción correctiva derivada a CAPA</p>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Responsable" hint="Opcional.">
                  <Select value={responsibleUserId} onValueChange={setResponsibleUserId}><SelectTrigger><SelectValue placeholder="Sin asignar" /></SelectTrigger><SelectContent><SelectItem value="_none">Sin asignar</SelectItem>{assignees.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="responsibleUserId" value={responsibleUserId === "_none" ? "" : responsibleUserId} />
                </Field>
                <Field label="Plazo" required error={operation.fieldError("targetDate")}><DatePicker name="targetDate" /></Field>
              </div>
            </div>
          )}

          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || !readiness.ready}>Completar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Cancelación de simulacro ─────────────────────────────────────────────────
 * Reprogramar es cancelar con motivo y volver a programar: mover la fecha en su
 * lugar borraría que el simulacro anterior no se realizó.
 */

function CancelDrillDialog({ drill, annul = false }: { drill: DrillInfo; annul?: boolean }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => cancelEmergencyDrillAction({
      drillId: drill.id,
      expectedVersion: drill.version,
      reason: form.get("reason"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost">{annul ? "Anular" : "Cancelar"}</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{annul ? "Anular simulacro realizado" : "Cancelar simulacro"}</DialogTitle>
            <DialogDescription>
              {annul
                ? "Úsalo si el simulacro se registró por error. Queda anulado con su motivo, no se borra; su casilla vuelve a pendiente y deja de acreditar la N°84 del programa."
                : "El simulacro queda cancelado con su motivo, no se borra. Para reprogramarlo, cancélalo y programa uno nuevo."}
            </DialogDescription>
          </DialogHeader>
          <Field label="Motivo" htmlFor="cancel-drill-reason" hint="Mínimo 10 caracteres.">
            <Textarea id="cancel-drill-reason" name="reason" required minLength={10} maxLength={1000} rows={3} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>{annul ? "Anular simulacro" : "Cancelar simulacro"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
