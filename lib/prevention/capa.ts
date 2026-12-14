import type { CapaStatus } from "@/lib/services/prevention-capa"

/**
 * Tipo de evidencia adjunta a una CAPA — los cuatro valores que admite la
 * restricción `prevention_capa_evidence_kind_valid`. El detalle imprimía el
 * enum crudo ("document · CAP-2026-001").
 */
export const CAPA_EVIDENCE_KIND_LABELS: Record<string, string> = {
  document: "Documento",
  photo: "Fotografía",
  url: "Enlace",
  note: "Nota",
}

export function capaEvidenceKindLabel(kind: string): string {
  return CAPA_EVIDENCE_KIND_LABELS[kind] ?? kind
}

export const CAPA_STATUS_LABELS: Record<CapaStatus, string> = {
  pending: "Pendiente",
  in_progress: "En proceso",
  pending_verification: "Pendiente de verificación",
  verified: "Verificada",
  closed: "Cerrada",
  reopened: "Reabierta",
  cancelled: "Cancelada",
}

export const CAPA_SOURCE_LABELS: Record<string, string> = {
  pdtp: "PDTP",
  sst_evaluation: "Evaluación SST",
  ppa: "PPA",
  incident: "Incidente",
  risk: "Riesgo MIPER",
  legal_requirement: "Requisito legal",
  training: "Brecha de competencia",
  work_permit: "Permiso de trabajo",
  inspection: "Inspección",
  cphs: "CPHS",
  emergency: "Simulacro de emergencia",
  change: "Gestión del cambio",
  epp: "EPP preventivo",
  external_engagement: "Visita o coordinación externa",
  cgrd: "Comité de gestión del riesgo de desastres (CGRD)",
  gps_onway: "Alerta de monitoreo GPS",
  manual: "Registrada a mano",
}

/** Etiqueta legible del origen de una CAPA; un origen desconocido se muestra tal cual. */
export function capaSourceLabel(sourceType: string): string {
  return CAPA_SOURCE_LABELS[sourceType] ?? sourceType
}

/**
 * Origen de la CAPA para mostrar: la etiqueta, más la referencia sólo cuando es
 * una clave legible. Los ids internos (`manual-…`, `hallazgo-captura-1`) no dicen
 * nada a quien lee la ficha, así que no se imprimen.
 */
export function capaSourceDisplay(sourceType: string, sourceId: string, hasLink: boolean): string {
  const label = capaSourceLabel(sourceType)
  if (sourceType === "manual" || !hasLink) return label
  return `${label} · ${sourceId}`
}

export const CAPA_PRIORITY_LABELS: Record<string, string> = {
  low: "Baja",
  medium: "Media",
  high: "Alta",
  critical: "Crítica",
}

export function capaPriorityLabel(priority: string): string {
  return CAPA_PRIORITY_LABELS[priority] ?? priority
}

export const CAPA_RECONCILIATION_LABELS: Record<string, string> = {
  reconciled: "Conciliada",
  needs_assignment: "Requiere asignación",
  needs_evidence: "Requiere evidencia",
  needs_review: "Requiere revisión",
}

export function capaReconciliationLabel(status: string): string {
  return CAPA_RECONCILIATION_LABELS[status] ?? status
}

export const CAPA_EFFECTIVENESS_LABELS: Record<string, string> = {
  pending: "Eficacia pendiente de verificar",
  effective: "Eficaz",
  ineffective: "Ineficaz",
  not_required: "No aplica verificar eficacia",
  legacy_not_assessed: "Anterior al registro de eficacia (sin evaluar)",
}

export function capaEffectivenessLabel(status: string): string {
  return CAPA_EFFECTIVENESS_LABELS[status] ?? status
}

/** Tipos de cambio del historial inmutable (`prevention_capa_transition_type_valid`). */
export const CAPA_CHANGE_TYPE_LABELS: Record<string, string> = {
  created: "Acción creada",
  status: "Cambio de estado",
  assignment: "Cambio de responsable",
  target_date: "Cambio de plazo",
  priority: "Cambio de prioridad",
  evidence: "Evidencia registrada",
  followup: "Seguimiento registrado",
  backfill: "Carga del registro anterior",
}

export function capaChangeTypeLabel(changeType: string): string {
  return CAPA_CHANGE_TYPE_LABELS[changeType] ?? changeType
}

export function capaStatusLabel(status: string) {
  return CAPA_STATUS_LABELS[status as CapaStatus] ?? status
}

export function capaStatusBadgeVariant(status: string): "default" | "info" | "warning" | "success" | "danger" | "outline" {
  if (status === "closed" || status === "verified") return "success"
  if (status === "pending_verification") return "info"
  if (status === "in_progress" || status === "reopened") return "warning"
  if (status === "cancelled") return "outline"
  return "default"
}

export function capaSourceHref(sourceType: string, sourceId: string) {
  if (sourceType === "ppa") return `/prevencion/ppa/${sourceId}`
  if (sourceType === "sst_evaluation") return `/prevencion/${sourceId}`
  if (sourceType === "pdtp") return "/prevencion/pdtp"
  if (sourceType === "incident") return `/prevencion/incidentes/${sourceId}`
  // El `sourceId` de una CAPA de riesgo es el id del control verificado como
  // ineficaz (`verifyRiskControl`), no el de la matriz: `/prevencion/miper/<id>`
  // no existe como ruta (D7).
  if (sourceType === "risk") return `/prevencion/miper/controles/${sourceId}`
  if (sourceType === "legal_requirement") return `/prevencion/requisitos-legales/${sourceId}`
  // La ficha de competencias del trabajador dejó de existir el 2026-09-19; el
  // origen `training` va al control anual, que es donde vive la evidencia.
  if (sourceType === "training") return "/prevencion/capacitacion"
  if (sourceType === "work_permit") return `/prevencion/permisos/${sourceId}`
  if (sourceType === "inspection") return `/prevencion/inspecciones/${sourceId}`
  if (sourceType === "external_engagement") return `/prevencion/coordinacion/${sourceId}`
  if (sourceType === "gps_onway") return "/flota/monitoreo"
  // Gestión del cambio se retiró el 2026-09-28: la CAPA conserva su origen
  // rotulado, pero ya no hay ficha adonde llevarla.
  if (sourceType === "change") return null
  if (sourceType === "epp") return `/prevencion/epp-preventivo?workerId=${encodeURIComponent(sourceId.split(":")[0] ?? sourceId)}`
  return null
}

const CAPA_OPEN_STATUSES = ["pending", "in_progress", "pending_verification", "reopened"]

/**
 * «Plazo vencido hace N días» para una acción abierta con la fecha objetivo
 * (`YYYY-MM-DD`) pasada; `null` si no está vencida. `today` es `todayInChile()`.
 */
export function capaOverdueText(status: string, targetDate: string, today: string): string | null {
  if (!CAPA_OPEN_STATUSES.includes(status)) return null
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${targetDate.slice(0, 10)}T00:00:00Z`)) / 86_400_000)
  if (!Number.isFinite(days) || days <= 0) return null
  return days === 1 ? "plazo vencido hace 1 día" : `plazo vencido hace ${days} días`
}

export type CapaNextStep = {
  /** Estado al que lleva el paso. */
  to: CapaStatus
  /** Verbo del botón: lo que la persona hace, no el estado que queda. */
  verb: string
  /** Permiso que exige ese paso (el mismo que `assertCapaTransition` y la acción). */
  permission: string
}

/** Estado → siguiente paso del camino feliz. `closed` y `cancelled` no tienen. */
const CAPA_NEXT_STEP: Partial<Record<CapaStatus, CapaNextStep>> = {
  pending: { to: "in_progress", verb: "Iniciar", permission: "prevention:capa:complete" },
  reopened: { to: "in_progress", verb: "Retomar", permission: "prevention:capa:complete" },
  in_progress: { to: "pending_verification", verb: "Completar", permission: "prevention:capa:complete" },
  pending_verification: { to: "verified", verb: "Verificar", permission: "prevention:capa:verify" },
  verified: { to: "closed", verb: "Cerrar", permission: "prevention:capa:close" },
}

export function capaNextStep(status: string): CapaNextStep | null {
  return CAPA_NEXT_STEP[status as CapaStatus] ?? null
}

/**
 * Segregación de funciones al verificar: quien creó, es responsable o completó
 * la acción no la verifica, salvo con el permiso de excepción y un motivo de
 * 10 caracteres. La PPA se exime (su flujo segrega por permiso, no por persona).
 * `null` = puede verificar; `blocked` = no tiene el permiso de excepción;
 * `needs_reason` = lo tiene pero falta el motivo.
 */
export function capaVerificationConflict(args: {
  sourceType?: string
  creatorUserId: string
  responsibleUserId?: string | null
  completedByUserId?: string | null
  actorUserId: string
  permissions: readonly string[]
  segregationExceptionReason?: string
}): "blocked" | "needs_reason" | null {
  if (args.sourceType === "ppa") return null
  return segregationConflict(
    [args.creatorUserId, args.responsibleUserId, args.completedByUserId].includes(args.actorUserId),
    args,
  )
}

function segregationConflict(
  actorIsInvolved: boolean,
  args: { permissions: readonly string[]; segregationExceptionReason?: string },
): "blocked" | "needs_reason" | null {
  if (!actorIsInvolved) return null
  if (!args.permissions.includes("prevention:capa:override_segregation")) return "blocked"
  return (args.segregationExceptionReason?.trim().length ?? 0) < 10 ? "needs_reason" : null
}

/**
 * AR-7: quien verificó la acción no la cierra, tampoco Jefatura, salvo con el permiso de
 * excepción y un motivo de 10 caracteres (la misma regla de `capaVerificationConflict`).
 * `verifiedByUserId` nulo (cargas anteriores, sin verificador) no segrega a nadie.
 */
export function capaCloseConflict(args: {
  sourceType?: string
  verifiedByUserId?: string | null
  actorUserId: string
  permissions: readonly string[]
  segregationExceptionReason?: string
}): "blocked" | "needs_reason" | null {
  if (args.sourceType === "ppa") return null
  return segregationConflict(Boolean(args.verifiedByUserId) && args.verifiedByUserId === args.actorUserId, args)
}

/**
 * Quien puede ser responsable de una CAPA: el selector lista a toda la faena, pero marca
 * (`canAct: false`) a quien no podría cumplirla, con el motivo, y lo ordena al final.
 * `canAct` ausente se lee como «sí»: los llamadores que no lo calculan no cambian.
 */
export type CapaAssignee = { id: string; name: string; canAct?: boolean; reason?: string | null }

export const CAPA_CANNOT_ACT_REASON = "no puede completar acciones CAPA en esta faena"

/**
 * Permisos con los que alguien cumple la CAPA (basta uno): completarla; si nace del PDTP,
 * gestionar sus acciones; si nace de una inspección de un equipo, ejecutar la OT que la acredita.
 */
export function capaActPermissions(context: { sourceType?: string | null; equipment?: boolean } = {}): string[] {
  return [
    "prevention:capa:complete",
    ...(context.sourceType === "pdtp" ? ["prevention:pdtp:action:manage"] : []),
    ...(context.equipment ? ["mant:ot:execute"] : []),
  ]
}

/** Primero quienes pueden cumplirla; el resto conserva el orden alfabético que traía. */
export function orderCapaAssignees<T extends CapaAssignee>(list: readonly T[]): T[] {
  return [...list.filter((item) => item.canAct !== false), ...list.filter((item) => item.canAct === false)]
}

/** Texto del selector: a quien no puede se le dice por qué. */
export function capaAssigneeLabel(item: CapaAssignee): string {
  return item.canAct === false ? `${item.name} · ${item.reason ?? CAPA_CANNOT_ACT_REASON}` : item.name
}

/** IC-5: nadie de la faena puede cumplirla todavía; se dice en el formulario en vez de dejar la lista vacía sin explicar. */
export const CAPA_NOBODY_CAN_ACT = "Nadie de esta faena puede completar acciones CAPA todavía: pide a Administración que lo habilite en alguien de la faena."

/** ¿Hay en la lista alguien que pueda cumplirla? (`canAct` ausente se lee como «sí».) */
export function capaHasAssignee(assignees: readonly CapaAssignee[]): boolean {
  return assignees.some((item) => item.canAct !== false)
}

export type CapaResponsibleSuggestion = {
  id: string
  name: string
  /** `executor`: ejecutó la inspección de origen; `only_candidate`: es la única persona que puede cumplirla. */
  reason: "executor" | "only_candidate"
}

/**
 * IC-5 (D43): el responsable que el formulario propone al derivar una CAPA. Sale, en este orden, de:
 *
 *  1. quien ejecuta la acción: el ejecutor de la inspección de origen, si puede cumplirla (`canAct`, el permiso de
 *     completar acciones CAPA) y no es quien deriva;
 *  2. si no, el único candidato posible: la única persona que puede cumplirla y no es quien deriva;
 *  3. si no, ninguno: el formulario pide elegir.
 *
 * Quien deriva no se propone a sí mismo: derivar y cumplir lo mismo es justo lo que la segregación evita después.
 * `canAct` ausente se lee como «sí», igual que en `orderCapaAssignees`.
 */
export function suggestCapaResponsible(args: {
  assignees: readonly CapaAssignee[]
  executorUserId?: string | null
  deriverUserId?: string | null
}): CapaResponsibleSuggestion | null {
  const candidates = args.assignees.filter((item) => item.canAct !== false && item.id !== args.deriverUserId)
  const executor = args.executorUserId ? candidates.find((item) => item.id === args.executorUserId) : undefined
  if (executor) return { id: executor.id, name: executor.name, reason: "executor" }
  const [only] = candidates
  if (only && candidates.length === 1) return { id: only.id, name: only.name, reason: "only_candidate" }
  return null
}

/**
 * IC-5: quien ejecutó la inspección, para proponerlo como responsable. Con una plantilla `declared_in_form`,
 * `executedByUserId` es quien transcribió y no quien ejecutó el acto (misma regla que `reviewerIsExecutorOfRecord`, en
 * `lib/prevention/inspections.ts`): proponer a un digitador como «quien ejecutó la inspección» sería falso, así que no
 * hay ejecutor que proponer y la sugerencia cae al único candidato.
 */
export function inspectionExecutorForCapa(run: {
  executedByUserId: string | null
  executorOfRecord?: string | null
}): string | null {
  return run.executorOfRecord === "declared_in_form" ? null : run.executedByUserId
}

/**
 * Por qué se sugiere a esa persona. Con `preselected` (el formulario ya la trae elegida) agrega que se puede cambiar;
 * sin él, quien lee decide si la usa.
 */
export function capaSuggestionText(suggestion: CapaResponsibleSuggestion, preselected = true): string {
  const why = suggestion.reason === "executor"
    ? "quien ejecutó la inspección"
    : "la única persona de la faena que puede completar la acción"
  return `Sugerido: ${suggestion.name}, ${why}.${preselected ? " Puedes elegir a otra persona." : ""}`
}

/**
 * Quién ve solo lo suyo (AR-6): el que tiene `capa:view` y puede completar pero no
 * gestiona, verifica, cierra ni concilia (el jefe de terreno). Ve y completa las CAPA donde es
 * el responsable; las demás de su faena no existen para él.
 */
export function capaViewIsOwnOnly(permissions: readonly string[]): boolean {
  if (!permissions.includes("prevention:capa:complete")) return false
  return !["manage", "verify", "close", "reconcile", "override_segregation"]
    .some((name) => permissions.includes(`prevention:capa:${name}`))
}
