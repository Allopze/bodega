"use client"

import * as React from "react"
import { AckLinkActions } from "./ack-link-actions"
import { ControlsBatchDialog } from "./controls-batch-dialog"
import { MetaBadge } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { PreventionTerm } from "@/components/prevention/prevention-term"
import { DatePicker } from "@/components/ui/date-picker"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  closeWorkDescription,
  ENERGY_SOURCE_LABELS,
  PERMIT_CREW_ROLE_LABELS,
  PERMIT_TRANSITIONS,
  RESIDUAL_RISK_LABELS,
  PERMIT_CATEGORY_LABELS,
  permitStatusMeta,
  applyExtensionReasonPreset,
  PERMIT_EXTENSION_REASON_PRESETS,
  permitTransitionReasonRule,
  stopWorkDescription,
  SUSPENDED_RESUMED_BY_PREVENTION,
  type CrewCompetenceRow,
  type PermitCategory,
} from "@/lib/prevention/permits"
import { cn, formatDate, formatDateTime } from "@/lib/utils"
import {
  acknowledgePermitCrewAction,
  addPermitIsolationAction,
  addPermitMeasurementAction,
  applyPermitIsolationAction,
  extendWorkPermitAction,
  removePermitIsolationAction,
  saveJsaStepsAction,
  transitionWorkPermitAction,
  verifyPermitControlAction,
} from "../actions"
import { Field } from "@/components/ui/field"
import { useOperation } from "@/lib/hooks/use-operation"
import { linesToArray, toLocalInputValue } from "@/lib/utils"
import { nanoid } from "@/lib/id"

interface PermitInfo {
  id: string
  code: string
  status: string
  taskDescription: string
  location: string
  riskEntryId: string | null
  plannedStartAt: string
  plannedEndAt: string
  extendedUntilAt: string | null
  extensionReason: string | null
  rejectionReason: string | null
  suspensionReason: string | null
  closureSummary: string | null
  cancellationReason: string | null
  requestedByUserId: string
  version: number
}

interface ControlItem {
  id: string
  description: string
  isMandatory: boolean
  verified: boolean
  notApplicableReason: string | null
}

interface IsolationItem {
  id: string
  energySource: string
  equipmentTag: string
  isolationMethod: string
  lockTagId: string
  appliedAt: string | null
  verifiedZeroEnergy: boolean
  removedAt: string | null
}

interface MeasurementItem {
  id: string
  parameter: string
  value: string
  unit: string
  acceptableMin: string | null
  acceptableMax: string | null
  withinRange: boolean
  equipmentTag: string
  takenAt: string
}

interface JsaStepItem {
  stepOrder: number
  stepDescription: string
  hazards: string[]
  controls: string[]
  residualRisk: string
}

interface CrewItem {
  id: string
  workerId: string
  workerName: string
  role: string
  acknowledgedAt: string | null
  crewUserId: string | null
  /** PER-002: enlace de acuse sin cuenta; null si la persona sí tiene cuenta. */
  ackLink?: string | null
  /** PREV-M06: el enlace vence; ISO del instante de vencimiento. */
  ackLinkExpiresAt?: string | null
}

/** Peligros de la MIPER y PTS vinculados al permiso (CTL-14). */
interface PermitLinksInfo {
  risks: { id: string; hazard: string; levelLabel: string | null; isPrimary: boolean }[]
  pts: { id: string; title: string; internalCode: string | null } | null
}

interface Readiness {
  allowed: boolean
  blockers: { kind: string; detail: string }[]
}

interface Props {
  permit: PermitInfo
  typeName: string
  typeCode: string
  /** Categoría del tipo: `izaje` monta el plan de izaje. */
  category: string
  links: PermitLinksInfo
  /** Competencia por integrante (CTL-17): advertencia, no bloqueo. */
  competence: CrewCompetenceRow[]
  /** Sección «Plan de izaje» (Server Component de 3-A), sólo en categoría `izaje`. */
  liftingSection?: React.ReactNode
  requiresIsolation: boolean
  requiresMeasurement: boolean
  requiresJsa: boolean
  maxDurationHours: number
  worksiteName: string
  supervisorName: string
  requesterName: string
  controls: ControlItem[]
  isolations: IsolationItem[]
  measurements: MeasurementItem[]
  jsaSteps: JsaStepItem[]
  crew: CrewItem[]
  readiness: Readiness
  /** D21: el permiso pasó por una suspensión o tiene una medición fuera de rango: el cierre pide resumen. */
  closeNeedsSummary?: boolean
  currentUserId: string
  canRequest: boolean
  canVerify: boolean
  canApprove: boolean
  canActivate: boolean
  canSuspend: boolean
  canClose: boolean
}

const TRANSITION_LABELS: Record<string, string> = {
  pending_approval: "Enviar a aprobación",
  approved: "Aprobar",
  rejected: "Rechazar",
  active: "Habilitar",
  suspended: "Detener trabajo",
  closed: "Cerrar",
  cancelled: "Cancelar",
}

const TRANSITION_DESCRIPTIONS: Record<string, string> = {
  pending_approval: "Queda a la espera de revisión segregada de quien lo solicitó.",
  approved: "Habilita a que se registren aislamientos y mediciones en terreno.",
  rejected: "El permiso no continúa. Queda registrado con el motivo.",
  active: "Recalcula la habilitación completa en este momento: controles, aislamientos, mediciones, AST y cuadrilla.",
  cancelled: "El permiso queda cancelado con el motivo en el historial.",
}

/**
 * La rejilla de datos pinta sus divisiones con el fondo del borde: una fila
 * incompleta dejaba celdas grises vacías (el peligro MIPER y el PTS son
 * opcionales y descuadran las 8 fijas). La última celda ocupa lo que falta de
 * su fila: 2 columnas en móvil, 4 desde `md`. Clases literales para Tailwind.
 */
const LAST_FACT_SPAN_MD = ["", "md:col-span-4", "md:col-span-3", "md:col-span-2"] as const

export function lastFactSpan(count: number): string {
  return cn(count % 2 === 1 && "col-span-2", LAST_FACT_SPAN_MD[count % 4])
}

function terminalNote(permit: PermitInfo) {
  if (permit.status === "rejected") return { label: "Motivo del rechazo", text: permit.rejectionReason }
  if (permit.status === "suspended") return { label: "Motivo de la suspensión", text: permit.suspensionReason }
  if (permit.status === "closed") return { label: "Resumen de cierre", text: permit.closureSummary }
  if (permit.status === "cancelled") return { label: "Motivo de la cancelación", text: permit.cancellationReason }
  return null
}

export function PermitDetail({
  permit, typeName, typeCode, category, links, competence, liftingSection, requiresIsolation, requiresMeasurement, requiresJsa, maxDurationHours,
  worksiteName, supervisorName, requesterName, controls, isolations, measurements, jsaSteps, crew,
  readiness, closeNeedsSummary, currentUserId, canRequest, canVerify, canApprove, canActivate, canSuspend, canClose,
}: Props) {
  const editableByRequester = ["draft", "pending_approval"].includes(permit.status) && canRequest
  const terminal = ["closed", "rejected", "cancelled"].includes(permit.status)
  const note = terminalNote(permit)
  const openIsolations = isolations.filter((item) => item.appliedAt && !item.removedAt)
  const PERMISSION_BY_STATUS: Record<string, boolean> = {
    pending_approval: canRequest,
    approved: canApprove,
    rejected: canApprove,
    active: canActivate,
    suspended: canSuspend,
    closed: canClose,
    cancelled: canRequest,
  }
  const transitions = (PERMIT_TRANSITIONS[permit.status] ?? []).filter((toStatus) => {
    if (!PERMISSION_BY_STATUS[toStatus]) return false
    // Quien solicitó el permiso no puede aprobarlo: el servicio lo rechaza: no
    // se ofrece una acción condenada a fallar.
    if (toStatus === "approved" && permit.requestedByUserId === currentUserId) return false
    return true
  })
  // «Estado» no va en la rejilla: la insignia de abajo ya lo dice, y repetirlo
  // era la misma dimensión dos veces (A5, UIUX-115).
  const principalRisk = links.risks.find((risk) => risk.isPrimary) ?? links.risks[0]
  const facts: { label: React.ReactNode; value: string; hint?: string }[] = [
    { label: "Tipo", value: `${typeName} (${typeCode})${category !== "otro" ? ` · ${PERMIT_CATEGORY_LABELS[category as PermitCategory] ?? category}` : ""}` },
    { label: "Faena", value: worksiteName },
    { label: "Lugar", value: permit.location },
    { label: "Supervisor", value: supervisorName },
    { label: "Solicitado por", value: requesterName },
    { label: "Ventana planificada", value: `${formatDateTime(permit.plannedStartAt)} a ${formatDateTime(permit.plannedEndAt)}` },
    { label: "Extensión", value: permit.extendedUntilAt ? `hasta ${formatDateTime(permit.extendedUntilAt)}` : "Sin extender" },
    { label: "Duración máxima del tipo", value: `${maxDurationHours} h` },
    ...(principalRisk ? [{ label: <>Peligro <PreventionTerm term="MIPER" /> de origen</>, value: principalRisk.hazard, hint: "El peligro de la matriz que originó este permiso." }] : []),
    ...(links.pts ? [{ label: "PTS", value: `${links.pts.internalCode ? `${links.pts.internalCode} · ` : ""}${links.pts.title}`, hint: "Procedimiento de trabajo seguro de la tarea." }] : []),
  ]
  // La acción positiva pesa más que las destructivas: «Aprobar» es primario y
  // rechazar/cancelar bajan a `secondary` con confirmación en su diálogo.
  // En un permiso activo la acción que importa es parar el trabajo: «Detener trabajo» es la primaria.
  const positiveTransition = transitions.find((toStatus) => toStatus === "approved" || toStatus === "active")
    ?? (permit.status === "active" ? transitions.find((toStatus) => toStatus === "suspended") : undefined)
  const orderedTransitions = [
    ...(positiveTransition ? [positiveTransition] : []),
    ...transitions.filter((toStatus) => toStatus !== positiveTransition),
  ]
  function isolationAction(item: IsolationItem) {
    return (
      <>
        {!item.appliedAt && <ApplyIsolationDialog isolation={item} />}
        {item.appliedAt && !item.removedAt && (
          permit.status === "active"
            ? <span className="text-xs text-[var(--color-text-subtle)]">Suspende o cierra para retirar</span>
            : <RemoveIsolationDialog isolation={item} />
        )}
      </>
    )
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <MetaBadge meta={permitStatusMeta(permit)} size="lg" />
          {openIsolations.length > 0 && <MetaBadge meta={{ label: "LOTO abierto", variant: "warning" }} />}
          {note?.text && <span className="text-sm text-[var(--color-text-subtle)]">{note.label}: {note.text}</span>}
          {permit.status === "suspended" && !canActivate && (
            <span className="text-sm font-medium text-[var(--color-text)]">{SUSPENDED_RESUMED_BY_PREVENTION}</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {(permit.status === "approved" || permit.status === "active") && canApprove && (
            <ExtendDialog permit={permit} />
          )}
          {orderedTransitions.map((toStatus) => (
            <TransitionDialog
              key={toStatus}
              permit={permit}
              toStatus={toStatus}
              label={toStatus === "active" && permit.status === "suspended" ? "Reanudar" : TRANSITION_LABELS[toStatus] ?? toStatus}
              description={
                toStatus === "suspended" ? stopWorkDescription(canActivate)
                  : toStatus === "closed" ? closeWorkDescription(openIsolations.length > 0)
                    : TRANSITION_DESCRIPTIONS[toStatus] ?? ""
              }
              primary={toStatus === positiveTransition}
              closeNeedsSummary={closeNeedsSummary}
              blockers={
                toStatus === "active" && !readiness.allowed ? readiness.blockers.map((item) => item.detail)
                  : toStatus === "closed" && openIsolations.length > 0 ? openIsolations.map((item) => `Aislamiento sin retirar en ${item.equipmentTag} (${item.lockTagId}).`)
                    : undefined
              }
            />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden border-y border-[var(--color-border)] bg-[var(--color-border)] md:grid-cols-4">
        {facts.map((fact, index) => (
          <div key={index} className={cn("bg-[var(--color-surface-1)] px-4 py-3", index === facts.length - 1 && lastFactSpan(facts.length))}>
            <span className="text-eyebrow">{fact.label}</span>
            <span className="mt-1 block text-sm font-medium">{fact.value}</span>
            {fact.hint && <span className="mt-0.5 block text-xs text-[var(--color-text-subtle)]">{fact.hint}</span>}
          </div>
        ))}
      </div>

      {links.risks.length > 1 && (
        <section className="space-y-2" aria-label="Peligros de la MIPER vinculados">
          <h2 className="text-sm font-semibold">Peligros de la <PreventionTerm term="MIPER" /> vinculados ({links.risks.length})</h2>
          <ul className="space-y-1 text-sm">
            {links.risks.map((risk) => (
              <li key={risk.id} className="flex flex-wrap items-center gap-2">
                <span>{risk.hazard}</span>
                {risk.isPrimary && <MetaBadge meta={{ label: "Principal", variant: "info" }} />}
                {risk.levelLabel && <MetaBadge meta={{ label: risk.levelLabel, variant: "outline" }} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!terminal && !readiness.allowed && permit.status !== "active" && (
        <div className="rounded-md border border-[var(--color-warning-line)] bg-[var(--color-surface-2)] p-4 text-sm">
          <p className="font-medium">Aún no puede habilitarse:</p>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {readiness.blockers.map((item) => <li key={item.detail}>{item.detail}</li>)}
          </ul>
        </div>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold"><PreventionTerm term="AST" /> / <PreventionTerm term="JSA" />{requiresJsa && <span className="ml-1 text-xs font-normal text-[var(--color-text-subtle)]">(exigido por el tipo de permiso)</span>}</h2>
          {editableByRequester && <JsaDialog permitId={permit.id} steps={jsaSteps} />}
        </div>
        {jsaSteps.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">
            Sin pasos registrados{requiresJsa && ": este tipo de permiso exige al menos uno para habilitarse"}.
            {links.risks.length > 0 && " Escríbelos: los peligros vinculados sin controles en la MIPER no los precargan."}
          </p>
        ) : (
          <div className="space-y-2">
            {jsaSteps.map((step) => (
              <div key={step.stepOrder} className="rounded-lg border border-[var(--color-border)] p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">Paso {step.stepOrder} · {step.stepDescription}</span>
                  <MetaBadge meta={{ label: `Riesgo residual ${RESIDUAL_RISK_LABELS[step.residualRisk] ?? step.residualRisk}`, variant: step.residualRisk === "critical" || step.residualRisk === "high" ? "danger" : step.residualRisk === "medium" ? "warning" : "default" }} />
                </div>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  <div>
                    <span className="text-xs font-medium text-[var(--color-text-subtle)]">Peligros</span>
                    <ul className="list-disc pl-4">{step.hazards.map((item) => <li key={item}>{item}</li>)}</ul>
                  </div>
                  <div>
                    <span className="text-xs font-medium text-[var(--color-text-subtle)]">Controles</span>
                    <ul className="list-disc pl-4">{step.controls.map((item) => <li key={item}>{item}</li>)}</ul>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Controles</h2>
          {canVerify && !terminal && <ControlsBatchDialog permit={permit} controls={controls} />}
        </div>
        {controls.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin controles declarados para este permiso.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Control</TableHead>
                  <TableHead>Estado</TableHead>
                  {canVerify && !terminal && <TableHead className="hidden text-right md:table-cell">Verificar</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {controls.map((control) => (
                  <TableRow key={control.id}>
                    <TableCell className="text-sm">
                      {control.description}
                      {control.isMandatory && <MetaBadge meta={{ label: "Obligatorio", variant: "outline" }} className="ml-2" />}
                      {/* En el teléfono la acción va en la propia fila: la columna de la
                          derecha queda fuera de la pantalla en una tabla ancha. */}
                      {canVerify && !terminal && <div className="mt-2 md:hidden"><ControlVerifyDialog control={control} /></div>}
                    </TableCell>
                    <TableCell className="text-sm">
                      {control.verified
                        ? <MetaBadge meta={{ label: "Verificado", variant: "success" }} />
                        : control.notApplicableReason
                          ? <span className="text-[var(--color-text-subtle)]">No aplica: {control.notApplicableReason}</span>
                          : <MetaBadge meta={{ label: "Pendiente", variant: "warning" }} />}
                    </TableCell>
                    {canVerify && !terminal && (
                      <TableCell className="hidden text-right md:table-cell"><ControlVerifyDialog control={control} /></TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Aislamiento de energías (<PreventionTerm term="LOTO" />){requiresIsolation && <span className="ml-1 text-xs font-normal text-[var(--color-text-subtle)]">(exigido por el tipo de permiso)</span>}</h2>
          {canVerify && !terminal && <AddIsolationDialog permitId={permit.id} />}
        </div>
        {isolations.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin aislamientos registrados.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Equipo / candado</TableHead>
                  <TableHead>Fuente</TableHead>
                  <TableHead>Estado</TableHead>
                  {canVerify && !terminal && <TableHead className="hidden text-right md:table-cell">Acción</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {isolations.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-sm">
                      <span className="font-mono text-xs">{item.lockTagId}</span>
                      <span className="block">{item.equipmentTag}</span>
                      <span className="block text-xs text-[var(--color-text-subtle)]">{item.isolationMethod}</span>
                      {canVerify && !terminal && <div className="mt-2 md:hidden">{isolationAction(item)}</div>}
                    </TableCell>
                    <TableCell className="text-sm">{ENERGY_SOURCE_LABELS[item.energySource] ?? item.energySource}</TableCell>
                    <TableCell className="text-sm">
                      {item.removedAt
                        ? <MetaBadge meta={{ label: `Retirado ${formatDateTime(item.removedAt)}`, variant: "outline" }} />
                        : item.appliedAt
                          ? item.verifiedZeroEnergy
                            ? <MetaBadge meta={{ label: "Aplicado · energía cero verificada", variant: "success" }} />
                            : <MetaBadge meta={{ label: "Aplicado sin verificar energía cero", variant: "warning" }} />
                          : <MetaBadge meta={{ label: "Sin aplicar", variant: "warning" }} />}
                    </TableCell>
                    {canVerify && !terminal && (
                      <TableCell className="hidden text-right md:table-cell">{isolationAction(item)}</TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Mediciones{requiresMeasurement && <span className="ml-1 text-xs font-normal text-[var(--color-text-subtle)]">(exigido por el tipo de permiso)</span>}</h2>
          {canVerify && !terminal && <AddMeasurementDialog permitId={permit.id} />}
        </div>
        {measurements.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin mediciones registradas.</p>
        ) : (
          <>
          <div className="space-y-2 md:hidden">
            {measurements.map((item) => (
              <ResponsiveDataListCard
                key={item.id}
                title={item.parameter}
                description={item.equipmentTag}
                status={<MetaBadge meta={{ label: item.withinRange ? "En rango" : "Fuera de rango", variant: item.withinRange ? "success" : "danger" }} />}
              >
                <ResponsiveDataListField label="Valor"><span className="font-mono tabular-nums text-[var(--color-text)]">{item.value} {item.unit}</span></ResponsiveDataListField>
                <ResponsiveDataListField label="Rango aceptable"><span className="tabular-nums">{item.acceptableMin ?? "—"} – {item.acceptableMax ?? "—"}</span></ResponsiveDataListField>
                <ResponsiveDataListField label="Tomada">{formatDateTime(item.takenAt)}</ResponsiveDataListField>
              </ResponsiveDataListCard>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Parámetro</TableHead>
                  <TableHead>Equipo</TableHead>
                  <TableHead className="text-right">Valor</TableHead>
                  <TableHead>Rango aceptable</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead>Tomada</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {measurements.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-sm">{item.parameter}</TableCell>
                    <TableCell className="text-sm">{item.equipmentTag}</TableCell>
                    <TableCell className="text-right font-mono text-sm tabular-nums">{item.value} {item.unit}</TableCell>
                    <TableCell className="text-sm tabular-nums">
                      {item.acceptableMin ?? "—"} – {item.acceptableMax ?? "—"}
                    </TableCell>
                    <TableCell className="text-sm">
                      <MetaBadge meta={{ label: item.withinRange ? "En rango" : "Fuera de rango", variant: item.withinRange ? "success" : "danger" }} />
                    </TableCell>
                    <TableCell className="text-sm tabular-nums">{formatDateTime(item.takenAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          </>
        )}
      </section>

      {liftingSection}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Cuadrilla ({crew.length})</h2>
        <p className="text-xs text-[var(--color-text-subtle)]">
          <PreventionTerm term="Acuse" />: cada persona confirma que leyó el AST y los controles. Competencia: curso del art. 16 DS 44{competence.some((row) => row.license) ? " y licencia de conducir" : ""}; es una advertencia y no impide habilitar el permiso{category === "izaje" ? ", salvo el operador del izaje sin licencia vigente" : ""}.
        </p>
        {crew.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin cuadrilla asignada.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Persona</TableHead>
                  <TableHead>Rol</TableHead>
                  <TableHead>Competencia</TableHead>
                  <TableHead>Acuse</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {crew.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell className="text-sm">{member.workerName}</TableCell>
                    <TableCell className="text-sm">{PERMIT_CREW_ROLE_LABELS[member.role] ?? member.role}</TableCell>
                    <TableCell className="text-sm">
                      <CompetenceCell row={competence.find((item) => item.workerId === member.workerId)} />
                    </TableCell>
                    <TableCell className="text-sm">
                      {member.acknowledgedAt
                        ? formatDateTime(member.acknowledgedAt)
                        : member.crewUserId === currentUserId
                          ? <AckButton crewId={member.id} />
                          /* PER-002: quien no puede abrir el permiso con su cuenta
                             acusa por enlace personal. Antes aquí sólo decía
                             "Pendiente" y no había forma de dejar de estarlo. */
                          : member.ackLink
                            ? (
                              <>
                              {/* F20: dos toques —copiar o WhatsApp— o QR; la fecha
                                  de vencimiento (PREV-M06) queda al lado. */}
                              <AckLinkActions path={member.ackLink} workerName={member.workerName} permitCode={permit.code} />
                              {member.ackLinkExpiresAt ? (
                                <span className="text-xs text-(--color-text-muted)">
                                  vigente hasta el {formatDate(new Date(Date.parse(member.ackLinkExpiresAt) - 1000))}
                                </span>
                              ) : null}
                            </>
                            )
                            : "Pendiente"}
                    </TableCell>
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

/* ── Transición de estado ─────────────────────────────────────────────────── */

function TransitionDialog({ permit, toStatus, label, description, blockers, closeNeedsSummary = false, primary = false }: {
  permit: PermitInfo
  toStatus: string
  label: string
  description: string
  blockers?: string[]
  closeNeedsSummary?: boolean
  primary?: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  const hasBlockers = (blockers?.length ?? 0) > 0
  const destructive = toStatus === "rejected" || toStatus === "cancelled"
  // F82: el diálogo de cierre tenía dos «Cerrar» (confirmar y la X). El botón que confirma dice qué cierra; el de salir,
  // «Cancelar» (en «Cancelar permiso» el de salir es «Volver», para no repetir el nombre del que confirma).
  const confirmLabel = toStatus === "closed" ? "Cerrar permiso" : label
  const dismissLabel = toStatus === "cancelled" ? "Volver" : "Cancelar"
  // D21: el motivo se pide donde lo exige un control; los pasos positivos sin bloqueos son un clic.
  const rule = permitTransitionReasonRule({ fromStatus: permit.status, toStatus, closeNeedsSummary })
  const run = (reason: string | null, done?: () => void) => operation.run(() => transitionWorkPermitAction({
    permitId: permit.id,
    toStatus,
    reason: reason || undefined,
    expectedVersion: permit.version,
  }), done)
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    run(String(form.get("reason") ?? ""), () => setOpen(false))
  }
  if (!rule.required && !hasBlockers) {
    return (
      <>
        <Button size="sm" className="min-h-11 sm:min-h-0" variant={primary ? "primary" : "secondary"} disabled={operation.pending} onClick={() => run(null)}>{label}</Button>
        {operation.message && <p role="status" className="basis-full text-sm">{operation.message}</p>}
      </>
    )
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* La acción que crea trabajo va en `primary`; rechazar y cancelar son
          destructivas pero secundarias frente a ella (DESIGN.md Button). */}
      <DialogTrigger asChild>
        <Button size="sm" className="min-h-11 sm:min-h-0" variant={primary ? "primary" : "secondary"}>{label}</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{label} · {permit.code}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {hasBlockers && (
            <div className="space-y-1 rounded-md border border-[var(--color-danger-line)] p-3 text-sm">
              <p className="font-medium">No se puede completar:</p>
              <ul className="list-disc space-y-1 pl-4">{blockers!.map((item) => <li key={item}>{item}</li>)}</ul>
            </div>
          )}
          <Field label={rule.required ? "Motivo" : "Motivo (opcional)"} hint={rule.required ? (toStatus === "closed" ? "El permiso tuvo una suspensión o una medición fuera de rango: resume qué pasó. Mínimo 10 caracteres." : "Mínimo 10 caracteres.") : undefined}>
            <Textarea name="reason" required={rule.required} minLength={rule.required ? 10 : undefined} maxLength={3000} />
          </Field>
          {operation.message && <p role="status" className="text-sm">{operation.message}</p>}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="secondary">{dismissLabel}</Button></DialogClose>
            <Button type="submit" disabled={operation.pending || hasBlockers} variant={destructive ? "destructive" : "primary"}>{confirmLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Extensión ─────────────────────────────────────────────────────────────── */

/**
 * F82: «Extender» SÍ pide motivo y se deja así: es un control, no un paso positivo. La extensión amplía la ventana en
 * que se evaluó el riesgo, y la base lo exige (`prevention_work_permit_extension_valid`: `extension_reason` de 10 o más
 * caracteres) además del esquema `permitExtensionSchema`; un texto por defecto vaciaría la justificación sin que la
 * base lo notara. A diferencia de aprobar o habilitar, no hay un «valor por defecto» honesto para el motivo. Lo que sí se
 * abarata: tres motivos frecuentes de un toque que rellenan el texto (y se editan), y un «Cancelar» a la vista como en los
 * demás diálogos de transición (antes sólo estaba la X de la caja).
 */
function ExtendDialog({ permit }: { permit: PermitInfo }) {
  const [open, setOpen] = React.useState(false)
  const [defaultValue, setDefaultValue] = React.useState("")
  const [reason, setReason] = React.useState("")
  const reasonRef = React.useRef<HTMLTextAreaElement>(null)
  const operation = useOperation()
  function pickReason(text: string) {
    setReason((current) => applyExtensionReasonPreset(current, text))
    // El motivo elegido se puede editar: el cursor queda en el texto.
    requestAnimationFrame(() => reasonRef.current?.focus())
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => extendWorkPermitAction({
      permitId: permit.id,
      expectedVersion: permit.version,
      extendedUntilAt: new Date(String(form.get("extendedUntilAt"))).toISOString(),
      reason: form.get("reason"),
    }), () => setOpen(false))
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (value) {
          const currentEnd = new Date(permit.extendedUntilAt ?? permit.plannedEndAt)
          setDefaultValue(toLocalInputValue(new Date(currentEnd.getTime() + 2 * 3_600_000)))
          setReason("")
        }
        setOpen(value)
      }}
    >
      <DialogTrigger asChild><Button size="sm" className="min-h-11 sm:min-h-0" variant="secondary">Extender</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Extender {permit.code}</DialogTitle>
            <DialogDescription>No puede superar la duración máxima del tipo de permiso.</DialogDescription>
          </DialogHeader>
          <Field label="Nuevo término">
            <Input name="extendedUntilAt" type="datetime-local" required defaultValue={defaultValue} />
          </Field>
          <div className="space-y-2">
            <Field label="Motivo" hint="Mínimo 10 caracteres.">
              <Textarea ref={reasonRef} name="reason" required minLength={10} maxLength={3000} value={reason} onChange={(event) => setReason(event.target.value)} />
            </Field>
            {/* Atajos, no un valor por defecto: el texto queda en el campo y se edita. El grupo no se llama «motivo» para que ese nombre siga siendo sólo el del campo. */}
            <p className="text-xs text-[var(--color-text-subtle)]">Motivos frecuentes: toca uno para rellenar el texto y edítalo si hace falta.</p>
            <div role="group" aria-label="Textos habituales" className="flex flex-wrap gap-2">
              {PERMIT_EXTENSION_REASON_PRESETS.map((preset) => (
                <Button key={preset.label} type="button" size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={() => pickReason(preset.text)}>
                  {preset.label}
                </Button>
              ))}
            </div>
          </div>
          {operation.message && <p role="status" className="text-sm">{operation.message}</p>}
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="secondary">Cancelar</Button></DialogClose>
            <Button type="submit" disabled={operation.pending}>Extender</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── AST / JSA ────────────────────────────────────────────────────────────── */

function JsaDialog({ permitId, steps }: { permitId: string; steps: JsaStepItem[] }) {
  const [open, setOpen] = React.useState(false)
  const [draft, setDraft] = React.useState<{ id: string; stepDescription: string; hazards: string; controls: string; residualRisk: string }[]>([])
  const operation = useOperation()
  function openWith(existing: JsaStepItem[]) {
    setDraft(existing.length > 0
      ? existing.map((item) => ({ id: nanoid(), stepDescription: item.stepDescription, hazards: item.hazards.join("\n"), controls: item.controls.join("\n"), residualRisk: item.residualRisk }))
      : [{ id: nanoid(), stepDescription: "", hazards: "", controls: "", residualRisk: "medium" }])
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    operation.run(() => saveJsaStepsAction({
      permitId,
      steps: draft.map((item, index) => ({
        stepOrder: index + 1,
        stepDescription: item.stepDescription,
        hazards: linesToArray(item.hazards),
        controls: linesToArray(item.controls),
        residualRisk: item.residualRisk,
      })),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) openWith(steps); setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm" className="min-h-11 sm:min-h-0" variant="secondary">{steps.length > 0 ? "Editar AST/JSA" : "Escribir AST/JSA"}</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="max-h-[75vh] space-y-4 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>AST / JSA</DialogTitle>
            <DialogDescription>
              Guardar reemplaza todos los pasos existentes por esta lista completa. Un peligro o control por línea.
            </DialogDescription>
          </DialogHeader>
          {draft.map((step, index) => (
            <div key={step.id} className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Paso {index + 1}</span>
                {draft.length > 1 && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setDraft((current) => current.filter((_, i) => i !== index))}>
                    Quitar paso
                  </Button>
                )}
              </div>
              <Field label="Descripción">
                <Textarea
                  value={step.stepDescription} required minLength={5} maxLength={2000}
                  onChange={(event) => setDraft((current) => current.map((s, i) => i === index ? { ...s, stepDescription: event.target.value } : s))}
                />
              </Field>
              <div className="grid gap-2 md:grid-cols-2">
                <Field label="Peligros" hint="Uno por línea.">
                  <Textarea
                    value={step.hazards} required
                    onChange={(event) => setDraft((current) => current.map((s, i) => i === index ? { ...s, hazards: event.target.value } : s))}
                  />
                </Field>
                <Field label="Controles" hint="Uno por línea.">
                  <Textarea
                    value={step.controls} required
                    onChange={(event) => setDraft((current) => current.map((s, i) => i === index ? { ...s, controls: event.target.value } : s))}
                  />
                </Field>
              </div>
              <Field label="Riesgo residual">
                <Select value={step.residualRisk} onValueChange={(v) => setDraft((current) => current.map((s, i) => i === index ? { ...s, residualRisk: v } : s))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(RESIDUAL_RISK_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select>
              </Field>
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setDraft((current) => [...current, { id: nanoid(), stepDescription: "", hazards: "", controls: "", residualRisk: "medium" }])}>
            Agregar paso
          </Button>
          {operation.message && <p role="status" className="text-sm">{operation.message}</p>}
          <DialogFooter><Button type="submit" disabled={operation.pending}>Guardar AST/JSA</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Verificación de control ──────────────────────────────────────────────── */

function ControlVerifyDialog({ control }: { control: ControlItem }) {
  const [open, setOpen] = React.useState(false)
  const [verified, setVerified] = React.useState(true)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => verifyPermitControlAction({
      controlId: control.id,
      verified,
      notApplicableReason: verified ? null : form.get("notApplicableReason"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { setVerified(true); setOpen(value) }}>
      <DialogTrigger asChild>
        <Button size="sm" className="min-h-11 sm:min-h-0" variant="secondary" aria-label={`Verificar ${control.description}`}>Verificar</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Verificar control</DialogTitle>
            <DialogDescription>{control.description}</DialogDescription>
          </DialogHeader>
          <Field label="Resultado">
            <Select value={verified ? "yes" : "no"} onValueChange={(v) => setVerified(v === "yes")}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="yes">Verificado en terreno</SelectItem><SelectItem value="no">No aplica</SelectItem></SelectContent></Select>
          </Field>
          {!verified && (
            <Field label="Por qué no aplica" hint="Obligatorio para no verificar un control.">
              <Textarea name="notApplicableReason" required minLength={3} maxLength={1000} />
            </Field>
          )}
          {operation.message && <p role="status" className="text-sm">{operation.message}</p>}
          <DialogFooter><Button type="submit" disabled={operation.pending}>Guardar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── LOTO ─────────────────────────────────────────────────────────────────── */

function AddIsolationDialog({ permitId }: { permitId: string }) {
  const [open, setOpen] = React.useState(false)
  const [energySource, setEnergySource] = React.useState("electrical")
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => addPermitIsolationAction({
      permitId,
      energySource: form.get("energySource"),
      equipmentTag: form.get("equipmentTag"),
      isolationMethod: form.get("isolationMethod"),
      lockTagId: form.get("lockTagId"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" className="min-h-11 sm:min-h-0" variant="secondary">Agregar aislamiento</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nuevo aislamiento</DialogTitle>
            <DialogDescription>Se registra sin aplicar. Aplícalo desde la lista una vez instalado el candado.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Fuente de energía">
              <Select value={energySource} onValueChange={setEnergySource}><SelectTrigger><SelectValue placeholder="Selecciona fuente" /></SelectTrigger><SelectContent>{Object.entries(ENERGY_SOURCE_LABELS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent></Select><input type="hidden" name="energySource" value={energySource} />
            </Field>
            <Field label="ID de candado/tarjeta"><Input name="lockTagId" required maxLength={120} /></Field>
          </div>
          <Field label="Equipo"><Input name="equipmentTag" required maxLength={200} /></Field>
          <Field label="Método de aislamiento" hint="Mínimo 3 caracteres.">
            <Textarea name="isolationMethod" required minLength={3} maxLength={500} />
          </Field>
          {operation.message && <p role="status" className="text-sm">{operation.message}</p>}
          <DialogFooter><Button type="submit" disabled={operation.pending}>Registrar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ApplyIsolationDialog({ isolation }: { isolation: IsolationItem }) {
  const [open, setOpen] = React.useState(false)
  const [verifiedZeroEnergy, setVerifiedZeroEnergy] = React.useState(true)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    operation.run(() => applyPermitIsolationAction({ isolationId: isolation.id, verifiedZeroEnergy }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="min-h-11 sm:min-h-0" variant="secondary" aria-label={`Aplicar aislamiento ${isolation.lockTagId} (${isolation.equipmentTag})`}>Aplicar</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Aplicar aislamiento {isolation.lockTagId}</DialogTitle>
            <DialogDescription>{isolation.equipmentTag} · {isolation.isolationMethod}</DialogDescription>
          </DialogHeader>
          <Checkbox label="Energía cero verificada en terreno" checked={verifiedZeroEnergy} onChange={(event) => setVerifiedZeroEnergy(event.target.checked)} />
          {operation.message && <p role="status" className="text-sm">{operation.message}</p>}
          <DialogFooter><Button type="submit" disabled={operation.pending}>Aplicar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RemoveIsolationDialog({ isolation }: { isolation: IsolationItem }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="min-h-11 sm:min-h-0" variant="ghost" aria-label={`Retirar aislamiento ${isolation.lockTagId} (${isolation.equipmentTag})`}>Retirar</Button>
      </DialogTrigger>
      <DialogContent>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            operation.run(() => removePermitIsolationAction({ isolationId: isolation.id, reason: form.get("reason") }), () => setOpen(false))
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>Retirar aislamiento {isolation.lockTagId}</DialogTitle>
            <DialogDescription>Equivale a devolver energía a {isolation.equipmentTag}.</DialogDescription>
          </DialogHeader>
          <Field label="Motivo" hint="Mínimo 5 caracteres.">
            <Textarea name="reason" required minLength={5} maxLength={1000} />
          </Field>
          {operation.message && <p role="status" className="text-sm">{operation.message}</p>}
          <DialogFooter><Button type="submit" variant="destructive" disabled={operation.pending}>Retirar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Mediciones ───────────────────────────────────────────────────────────── */

function AddMeasurementDialog({ permitId }: { permitId: string }) {
  const [open, setOpen] = React.useState(false)
  const [defaultValue, setDefaultValue] = React.useState("")
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const min = String(form.get("acceptableMin") ?? "").trim()
    const max = String(form.get("acceptableMax") ?? "").trim()
    const calibration = String(form.get("calibrationDate") ?? "").trim()
    operation.run(() => addPermitMeasurementAction({
      permitId,
      parameter: form.get("parameter"),
      value: Number(form.get("value")),
      unit: form.get("unit"),
      acceptableMin: min ? Number(min) : null,
      acceptableMax: max ? Number(max) : null,
      equipmentTag: form.get("equipmentTag"),
      calibrationDate: calibration || null,
      takenAt: new Date(String(form.get("takenAt"))).toISOString(),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) setDefaultValue(toLocalInputValue(new Date())); setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm" className="min-h-11 sm:min-h-0" variant="secondary">Registrar medición</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nueva medición</DialogTitle>
            <DialogDescription>Debe declararse al menos un límite aceptable, mínimo o máximo.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Parámetro"><Input name="parameter" required maxLength={120} placeholder="O2" /></Field>
            <Field label="Equipo"><Input name="equipmentTag" required maxLength={200} /></Field>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Valor"><Input name="value" type="number" step="any" required /></Field>
            <Field label="Unidad"><Input name="unit" required maxLength={40} placeholder="%" /></Field>
            <Field label="Fecha de calibración" hint="Opcional, salvo que el tipo de permiso exija calibración vigente."><DatePicker name="calibrationDate" /></Field>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Mínimo aceptable"><Input name="acceptableMin" type="number" step="any" /></Field>
            <Field label="Máximo aceptable"><Input name="acceptableMax" type="number" step="any" /></Field>
          </div>
          <Field label="Tomada el">
            <Input name="takenAt" type="datetime-local" required defaultValue={defaultValue} />
          </Field>
          {operation.message && <p role="status" className="text-sm">{operation.message}</p>}
          <DialogFooter><Button type="submit" disabled={operation.pending}>Registrar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Acuse de cuadrilla ───────────────────────────────────────────────────── */

function AckButton({ crewId }: { crewId: string }) {
  const operation = useOperation()
  return (
    <div className="space-y-1">
      <Button
        type="button" size="sm" disabled={operation.pending}
        onClick={() => operation.run(() => acknowledgePermitCrewAction({ crewId }))}
      >
        Acusar recibo
      </Button>
      {operation.message && <p role="status" className="text-xs">{operation.message}</p>}
    </div>
  )
}

/* ── Competencia de la cuadrilla (CTL-17) ─────────────────────────────────── */

function CompetenceCell({ row }: { row: CrewCompetenceRow | undefined }) {
  if (!row) return <span className="text-[var(--color-text-subtle)]">Sin dato</span>
  const variant = (tone: string) => tone === "ok" ? "success" as const : tone === "warning" ? "warning" as const : "outline" as const
  return (
    <span className="flex flex-wrap gap-1.5">
      <MetaBadge meta={{ label: row.art16.label, variant: variant(row.art16.tone) }} />
      {row.license && <MetaBadge meta={{ label: row.license.label, variant: variant(row.license.tone) }} />}
    </span>
  )
}
