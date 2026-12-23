import { createHash } from "node:crypto"
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { db, type DB, type Tx } from "@/db"
import {
  auditLog,
  preventionEmergencyContacts,
  preventionEmergencyDrillEvidence,
  preventionEmergencyDrillSlots,
  preventionEmergencyDrills,
  preventionEmergencyPlans,
  preventionEmergencyResources,
  preventionEmergencyRoles,
  preventionEmergencyScenarios,
  preventionEmergencyScenarioTypes,
  preventionRiskEntries,
  preventionRiskMatrices,
  users,
  workers,
  worksites,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { recordModuleHistory } from "@/lib/audit"
import { nextCodeTx } from "@/lib/code-sequences"
import { nanoid } from "@/lib/id"
import {
  assessDrillCompletion,
  assessMissingScenarios,
  assessPlanReadiness,
  EMERGENCY_CONTACT_ROLE_CODES,
  emergencyContactRoleLabel,
  minimumScenarioCoverage,
  PLAN_DIFFUSION_MEDIA,
  resolveParticipantsCount,
  VEP_VALUES,
  vepFromRisk,
} from "@/lib/prevention/emergency"
import { claimPreventionEvidenceUpload, PreventionEvidenceError } from "@/lib/services/prevention-evidence-upload"
import type { EmergencyQuickFilter } from "@/lib/prevention/emergency-list-filters"
import { DRILL_PDTP_ACTIVITY_NUMBER } from "@/lib/prevention/program-slots-2026"
import { createCapaActionWithClient } from "@/lib/services/prevention-capa"
import { onEmergencyDrillCompleted, onEmergencyPlanApproved } from "@/lib/services/pdtp-adapters/pdtp-accreditation-connectors"
import { replacePdtpAccreditationBindings, resolvePdtpAccreditationTarget } from "@/lib/services/pdtp/accreditation-bindings"
import { hasPdtpAccreditationTarget } from "@/lib/services/pdtp/instrument-links-contract"
import { propagateSlotStatusToPdtp, slotPdtpDeclaration } from "@/lib/services/pdtp-adapters/slot-deviation-connector"
import { recordPdtpFulfillmentRevocation } from "@/lib/services/pdtp/fulfillment"
import { getUserIdsWithPermission } from "@/lib/services/notification-targeting"
import { createNotifications } from "@/lib/services/notifications"
import { codeYear, todayInChile } from "@/lib/utils"
import { validateFileBuffer, MimeType } from "@/lib/file-validation"
import { generateStorageName } from "@/lib/services/prevention-documents/utils"
import { mkdirp, removeFile, writeBuffer } from "@/lib/storage/helpers"
import {
  createPreventionDrillEvidencePath,
  resolvePreventionDrillEvidenceDir,
  resolveStorageFile,
} from "@/lib/storage/config"

type Client = DB | Tx

export interface EmergencyAccess {
  userId: string
  scope: WorksiteScope
  permissions: readonly string[]
}

/**
 * Error de dominio con mensaje pensado para el usuario: `run()` en
 * `app/(app)/prevencion/emergencias/actions.ts` devuelve SU mensaje tal cual y
 * manda cualquier otro error a `unexpectedActionError`, que loguea y responde
 * genérico para no filtrar detalles de driver o SQL al navegador. Mismo
 * contrato que `CampaignDomainError` en prevention-campaigns.ts.
 *
 * La regla para elegir cuál lanzar: si el mensaje le dice al usuario qué hacer
 * (no encontrado, versión desactualizada, estado que no admite la operación,
 * datos que no cumplen una regla), es de dominio. Si describe algo que no
 * debería poder ocurrir —un INSERT ... RETURNING que no devuelve fila—, es un
 * `Error` común: al usuario no le sirve el detalle y al operador sí el log.
 */
export class EmergencyDomainError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "EmergencyDomainError"
  }
}

const NOT_FOUND = "Registro de emergencia no encontrado o fuera de alcance."

function nowIso() {
  return new Date().toISOString()
}

function scopeAllows(scope: WorksiteScope, worksiteId: string) {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function requireAccess(access: EmergencyAccess, permission: string, worksiteId?: string) {
  if (!access.permissions.includes(permission) || (worksiteId && !scopeAllows(access.scope, worksiteId))) {
    throw new EmergencyDomainError(NOT_FOUND)
  }
}

function scopeCondition(scope: WorksiteScope, column: AnyPgColumn) {
  if (scope.mode === "all") return undefined
  if (scope.mode === "none" || scope.ids.length === 0) return sql`false`
  return inArray(column, scope.ids)
}

function emergencyPlanQuickFilterWhere(filter: EmergencyQuickFilter | undefined) {
  if (filter === "approved") return eq(preventionEmergencyPlans.status, "approved")
  if (filter === "draft") return eq(preventionEmergencyPlans.status, "draft")
  return undefined
}

function emergencyDrillQuickFilterWhere(filter: EmergencyQuickFilter | undefined) {
  if (filter === "completed") return eq(preventionEmergencyDrills.status, "completed")
  if (filter === "needs_improvement") return eq(preventionEmergencyDrills.outcome, "needs_improvement")
  return undefined
}

async function history(client: Client, args: {
  entityType: string
  entityId: string
  worksiteId?: string | null
  changeType: string
  reason: string
  beforeState?: unknown
  afterState?: unknown
  actorUserId?: string | null
}) {
  await recordModuleHistory(client, {
    module: "emergency",
    entityType: args.entityType,
    entityId: args.entityId,
    worksiteId: args.worksiteId ?? null,
    changeType: args.changeType,
    reason: args.reason,
    beforeState: "beforeState" in args ? (args as { beforeState?: unknown }).beforeState : undefined,
    afterState: args.afterState,
    actorUserId: args.actorUserId ?? null,
  })
}

/* ── Plan ─────────────────────────────────────────────────────────────────── */

// Exportado para que la Server Action (createEmergencyPlanAction) pueda
// validar en el boundary con `parseZ` antes de invocar este servicio —
// misma forma, sin duplicar el schema.
export const planSchema = z.object({
  worksiteId: z.string().min(1),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(5000).nullable().optional(),
})

export async function createEmergencyPlan(input: unknown, access: EmergencyAccess) {
  const data = planSchema.parse(input)
  requireAccess(access, "prevention:emergency:manage", data.worksiteId)

  // La faena admite un solo plan no archivado. El índice parcial
  // `prevention_emergency_plan_active_worksite_unique` es quien lo sostiene y
  // sigue siendo la red de seguridad ante una carrera, pero fallaría con un
  // error del driver: aquí se traduce a un mensaje que dice qué hacer.
  const [vigente] = await db.select({ code: preventionEmergencyPlans.code })
    .from(preventionEmergencyPlans)
    .where(and(
      eq(preventionEmergencyPlans.worksiteId, data.worksiteId),
      sql`${preventionEmergencyPlans.status} <> 'archived'`,
    )).limit(1)
  if (vigente) throw new EmergencyDomainError(`La faena ya tiene el plan ${vigente.code} vigente. Archívalo para emitir el siguiente.`)

  // Serie correlativa por año (PE-2026-0001). Se reserva DESPUÉS de la validación
  // de arriba para que un rechazo por plan vigente no consuma número, y en la
  // misma transacción que el insert y su bitácora.
  return db.transaction(async (tx) => {
    const code = await nextCodeTx(tx, "PE", codeYear())
    const [created] = await tx.insert(preventionEmergencyPlans).values({
      id: `pemgp-${nanoid()}`,
      worksiteId: data.worksiteId,
      code,
      title: data.title,
      description: data.description ?? null,
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo crear el plan de emergencia.")
    await history(tx, { entityType: "plan", entityId: created.id, worksiteId: data.worksiteId, changeType: "created", reason: `Plan creado: ${data.title}`, afterState: created, actorUserId: access.userId })
    return created
  })
}

/**
 * Carga el plan y exige que siga abierto a cambios.
 *
 * Un plan aprobado es el documento que se ejecuta: si se le siguen agregando
 * escenarios, roles, recursos y contactos, lo aprobado deja de ser lo vigente.
 * Se congela con la misma regla que `publishDocumentVersion` —inmutable una vez
 * publicado, se cambia emitiendo la versión siguiente— y no con el
 * `contentDigest` del PDTP: esa huella existe para proteger la ventana de
 * revisión multipaso (in_review → JDPR → legal → active) donde el contenido
 * debe quedar clavado entre firmas. Aquí la aprobación es un solo acto
 * (draft → approved) y no hay ventana que proteger; una huella sería una
 * columna y un hash defendiendo un hueco inexistente.
 *
 * La "versión nueva" es el plan siguiente: se archiva el vigente
 * (`archiveEmergencyPlan`), lo que libera el índice parcial de un plan activo
 * por faena, y se crea el que lo reemplaza.
 */
export async function loadEditablePlan(tx: Tx, planId: string, access: EmergencyAccess) {
  const [plan] = await tx.select().from(preventionEmergencyPlans).where(eq(preventionEmergencyPlans.id, planId)).limit(1)
  if (!plan) throw new EmergencyDomainError(NOT_FOUND)
  requireAccess(access, "prevention:emergency:manage", plan.worksiteId)
  if (plan.status === "approved") {
    throw new EmergencyDomainError("El plan está aprobado y su contenido quedó congelado. Archívalo y emite el plan siguiente para modificarlo.")
  }
  if (plan.status !== "draft") throw new EmergencyDomainError("Un plan archivado no admite cambios.")
  return plan
}

const scenarioSchema = z.object({
  planId: z.string().min(1),
  type: z.string().trim().min(1).max(120),
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().max(3000).nullable().optional(),
  responseProcedure: z.string().trim().min(10).max(10_000),
  /** RIE-12: riesgo de la MIPER que origina el escenario y su VEP (P × C). */
  riskEntryId: z.string().min(1).nullable().optional(),
  vep: z.number().int().refine((value) => (VEP_VALUES as readonly number[]).includes(value), "El VEP es 1, 2, 4, 8 o 16.").nullable().optional(),
})

export async function addEmergencyScenario(input: unknown, access: EmergencyAccess) {
  const data = scenarioSchema.parse(input)
  return db.transaction(async (tx) => {
    const plan = await loadEditablePlan(tx, data.planId, access)
    const [scenarioType] = await tx.select({ label: preventionEmergencyScenarioTypes.label, isActive: preventionEmergencyScenarioTypes.isActive })
      .from(preventionEmergencyScenarioTypes)
      .where(eq(preventionEmergencyScenarioTypes.code, data.type))
      .limit(1)
    if (!scenarioType?.isActive) throw new EmergencyDomainError("El tipo de escenario no existe o está inactivo.")

    // RIE-12: el VEP sale del riesgo de la MIPER cuando éste tiene probabilidad y
    // consecuencia; sólo si no los tiene se acepta el que escribió la persona.
    let vep: number | null = data.vep ?? null
    if (data.riskEntryId) {
      const [risk] = await tx.select({ probability: preventionRiskEntries.probability, consequence: preventionRiskEntries.consequence })
        .from(preventionRiskEntries)
        .innerJoin(preventionRiskMatrices, eq(preventionRiskEntries.matrixId, preventionRiskMatrices.id))
        .where(and(eq(preventionRiskEntries.id, data.riskEntryId), eq(preventionRiskMatrices.worksiteId, plan.worksiteId)))
        .limit(1)
      if (!risk) throw new EmergencyDomainError("El riesgo de la MIPER no pertenece a la faena del plan.")
      vep = vepFromRisk(risk.probability, risk.consequence) ?? vep
    }

    const [created] = await tx.insert(preventionEmergencyScenarios).values({
      id: `pemgs-${nanoid()}`,
      planId: data.planId,
      type: data.type,
      typeLabelSnapshot: scenarioType.label,
      title: data.title,
      description: data.description ?? null,
      responseProcedure: data.responseProcedure,
      riskEntryId: data.riskEntryId ?? null,
      vep,
    }).returning()
    if (!created) throw new Error("No se pudo agregar el escenario.")
    await history(tx, { entityType: "scenario", entityId: created.id, worksiteId: plan.worksiteId, changeType: "added", reason: data.title, afterState: created, actorUserId: access.userId })
    return created
  })
}

const roleSchema = z.object({
  planId: z.string().min(1),
  roleName: z.string().trim().min(2).max(120),
  assigneeWorkerId: z.string().min(1),
  backupWorkerId: z.string().min(1).nullable().optional(),
})

export async function addEmergencyRole(input: unknown, access: EmergencyAccess) {
  const data = roleSchema.parse(input)
  return db.transaction(async (tx) => {
    const plan = await loadEditablePlan(tx, data.planId, access)

    const [assignee] = await tx.select().from(workers).where(eq(workers.id, data.assigneeWorkerId)).limit(1)
    if (!assignee || !assignee.isActive) throw new EmergencyDomainError("La persona titular no existe o está inactiva.")
    if (assignee.worksiteId !== plan.worksiteId) throw new EmergencyDomainError("El titular del rol debe pertenecer a la faena del plan.")
    if (data.backupWorkerId) {
      const [backup] = await tx.select().from(workers).where(eq(workers.id, data.backupWorkerId)).limit(1)
      if (!backup || !backup.isActive) throw new EmergencyDomainError("La persona de reemplazo no existe o está inactiva.")
      if (backup.worksiteId !== plan.worksiteId) throw new EmergencyDomainError("El reemplazo del rol debe pertenecer a la faena del plan.")
    }

    const [created] = await tx.insert(preventionEmergencyRoles).values({
      id: `pemgr-${nanoid()}`,
      planId: data.planId,
      roleName: data.roleName,
      assigneeWorkerId: data.assigneeWorkerId,
      backupWorkerId: data.backupWorkerId ?? null,
    }).returning()
    if (!created) throw new Error("No se pudo agregar el rol.")
    await history(tx, { entityType: "role", entityId: created.id, worksiteId: plan.worksiteId, changeType: "added", reason: data.roleName, afterState: created, actorUserId: access.userId })
    return created
  })
}

const resourceSchema = z.object({
  planId: z.string().min(1),
  name: z.string().trim().min(2).max(200),
  kind: z.string().trim().min(2).max(120),
  location: z.string().trim().min(2).max(300),
  serialNumber: z.string().trim().max(120).nullable().optional(),
  lastInspectedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  nextInspectionAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  /** Vencimiento del equipo (carga del extintor, caducidad del botiquín).
   *  Distinto de la próxima inspección: un extintor recién inspeccionado
   *  puede estar con la carga vencida. */
  expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
})

export async function addEmergencyResource(input: unknown, access: EmergencyAccess) {
  const data = resourceSchema.parse(input)
  return db.transaction(async (tx) => {
    const plan = await loadEditablePlan(tx, data.planId, access)

    const [created] = await tx.insert(preventionEmergencyResources).values({
      id: `pemgre-${nanoid()}`,
      // El equipo pertenece a la faena; el plan es sólo el documento que lo
      // declara. Archivar un plan ya no borra el inventario.
      worksiteId: plan.worksiteId,
      planId: data.planId,
      name: data.name,
      kind: data.kind,
      location: data.location,
      serialNumber: data.serialNumber ?? null,
      lastInspectedAt: data.lastInspectedAt ?? null,
      nextInspectionAt: data.nextInspectionAt ?? null,
      expiresAt: data.expiresAt ?? null,
    }).returning()
    if (!created) throw new Error("No se pudo agregar el recurso.")
    await history(tx, { entityType: "resource", entityId: created.id, worksiteId: plan.worksiteId, changeType: "added", reason: data.name, afterState: created, actorUserId: access.userId })
    return created
  })
}

const updateResourceSchema = resourceSchema.omit({ planId: true }).extend({
  resourceId: z.string().min(1),
  status: z.enum(["operational", "needs_maintenance", "out_of_service"]),
})

/**
 * El inventario era de sólo alta: no había forma de registrar que el extintor
 * se recargó ni de dar de baja el que se retiró, así que el módulo no podía
 * apagar sus propias alertas y un equipo vencido quedaba para siempre en
 * `getPreventionAttention`.
 *
 * Se actualiza contra la FAENA del equipo, no contra el plan: el equipo
 * pertenece a la faena (ver el comentario de la tabla) y mantenerlo no cambia
 * el documento aprobado, así que esto sigue disponible con el plan aprobado o
 * archivado. Dar de baja es `status: "out_of_service"`, no borrar la fila: la
 * ficha y su historial se conservan.
 *
 * Sin CAS: la tabla no tiene `version` y una ficha de inventario la edita una
 * persona a la vez. Si dos ediciones simultáneas llegaran a importar, se agrega
 * `version` y se sigue el patrón de planes y simulacros.
 */
export async function updateEmergencyResource(input: unknown, access: EmergencyAccess) {
  const data = updateResourceSchema.parse(input)
  return db.transaction(async (tx) => {
    const [resource] = await tx.select().from(preventionEmergencyResources).where(eq(preventionEmergencyResources.id, data.resourceId)).limit(1)
    if (!resource) throw new EmergencyDomainError(NOT_FOUND)
    requireAccess(access, "prevention:emergency:manage", resource.worksiteId)

    const now = nowIso()
    const [updated] = await tx.update(preventionEmergencyResources).set({
      name: data.name,
      kind: data.kind,
      location: data.location,
      serialNumber: data.serialNumber ?? null,
      lastInspectedAt: data.lastInspectedAt ?? null,
      nextInspectionAt: data.nextInspectionAt ?? null,
      expiresAt: data.expiresAt ?? null,
      status: data.status,
      updatedAt: now,
    }).where(eq(preventionEmergencyResources.id, resource.id)).returning()
    if (!updated) throw new Error("No se pudo actualizar el recurso.")

    const decommissioned = data.status === "out_of_service" && resource.status !== "out_of_service"
    await history(tx, {
      entityType: "resource",
      entityId: resource.id,
      worksiteId: resource.worksiteId,
      changeType: decommissioned ? "decommissioned" : "updated",
      reason: decommissioned ? `Baja del equipo: ${data.name}` : `Actualización del equipo: ${data.name}`,
      beforeState: resource,
      afterState: updated,
      actorUserId: access.userId,
    })
    return updated
  })
}

const contactSchema = z.object({
  planId: z.string().min(1),
  name: z.string().trim().min(2).max(200),
  org: z.string().trim().min(2).max(200),
  role: z.string().trim().max(120).nullable().optional(),
  /** RIE-13: rol tipificado (mandante, organismo administrador, bomberos…). */
  roleCode: z.enum(EMERGENCY_CONTACT_ROLE_CODES).nullable().optional(),
  /** Última vez que se intercambió el plan con ese contacto (coordinación con el mandante, art. 20 DS 44). */
  lastPlanExchangeOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  phone: z.string().trim().min(3).max(60),
}).superRefine((value, ctx) => {
  if (value.lastPlanExchangeOn && value.lastPlanExchangeOn > todayInChile()) {
    ctx.addIssue({ code: "custom", path: ["lastPlanExchangeOn"], message: "El intercambio del plan no puede estar en el futuro." })
  }
})

export async function addEmergencyContact(input: unknown, access: EmergencyAccess) {
  const data = contactSchema.parse(input)
  return db.transaction(async (tx) => {
    const plan = await loadEditablePlan(tx, data.planId, access)

    const [created] = await tx.insert(preventionEmergencyContacts).values({
      id: `pemgc-${nanoid()}`,
      planId: data.planId,
      name: data.name,
      org: data.org,
      role: data.role?.trim() || (data.roleCode && data.roleCode !== "otro" ? emergencyContactRoleLabel(data.roleCode) : null),
      roleCode: data.roleCode ?? null,
      lastPlanExchangeOn: data.lastPlanExchangeOn ?? null,
      phone: data.phone,
    }).returning()
    if (!created) throw new Error("No se pudo agregar el contacto.")
    await history(tx, { entityType: "contact", entityId: created.id, worksiteId: plan.worksiteId, changeType: "added", reason: `${data.name} · ${data.org}`, afterState: created, actorUserId: access.userId })
    return created
  })
}

const approvePlanSchema = z.object({
  planId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  /** RIE-12: «No aplica en esta faena porque…» cuando faltan escenarios mínimos de Chome. */
  missingScenariosJustification: z.string().trim().max(2000).nullable().optional(),
})

/**
 * Aprobar exige que el plan ya declare al menos un escenario y un rol de
 * organigrama (assessPlanReadiness), y que quien aprueba no sea quien creó
 * el plan: la misma segregación que ya rige la aprobación de permisos de
 * trabajo y plantillas de inspección.
 */
export async function approveEmergencyPlan(input: unknown, access: EmergencyAccess) {
  const data = approvePlanSchema.parse(input)
  let accreditation: Parameters<typeof onEmergencyPlanApproved>[0] | null = null
  const result = await db.transaction(async (tx) => {
    const [plan] = await tx.select().from(preventionEmergencyPlans).where(eq(preventionEmergencyPlans.id, data.planId)).limit(1)
    if (!plan) throw new EmergencyDomainError(NOT_FOUND)
    requireAccess(access, "prevention:emergency:approve", plan.worksiteId)
    if (plan.version !== data.expectedVersion) throw new EmergencyDomainError("El plan cambió mientras lo editabas. Recarga y reintenta.")
    if (plan.status === "approved") throw new EmergencyDomainError("El plan ya está aprobado.")
    if (plan.status === "archived") throw new EmergencyDomainError("Un plan archivado no puede aprobarse.")
    if (plan.createdByUserId === access.userId) throw new EmergencyDomainError("Quien crea el plan no puede aprobarlo. Pide a otra persona con el permiso de aprobar planes de emergencia que lo apruebe.")

    const [scenarios, roles] = await Promise.all([
      tx.select({ id: preventionEmergencyScenarios.id, type: preventionEmergencyScenarios.type }).from(preventionEmergencyScenarios).where(eq(preventionEmergencyScenarios.planId, plan.id)),
      tx.select({ id: preventionEmergencyRoles.id }).from(preventionEmergencyRoles).where(eq(preventionEmergencyRoles.planId, plan.id)),
    ])
    const readiness = assessPlanReadiness({ scenarios, roles })
    if (!readiness.ready) throw new EmergencyDomainError(readiness.blockers.join(" "))

    // RIE-12: bloqueo blando. Aprobar sin los escenarios mínimos de Chome exige
    // dejar por escrito por qué no aplican; la justificación queda en la
    // bitácora de la aprobación (el plan no tiene columna propia).
    const coverage = assessMissingScenarios(scenarios.map((scenario) => scenario.type), data.missingScenariosJustification)
    if (coverage.blocker) throw new EmergencyDomainError(coverage.blocker)

    const now = nowIso()
    const [updated] = await tx.update(preventionEmergencyPlans).set({
      status: "approved",
      approvedByUserId: access.userId,
      approvedAt: now,
      version: plan.version + 1,
      updatedAt: now,
    }).where(and(
      eq(preventionEmergencyPlans.id, plan.id),
      eq(preventionEmergencyPlans.version, data.expectedVersion),
    )).returning()
    if (!updated) throw new EmergencyDomainError("El plan cambió mientras lo editabas. Recarga y reintenta.")
    await history(tx, { entityType: "plan", entityId: plan.id, worksiteId: plan.worksiteId, changeType: "approved", reason: coverage.missing.length > 0 ? `Plan aprobado sin escenarios mínimos: ${data.missingScenariosJustification!.trim()}` : "Plan aprobado", beforeState: plan, afterState: { ...updated, missingScenarios: coverage.missing.map((item) => item.code), missingScenariosJustification: coverage.missing.length > 0 ? data.missingScenariosJustification!.trim() : null }, actorUserId: access.userId })

    // N°83 del PDTP ("Plan emergencia por cada amenaza"). La cantidad son los
    // escenarios, no el plan: el programa la planifica por amenaza (D13), y la
    // aprobación ya exigió que haya al menos uno. Se dispara después del commit.
    accreditation = {
      actorUserId: access.userId,
      planId: plan.id,
      worksiteId: plan.worksiteId,
      planCode: plan.code,
      approvedAt: updated.approvedAt ?? now,
      scenarioCount: scenarios.length,
    }
    return updated
  })

  if (accreditation) await onEmergencyPlanApproved(accreditation)
  return result
}

/**
 * Declara qué actividades del programa anual acredita un simulacro de este plan
 * (EMERGENCIAS-05).
 *
 * `pdtpActivityNumbers` existía en la tabla desde el principio pero NADIE lo
 * escribía: `completeEmergencyDrill` lo leía, encontraba `null` y salía por la
 * rama vacía, así que ningún simulacro acreditó jamás la N°84 del catálogo 2026
 * ("Simulacros", clasificada `enganche`). Mismo defecto y misma cura que en
 * plantillas de inspección (`setInspectionTemplatePdtpActivities`): se cablea el
 * escritor, no se borra el conector.
 *
 * A diferencia de las plantillas, esto NO se restringe al borrador. El plan se
 * congela al aprobarse (`loadEditablePlan`), pero los simulacros sólo existen
 * sobre un plan APROBADO: limitar el cableado al borrador dejaría el conector
 * muerto justo en los planes que ejecutan simulacros. Y vale el mismo argumento
 * que en inspecciones —el cableado al PDTP no es contenido del documento: no
 * cambia qué escenarios, roles ni contactos declara el plan aprobado—. Un plan
 * archivado sí queda fuera: ya no ejecuta nada.
 */
const setPlanPdtpActivitiesSchema = z.object({
  planId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  pdtpActivityNumbers: z.array(z.number().int().positive()).max(20),
  catalogActivityIds: z.array(z.string().min(1)).max(20).optional(),
})

export async function setEmergencyPlanPdtpActivities(input: unknown, access: EmergencyAccess) {
  const data = setPlanPdtpActivitiesSchema.parse(input)
  return db.transaction(async (tx) => {
    const [plan] = await tx.select().from(preventionEmergencyPlans).where(eq(preventionEmergencyPlans.id, data.planId)).limit(1)
    if (!plan) throw new EmergencyDomainError(NOT_FOUND)
    requireAccess(access, "prevention:emergency:manage", plan.worksiteId)
    if (plan.version !== data.expectedVersion) throw new EmergencyDomainError("El plan cambió mientras lo editabas. Recarga y reintenta.")
    if (plan.status === "archived") throw new EmergencyDomainError("Un plan archivado no admite cambios.")

    /*
     * Con identidades cableadas los números dejan de ser configuración y
     * quedan como snapshot histórico: `resolvePdtpAccreditationTarget` sólo
     * cae a ellos si la fuente no tiene binding, así que son la red de un
     * rollback anterior al segundo despliegue. Una selección vacía sí los
     * apaga, o el fallback reviviría lo que el usuario destildó.
     */
    const numbers = data.catalogActivityIds && data.catalogActivityIds.length > 0
      ? (Array.isArray(plan.pdtpActivityNumbers) ? plan.pdtpActivityNumbers : null)
      : data.pdtpActivityNumbers.length > 0
        ? [...new Set(data.pdtpActivityNumbers)].sort((a, b) => a - b)
        : null
    if (data.catalogActivityIds) await replacePdtpAccreditationBindings({ sourceType: "emergencia", sourceId: plan.id, eventType: "complete_drill", catalogActivityIds: data.catalogActivityIds, updatedByUserId: access.userId }, tx)
    const now = nowIso()
    const [updated] = await tx.update(preventionEmergencyPlans).set({
      pdtpActivityNumbers: numbers,
      version: plan.version + 1,
      updatedAt: now,
    }).where(and(
      eq(preventionEmergencyPlans.id, plan.id),
      eq(preventionEmergencyPlans.version, data.expectedVersion),
    )).returning()
    if (!updated) throw new EmergencyDomainError("El plan cambió mientras lo editabas. Recarga y reintenta.")
    await history(tx, {
      entityType: "plan", entityId: plan.id, worksiteId: plan.worksiteId, changeType: "pdtp_activities_set",
      // El historial nombra lo que se cableó. Repetir el snapshot conservado
      // haría creer que el número fue la decisión de este cambio.
      reason: data.catalogActivityIds
        ? (data.catalogActivityIds.length > 0
          ? `Los simulacros acreditan las identidades de catálogo ${data.catalogActivityIds.join(", ")}`
          : "Los simulacros no acreditan ninguna actividad PDTP")
        : numbers ? `Los simulacros acreditan las actividades PDTP ${numbers.join(", ")}` : "Los simulacros no acreditan ninguna actividad PDTP",
      beforeState: plan, afterState: updated, actorUserId: access.userId,
    })
    return updated
  })
}

const diffusionSchema = z.object({
  planId: z.string().min(1),
  diffusedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de difusión inválida."),
  medium: z.enum(PLAN_DIFFUSION_MEDIA),
  /** Respaldo subido a la plataforma (dominio `emergency`): lista de asistencia, correo o foto del panel. */
  evidencePath: z.string().min(1, "Adjunta el respaldo de la difusión."),
})

/**
 * Deja constancia de la difusión del plan a las personas trabajadoras (RIE-13;
 * arts. 15 y 19 DS 44). Sólo un plan aprobado se difunde. No cambia el
 * contenido congelado del plan, así que no sube la versión: es un registro
 * sobre el documento, y volver a registrarlo reemplaza la constancia anterior
 * (la bitácora conserva la previa).
 */
export async function recordEmergencyPlanDiffusion(input: unknown, access: EmergencyAccess) {
  const data = diffusionSchema.parse(input)
  return db.transaction(async (tx) => {
    const [plan] = await tx.select().from(preventionEmergencyPlans).where(eq(preventionEmergencyPlans.id, data.planId)).for("update").limit(1)
    if (!plan) throw new EmergencyDomainError(NOT_FOUND)
    requireAccess(access, "prevention:emergency:manage", plan.worksiteId)
    if (plan.status !== "approved") throw new EmergencyDomainError("Sólo un plan aprobado se difunde a las personas trabajadoras.")
    if (data.diffusedOn > todayInChile()) throw new EmergencyDomainError("La difusión no puede estar en el futuro.")
    if (plan.approvedAt && data.diffusedOn < todayInChile(new Date(plan.approvedAt))) {
      throw new EmergencyDomainError("La difusión no puede ser anterior a la aprobación del plan.")
    }
    try {
      if (data.evidencePath !== plan.diffusionEvidencePath) {
        await claimPreventionEvidenceUpload(tx, { path: data.evidencePath, domain: "emergency", worksiteId: plan.worksiteId, userId: access.userId })
      }
    } catch (error) {
      if (error instanceof PreventionEvidenceError) throw new EmergencyDomainError(error.message)
      throw error
    }
    const [updated] = await tx.update(preventionEmergencyPlans).set({
      diffusedOn: data.diffusedOn,
      diffusionMedium: data.medium,
      diffusionEvidencePath: data.evidencePath,
      updatedAt: nowIso(),
    }).where(eq(preventionEmergencyPlans.id, plan.id)).returning()
    if (!updated) throw new Error("No se pudo registrar la difusión.")
    await history(tx, { entityType: "plan", entityId: plan.id, worksiteId: plan.worksiteId, changeType: "diffusion_recorded", reason: `Difusión del plan registrada (${data.medium})`, beforeState: plan, afterState: updated, actorUserId: access.userId })
    return updated
  })
}

/** El plan cuyo respaldo de difusión es este archivo, si está dentro del alcance de quien lo pide. */
export async function getPlanDiffusionEvidenceForDownload(storagePath: string, access: EmergencyAccess) {
  requireAccess(access, "prevention:emergency:view")
  const [plan] = await db.select({ id: preventionEmergencyPlans.id, worksiteId: preventionEmergencyPlans.worksiteId })
    .from(preventionEmergencyPlans)
    .where(eq(preventionEmergencyPlans.diffusionEvidencePath, storagePath))
    .limit(1)
  if (!plan || !scopeAllows(access.scope, plan.worksiteId)) return null
  return plan
}

const archivePlanSchema = z.object({
  planId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().min(10).max(1000),
})

/**
 * Sin archivado, el índice parcial `prevention_emergency_plan_active_worksite_unique`
 * (un plan no archivado por faena) dejaba a la faena con su primer plan para
 * siempre: no había forma de emitir el del año siguiente. Archivar libera el
 * índice y, junto con el congelamiento del plan aprobado, es el camino de
 * versión nueva del módulo.
 *
 * Exige el permiso de aprobar, no el de administrar: retirar de vigencia el
 * plan de emergencia de una faena pesa lo mismo que ponerlo en vigencia, y no
 * hace falta inventar un permiso nuevo para eso.
 */
export async function archiveEmergencyPlan(input: unknown, access: EmergencyAccess) {
  const data = archivePlanSchema.parse(input)
  return db.transaction(async (tx) => {
    const [plan] = await tx.select().from(preventionEmergencyPlans).where(eq(preventionEmergencyPlans.id, data.planId)).limit(1)
    if (!plan) throw new EmergencyDomainError(NOT_FOUND)
    requireAccess(access, "prevention:emergency:approve", plan.worksiteId)
    if (plan.version !== data.expectedVersion) throw new EmergencyDomainError("El plan cambió mientras lo editabas. Recarga y reintenta.")
    if (plan.status === "archived") throw new EmergencyDomainError("El plan ya está archivado.")

    const now = nowIso()
    const [updated] = await tx.update(preventionEmergencyPlans).set({
      status: "archived",
      version: plan.version + 1,
      updatedAt: now,
    }).where(and(
      eq(preventionEmergencyPlans.id, plan.id),
      eq(preventionEmergencyPlans.version, data.expectedVersion),
    )).returning()
    if (!updated) throw new EmergencyDomainError("El plan cambió mientras lo editabas. Recarga y reintenta.")
    await history(tx, { entityType: "plan", entityId: plan.id, worksiteId: plan.worksiteId, changeType: "archived", reason: data.reason, beforeState: plan, afterState: updated, actorUserId: access.userId })
    return updated
  })
}

/* ── Simulacros ───────────────────────────────────────────────────────────── */

/** Tolerancia de reloj para `executedAt` (ver `completeDrillSchema`). */
const FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000

const scheduleDrillSchema = z.object({
  planId: z.string().min(1),
  scenarioType: z.string().trim().min(1).max(120),
  scheduledFor: z.string().datetime({ offset: true }),
})

export async function scheduleEmergencyDrill(input: unknown, access: EmergencyAccess) {
  const data = scheduleDrillSchema.parse(input)
  return db.transaction(async (tx) => {
    const [plan] = await tx.select().from(preventionEmergencyPlans).where(eq(preventionEmergencyPlans.id, data.planId)).limit(1)
    if (!plan) throw new EmergencyDomainError(NOT_FOUND)
    requireAccess(access, "prevention:emergency:drill_execute", plan.worksiteId)
    if (plan.status !== "approved") throw new EmergencyDomainError("Sólo un plan aprobado puede programar simulacros.")
    const [scenarioType] = await tx.select({ label: preventionEmergencyScenarioTypes.label, isActive: preventionEmergencyScenarioTypes.isActive })
      .from(preventionEmergencyScenarioTypes)
      .where(eq(preventionEmergencyScenarioTypes.code, data.scenarioType))
      .limit(1)
    if (!scenarioType) throw new EmergencyDomainError("El tipo de escenario no existe.")
    if (!scenarioType.isActive) {
      const [declaredScenario] = await tx.select({ id: preventionEmergencyScenarios.id })
        .from(preventionEmergencyScenarios)
        .where(and(
          eq(preventionEmergencyScenarios.planId, plan.id),
          eq(preventionEmergencyScenarios.type, data.scenarioType),
        ))
        .limit(1)
      if (!declaredScenario) throw new EmergencyDomainError("El tipo de escenario está inactivo para nuevos simulacros.")
    }

    const [created] = await tx.insert(preventionEmergencyDrills).values({
      id: `pemgd-${nanoid()}`,
      planId: data.planId,
      worksiteId: plan.worksiteId,
      scenarioType: data.scenarioType,
      scenarioTypeLabelSnapshot: scenarioType.label,
      scheduledFor: data.scheduledFor,
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo programar el simulacro.")
    await history(tx, { entityType: "drill", entityId: created.id, worksiteId: plan.worksiteId, changeType: "scheduled", reason: `Simulacro ${data.scenarioType} programado`, afterState: created, actorUserId: access.userId })
    return created
  })
}

const completeDrillSchema = z.object({
  drillId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  executedAt: z.string().datetime({ offset: true }),
  durationMinutes: z.number().int().positive().nullable().optional(),
  evacuationSeconds: z.number().int().positive().nullable().optional(),
  observations: z.string().trim().max(5000).nullable().optional(),
  outcome: z.enum(["satisfactory", "needs_improvement"]),
  /* La casilla del programa que este simulacro cumple. Opcional: un simulacro
   * extraordinario —el que se corre después de un incidente— no llena ninguna
   * casilla y no cuenta en el denominador. */
  slotId: z.string().min(1).nullable().optional(),
  /*
   * RIE-14 (art. 19 DS 44): quiénes participaron. Personas de la dotación de la
   * faena (por id: el nombre lo resuelve el servidor) y externos por nombre.
   * `participantsCount` cubre el simulacro con asistentes que no se nombraron.
   */
  participants: z.array(z.object({
    workerId: z.string().min(1).nullable().optional(),
    name: z.string().trim().max(200).optional(),
  })).max(500).optional(),
  participantsCount: z.number().int().positive().max(100_000).nullable().optional(),
  /** El simulacro simuló una emergencia real (art. 19 DS 44). */
  simulatesRealEmergency: z.boolean().optional(),
  responsibleUserId: z.string().min(1).nullable().optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  /*
   * EMG-001 (auditoría 2026-09-14) dejó `evidencePath` + checksum en la propia
   * fila, opcionales, con el argumento de que «hay simulacros cuyo respaldo es
   * el propio registro de participantes». Ese registro se retiró el 2026-09-19
   * —se escribía y nunca se leía—, así que el argumento ya no aplica y la
   * evidencia pasa a ser obligatoria, en su tabla 1:N y subida por su ruta,
   * igual que en capacitación. El gate vive en el servicio, no en este esquema.
   */
}).superRefine((value, ctx) => {
  if (value.outcome === "needs_improvement" && !value.targetDate) {
    ctx.addIssue({ code: "custom", path: ["targetDate"], message: "Un simulacro que requiere mejora necesita un plazo para la acción correctiva." })
  }
  // EMERGENCIAS-06: `executedAt` no tenía cota superior, así que un simulacro
  // podía quedar "realizado" el año que viene y acreditar una actividad del
  // PDTP con fecha futura (el motor usa `occurredAt` para ubicarla en el
  // período). Se compara como instante y no como texto: el schema admite
  // offset, y "…T20:00:00+02:00" es lexicográficamente mayor que "…T19:00:00Z"
  // siendo una hora ANTERIOR. La holgura absorbe el desfase entre el reloj del
  // navegador —que es quien calcula el instante— y el del servidor; no alcanza
  // para colar una fecha inventada. La cota inferior no se puede ver desde acá
  // —depende de la fila del simulacro— y va en el servicio.
  if (new Date(value.executedAt).getTime() > Date.now() + FUTURE_CLOCK_SKEW_MS) {
    ctx.addIssue({ code: "custom", path: ["executedAt"], message: "Un simulacro no puede haberse realizado en el futuro." })
  }
})

/**
 * Completar exige participantes registrados y resultado declarado
 * (assessDrillCompletion). Un resultado "requiere mejora" deriva su
 * hallazgo a CAPA común: el aprendizaje del simulacro queda con
 * responsable y plazo, no en un campo de texto.
 */
/* ── Evidencia del simulacro ──────────────────────────────────────────────
 * Copia deliberada del aparato de capacitación
 * (`uploadTrainingOccurrenceEvidence`): mismos límites, mismo cálculo de
 * sha256 en el servidor —el cliente nunca lo manda— y el mismo borrado del
 * archivo si la transacción falla, para no dejar huérfanos en disco.
 */
export const DRILL_EVIDENCE_MAX_FILE_SIZE = 25 * 1024 * 1024
export const DRILL_EVIDENCE_MAX_REQUEST_SIZE = DRILL_EVIDENCE_MAX_FILE_SIZE + 256 * 1024

export interface DrillEvidenceListItem {
  id: string
  fileName: string
  storagePath: string
  mimeType: string
  fileSizeBytes: number
  sha256: string
  state: string
  uploadedAt: string
}

export async function uploadEmergencyDrillEvidence(
  input: { drillId: string; fileName: string; fileSize: number; buffer: Uint8Array },
  access: EmergencyAccess,
): Promise<DrillEvidenceListItem> {
  const fileName = input.fileName.trim()
  if (!fileName || fileName.length > 255) throw new EmergencyDomainError("El nombre del archivo no es válido.")
  if (!Number.isSafeInteger(input.fileSize) || input.fileSize <= 0) {
    throw new EmergencyDomainError("El tamaño del archivo no es válido.")
  }
  if (input.fileSize > DRILL_EVIDENCE_MAX_FILE_SIZE) {
    throw new EmergencyDomainError(`El archivo supera el máximo permitido de ${Math.round(DRILL_EVIDENCE_MAX_FILE_SIZE / 1024 / 1024)} MB.`)
  }
  if (input.buffer.byteLength !== input.fileSize) {
    throw new EmergencyDomainError("El contenido del archivo no coincide con su tamaño declarado.")
  }

  // Se comprueba antes de escribir para no dejar el archivo huérfano, y de
  // nuevo dentro de la transacción para cerrar la carrera.
  const [preflight] = await db.select().from(preventionEmergencyDrills)
    .where(eq(preventionEmergencyDrills.id, input.drillId)).limit(1)
  if (!preflight) throw new EmergencyDomainError(NOT_FOUND)
  requireAccess(access, "prevention:emergency:drill_execute", preflight.worksiteId)
  if (preflight.status !== "scheduled") {
    throw new EmergencyDomainError("Sólo un simulacro programado admite evidencia nueva.")
  }

  const validation = validateFileBuffer(input.buffer, input.fileSize, MimeType.INSPECTION_DOCUMENT, fileName)
  if (validation.error) throw new EmergencyDomainError(validation.error)

  const storageName = generateStorageName(fileName)
  const relativePath = createPreventionDrillEvidencePath(storageName)
  const directory = resolvePreventionDrillEvidenceDir()
  const absolutePath = resolveStorageFile(directory, storageName)
  const sha256 = createHash("sha256").update(input.buffer).digest("hex")

  await mkdirp(directory)
  await writeBuffer(absolutePath, Buffer.from(input.buffer))

  try {
    return await db.transaction(async (tx) => {
      const [current] = await tx.select().from(preventionEmergencyDrills)
        .where(eq(preventionEmergencyDrills.id, input.drillId)).limit(1)
      if (!current || current.status !== "scheduled") {
        throw new EmergencyDomainError("Sólo un simulacro programado admite evidencia nueva.")
      }
      const [created] = await tx.insert(preventionEmergencyDrillEvidence).values({
        id: `pemgde-${nanoid()}`,
        drillId: input.drillId,
        fileName,
        storagePath: relativePath,
        mimeType: validation.mimeType,
        fileSizeBytes: input.fileSize,
        sha256,
        state: "active",
        uploadedByUserId: access.userId,
      }).returning()
      if (!created) throw new EmergencyDomainError("No se pudo guardar la evidencia.")
      await history(tx, {
        entityType: "drill",
        entityId: input.drillId,
        worksiteId: current.worksiteId,
        changeType: "evidence_added",
        reason: `Evidencia adjuntada: ${fileName}`,
        afterState: { evidenceId: created.id, storagePath: relativePath, sha256 },
        actorUserId: access.userId,
      })
      return {
        id: created.id,
        fileName: created.fileName,
        storagePath: created.storagePath,
        mimeType: created.mimeType,
        fileSizeBytes: created.fileSizeBytes,
        sha256: created.sha256,
        state: created.state,
        uploadedAt: created.uploadedAt,
      }
    })
  } catch (error) {
    await removeFile(absolutePath)
    throw error
  }
}

/* ── Casillas del programa ────────────────────────────────────────────────
 * La casilla declara lo que el PDTP espera; el simulacro es el hecho. Se
 * cumple vinculando un simulacro completado, y se resuelve como no hecha o no
 * aplicable con un motivo, igual que el checklist de capacitación.
 */

const drillSlotStatusSchema = z.enum(["not_completed", "not_applicable"])

const drillSlotStatusInput = z.object({
  slotId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  status: drillSlotStatusSchema,
  observation: z.string().trim().max(3000).nullable().optional(),
  notApplicableReason: z.string().trim().max(1000).nullable().optional(),
}).superRefine((value, ctx) => {
  const reason = value.notApplicableReason?.trim() ?? ""
  if (value.status === "not_applicable" && reason.length < 10) {
    ctx.addIssue({ code: "custom", path: ["notApplicableReason"], message: "Explica por qué el simulacro no aplica en esta faena (al menos 10 caracteres)." })
  }
  if (value.status !== "not_applicable" && reason.length > 0) {
    ctx.addIssue({ code: "custom", path: ["notApplicableReason"], message: "El motivo de no aplicabilidad sólo corresponde al estado «no aplica»." })
  }
})

/**
 * Declara una casilla de simulacro como no hecha o no aplicable, y lo refleja
 * en la celda de la N°84 del PDTP en la misma transacción
 * (`slot-deviation-connector.ts`).
 */
export async function recordDrillSlotStatus(input: unknown, access: EmergencyAccess) {
  const data = drillSlotStatusInput.parse(input)
  return db.transaction(async (tx) => {
    const [slot] = await tx.select().from(preventionEmergencyDrillSlots)
      .where(eq(preventionEmergencyDrillSlots.id, data.slotId)).limit(1)
    if (!slot) throw new EmergencyDomainError(NOT_FOUND)
    requireAccess(access, "prevention:emergency:drill_execute", slot.worksiteId)
    if (slot.version !== data.expectedVersion) {
      throw new EmergencyDomainError("La casilla cambió mientras la editabas. Recarga y reintenta.")
    }
    if (slot.status === data.status) throw new EmergencyDomainError("La casilla ya tiene ese estado.")
    /* Una casilla cumplida no se corrige acá: el hecho es el simulacro, y
     * deshacerlo es cancelarlo, que ya revoca la acreditación. Dejar que esta
     * vía la desmarcara permitiría apagar el cumplimiento sin tocar el hecho. */
    if (slot.status === "completed") {
      throw new EmergencyDomainError("La casilla está cumplida por un simulacro: cancela el simulacro si hay que corregirla.")
    }

    const now = nowIso()
    const notApplicableReason = data.status === "not_applicable"
      ? (data.notApplicableReason?.trim() || null)
      : null
    const [updated] = await tx.update(preventionEmergencyDrillSlots).set({
      status: data.status,
      notApplicableAt: data.status === "not_applicable" ? now : null,
      notApplicableByUserId: data.status === "not_applicable" ? access.userId : null,
      notApplicableReason,
      observation: data.observation?.trim() || null,
      version: slot.version + 1,
      updatedAt: now,
    }).where(and(
      eq(preventionEmergencyDrillSlots.id, data.slotId),
      eq(preventionEmergencyDrillSlots.version, data.expectedVersion),
    )).returning()
    if (!updated) throw new EmergencyDomainError("La casilla cambió mientras la editabas. Recarga y reintenta.")

    await history(tx, {
      entityType: "drill_slot",
      entityId: slot.id,
      worksiteId: slot.worksiteId,
      changeType: "status_changed",
      reason: data.status === "not_applicable"
        ? `Casilla declarada no aplicable: ${notApplicableReason ?? "sin motivo"}`
        : "Casilla marcada como no hecha.",
      beforeState: slot,
      afterState: updated,
      actorUserId: access.userId,
    })

    const label = `de simulacro ${slot.slotKey}`
    await propagateSlotStatusToPdtp(tx, {
      source: { module: "emergencias", slotId: slot.id, label },
      worksiteId: slot.worksiteId,
      cell: { year: slot.year, month: slot.scheduledMonth, week: slot.scheduledWeek },
      activities: { activityNumbers: [DRILL_PDTP_ACTIVITY_NUMBER] },
      next: slotPdtpDeclaration(updated, label),
      previous: slotPdtpDeclaration(slot, label),
      userId: access.userId,
    })
    return updated
  })
}

/** La evidencia de un simulacro, con su faena, para servir la descarga bajo
 *  el alcance de quien la pide. Sin esto la ruta serviría cualquier archivo a
 *  cualquiera que adivinara el nombre. */
export async function getDrillEvidenceForDownload(storageName: string, access: EmergencyAccess) {
  const [row] = await db.select({
    evidence: preventionEmergencyDrillEvidence,
    worksiteId: preventionEmergencyDrills.worksiteId,
  })
    .from(preventionEmergencyDrillEvidence)
    .innerJoin(preventionEmergencyDrills, eq(preventionEmergencyDrills.id, preventionEmergencyDrillEvidence.drillId))
    .where(eq(preventionEmergencyDrillEvidence.storagePath, createPreventionDrillEvidencePath(storageName)))
    .limit(1)
  if (!row) return null
  if (!scopeAllows(access.scope, row.worksiteId)) return null
  return row
}

/** Los documentos se muestran en el navegador; el resto se descarga. */
export function drillEvidenceContentDisposition(mimeType: string): "inline" | "attachment" {
  return mimeType === "application/pdf" || mimeType.startsWith("image/") ? "inline" : "attachment"
}

export async function completeEmergencyDrill(input: unknown, access: EmergencyAccess) {
  const data = completeDrillSchema.parse(input)
  let accreditation: Parameters<typeof onEmergencyDrillCompleted>[0] | null = null
  const result = await db.transaction(async (tx) => {
    const [drill] = await tx.select().from(preventionEmergencyDrills).where(eq(preventionEmergencyDrills.id, data.drillId)).limit(1)
    if (!drill) throw new EmergencyDomainError(NOT_FOUND)
    requireAccess(access, "prevention:emergency:drill_execute", drill.worksiteId)
    if (drill.version !== data.expectedVersion) throw new EmergencyDomainError("El simulacro cambió mientras lo editabas. Recarga y reintenta.")
    if (drill.status !== "scheduled") throw new EmergencyDomainError("Sólo un simulacro programado puede completarse.")

    // EMERGENCIAS-06, cota inferior: el simulacro no pudo realizarse antes de la
    // fecha para la que se programó. Se elige `scheduledFor` y no `createdAt`
    // porque `scheduledFor` es libre —un simulacro ya ocurrido se registra
    // programándolo con su fecha real y completándolo—, así que `createdAt`
    // rechazaría el registro retroactivo legítimo. Y si el simulacro se adelantó
    // respecto de lo programado, el camino del módulo ya está decidido:
    // cancelar con motivo y volver a programar (ver `cancelEmergencyDrill`),
    // que deja traza de que la fecha se movió en vez de borrarla.
    if (new Date(data.executedAt).getTime() < new Date(drill.scheduledFor).getTime()) {
      throw new EmergencyDomainError("El simulacro no pudo realizarse antes de la fecha para la que fue programado. Si se adelantó, cancélalo con su motivo y prográmalo en la fecha real.")
    }

    /* El gate de que el simulacro realmente ocurrió. Hasta el 2026-09-19 era
     * «al menos un participante presente»; esa lista se escribía y nadie la
     * leía nunca, así que lo único que respaldaba el hecho era un dato que no
     * se consultaba. Ahora lo respalda el acta. */
    const activeEvidence = await tx.select().from(preventionEmergencyDrillEvidence)
      .where(and(
        eq(preventionEmergencyDrillEvidence.drillId, drill.id),
        eq(preventionEmergencyDrillEvidence.state, "active"),
      ))
      .orderBy(asc(preventionEmergencyDrillEvidence.uploadedAt))

    const readiness = assessDrillCompletion({
      activeEvidenceCount: activeEvidence.length,
      evacuationSeconds: data.evacuationSeconds ?? null,
      outcome: data.outcome,
    })
    if (!readiness.ready) throw new EmergencyDomainError(readiness.blockers.join(" "))

    // RIE-14: la nómina se resuelve en el servidor. Una persona de la dotación se
    // identifica por id (y debe ser de la faena del simulacro); un externo, por nombre.
    const workerIds = [...new Set((data.participants ?? []).map((item) => item.workerId).filter((id): id is string => Boolean(id)))]
    const workerRows = workerIds.length > 0
      ? await tx.select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName, worksiteId: workers.worksiteId })
          .from(workers).where(inArray(workers.id, workerIds))
      : []
    const workerById = new Map(workerRows.map((worker) => [worker.id, worker]))
    const participants: Array<{ workerId: string | null; name: string }> = []
    const seenWorkers = new Set<string>()
    for (const item of data.participants ?? []) {
      if (item.workerId) {
        if (seenWorkers.has(item.workerId)) continue
        const worker = workerById.get(item.workerId)
        if (!worker) throw new EmergencyDomainError("Una persona participante no existe.")
        if (worker.worksiteId !== drill.worksiteId) throw new EmergencyDomainError("Los participantes de dotación deben pertenecer a la faena del simulacro.")
        seenWorkers.add(item.workerId)
        participants.push({ workerId: worker.id, name: `${worker.lastName}, ${worker.firstName}` })
      } else {
        const name = item.name?.trim()
        if (!name || name.length < 2) throw new EmergencyDomainError("Cada participante externo necesita un nombre.")
        participants.push({ workerId: null, name })
      }
    }
    const participantsCount = resolveParticipantsCount(participants, data.participantsCount)

    let capaActionId: string | null = null
    if (data.outcome === "needs_improvement") {
      const capa = await createCapaActionWithClient(tx, {
        sourceType: "emergency",
        sourceId: drill.id,
        worksiteId: drill.worksiteId,
        finding: data.observations?.trim() || `Simulacro ${drill.scenarioType} requiere mejora`,
        actionDescription: `Corregir hallazgos del simulacro ${drill.scenarioType} del plan.`,
        responsibleUserId: data.responsibleUserId ?? null,
        priority: "medium",
        targetDate: data.targetDate!,
        evidenceRequired: true,
      }, access.userId)
      capaActionId = capa.id
    }

    const now = nowIso()
    const [updated] = await tx.update(preventionEmergencyDrills).set({
      status: "completed",
      executedAt: data.executedAt,
      durationMinutes: data.durationMinutes ?? null,
      evacuationSeconds: data.evacuationSeconds ?? null,
      observations: data.observations ?? null,
      outcome: data.outcome,
      participants: participants.length > 0 ? participants : null,
      participantsCount,
      simulatesRealEmergency: data.simulatesRealEmergency ?? false,
      capaActionId,
      version: drill.version + 1,
      updatedAt: now,
    }).where(and(
      eq(preventionEmergencyDrills.id, drill.id),
      eq(preventionEmergencyDrills.version, data.expectedVersion),
    )).returning()
    if (!updated) throw new EmergencyDomainError("El simulacro cambió mientras lo editabas. Recarga y reintenta.")
    await history(tx, { entityType: "drill", entityId: drill.id, worksiteId: drill.worksiteId, changeType: "completed", reason: `Resultado: ${data.outcome}`, beforeState: drill, afterState: updated, actorUserId: access.userId })

    /* La casilla se cumple en la misma transacción que el simulacro: si el
     * cierre se revierte, la casilla no puede quedar en verde sin hecho. */
    let plannedPeriod: { year: number; month: number; week: number } | undefined
    if (data.slotId) {
      const [slot] = await tx.select().from(preventionEmergencyDrillSlots)
        .where(eq(preventionEmergencyDrillSlots.id, data.slotId)).limit(1)
      if (!slot) throw new EmergencyDomainError("La casilla del programa no existe.")
      if (slot.worksiteId !== drill.worksiteId) {
        throw new EmergencyDomainError("La casilla pertenece a otra faena.")
      }
      if (slot.status === "completed") {
        throw new EmergencyDomainError("Esa casilla ya está cumplida por otro simulacro.")
      }
      await tx.update(preventionEmergencyDrillSlots).set({
        status: "completed",
        drillId: drill.id,
        completedAt: now,
        completedByUserId: access.userId,
        notApplicableAt: null,
        notApplicableByUserId: null,
        notApplicableReason: null,
        version: slot.version + 1,
        updatedAt: now,
      }).where(eq(preventionEmergencyDrillSlots.id, slot.id))
      /* La celda que se acredita es la que la casilla ya tenía planificada, no
       * la del mes en que el simulacro llegó registrado: uno completado tarde
       * no debe pagar un mes que no le corresponde. */
      plannedPeriod = { year: slot.year, month: slot.scheduledMonth, week: slot.scheduledWeek }
    }

    // Auto-acreditación PDTP: actividades del plan de emergencia. Se dispara
    // DESPUÉS del commit (ver abajo) para no dejar ejecuciones huérfanas si la
    // transacción se revierte.
    const [plan] = await tx.select({ pdtpActivityNumbers: preventionEmergencyPlans.pdtpActivityNumbers })
      .from(preventionEmergencyPlans).where(eq(preventionEmergencyPlans.id, drill.planId)).limit(1)
    const activityNumbers = Array.isArray(plan?.pdtpActivityNumbers) ? plan.pdtpActivityNumbers : []
    const target = await resolvePdtpAccreditationTarget({ sourceType: "emergencia", sourceId: drill.planId, eventType: "complete_drill", legacyActivityNumbers: activityNumbers }, tx)
    if (hasPdtpAccreditationTarget(target)) {
      accreditation = {
        drillId: drill.id,
        worksiteId: drill.worksiteId,
        executedAt: data.executedAt,
        ...target,
        ...(plannedPeriod ? { plannedPeriod } : {}),
        /* La acreditación referencia el acta real. El rótulo sintético
         * «Simulacro completado: <id>» desaparece porque ya no existe un camino
         * que cierre un simulacro sin evidencia. */
        evidencePath: activeEvidence[0]!.storagePath,
        // M0.4: quien completó el simulacro es quien lo valida; el motor sigue
        // exigiendo que el acta sea real para auto-aprobar.
        completedByUserId: access.userId,
      }
    }

    return updated
  })

  if (accreditation) await onEmergencyDrillCompleted(accreditation)

  return result
}

const cancelDrillSchema = z.object({
  drillId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().min(10).max(1000),
})

/**
 * Un simulacro programado que no se realizó quedaba colgado como "programado"
 * para siempre: no se podía cancelar ni reprogramar. Se cancela con motivo y no
 * se borra, igual que una convocatoria de CPHS (`cancelCommitteeMeeting`), para
 * que el simulacro fallido siga contando como hecho ocurrido.
 *
 * Reprogramar es cancelar y volver a programar: el estado "cancelled" con su
 * motivo deja la traza de por qué se movió, cosa que editar la fecha en su
 * lugar borraría.
 */
export async function cancelEmergencyDrill(input: unknown, access: EmergencyAccess) {
  const data = cancelDrillSchema.parse(input)
  let revocation: Parameters<typeof recordPdtpFulfillmentRevocation>[0] | null = null

  const updated = await db.transaction(async (tx) => {
    const [drill] = await tx.select().from(preventionEmergencyDrills).where(eq(preventionEmergencyDrills.id, data.drillId)).limit(1)
    if (!drill) throw new EmergencyDomainError(NOT_FOUND)
    requireAccess(access, "prevention:emergency:drill_execute", drill.worksiteId)
    if (drill.version !== data.expectedVersion) throw new EmergencyDomainError("El simulacro cambió mientras lo editabas. Recarga y reintenta.")
    // PRV-19 #8 (auditoría 2026-09-28): un simulacro completado también se
    // anula —mal registrado, de otra faena—; su acreditación de la N°84 se
    // revoca con el mismo motivo. Antes sólo se cancelaba uno programado y un
    // error de registro quedaba acreditado para siempre.
    if (drill.status !== "scheduled" && drill.status !== "completed") {
      throw new EmergencyDomainError("Sólo un simulacro programado o completado puede cancelarse.")
    }

    const now = nowIso()
    const [updated] = await tx.update(preventionEmergencyDrills).set({
      status: "cancelled",
      version: drill.version + 1,
      updatedAt: now,
    }).where(and(
      eq(preventionEmergencyDrills.id, drill.id),
      eq(preventionEmergencyDrills.version, data.expectedVersion),
    )).returning()
    if (!updated) throw new EmergencyDomainError("El simulacro cambió mientras lo editabas. Recarga y reintenta.")
    await history(tx, { entityType: "drill", entityId: drill.id, worksiteId: drill.worksiteId, changeType: "cancelled", reason: data.reason, beforeState: drill, afterState: updated, actorUserId: access.userId })

    /* Si el simulacro llenaba una casilla, la casilla vuelve a estar pendiente.
     * Sin esto quedaría cumplida apuntando a un simulacro cancelado: el
     * checklist mostraría verde sobre un hecho que se deshizo. */
    await tx.update(preventionEmergencyDrillSlots).set({
      status: "pending",
      drillId: null,
      completedAt: null,
      completedByUserId: null,
      updatedAt: now,
    }).where(eq(preventionEmergencyDrillSlots.drillId, drill.id))

    // Revertir la N°84 con el mismo `sourceId` (el propio drillId) que usó
    // `onEmergencyDrillCompleted`. Para uno programado no hay nada vivo que
    // revocar y la revocación es un no-op; para uno completado es la que
    // saca la N°84 del cumplimiento.
    revocation = {
      sourceType: "emergencia",
      sourceId: updated.id,
      worksiteId: drill.worksiteId,
      revokedBy: access.userId,
      reason: data.reason,
    }
    return updated
  })

  if (revocation) await recordPdtpFulfillmentRevocation(revocation)

  return updated
}

/* ── Consultas ────────────────────────────────────────────────────────────── */

export async function listEmergencyPlans(access: EmergencyAccess, opts?: { limit?: number; offset?: number }) {
  requireAccess(access, "prevention:emergency:view")
  const limit = Math.min(opts?.limit ?? 500, 500)
  const offset = opts?.offset ?? 0
  return db.select({
    plan: preventionEmergencyPlans,
    worksiteName: worksites.name,
    approverName: users.name,
    scenarios: sql<number>`(SELECT COUNT(*)::int FROM prevention_emergency_scenarios s WHERE s.plan_id = ${preventionEmergencyPlans.id})`,
    roles: sql<number>`(SELECT COUNT(*)::int FROM prevention_emergency_roles r WHERE r.plan_id = ${preventionEmergencyPlans.id})`,
    drills: sql<number>`(SELECT COUNT(*)::int FROM prevention_emergency_drills d WHERE d.plan_id = ${preventionEmergencyPlans.id})`,
  })
    .from(preventionEmergencyPlans)
    .innerJoin(worksites, eq(preventionEmergencyPlans.worksiteId, worksites.id))
    .leftJoin(users, eq(preventionEmergencyPlans.approvedByUserId, users.id))
    .where(scopeCondition(access.scope, preventionEmergencyPlans.worksiteId))
    .orderBy(asc(worksites.name))
    .limit(limit)
    .offset(offset)
}

export async function listEmergencyPlansPage(access: EmergencyAccess, opts?: {
  limit?: number
  offset?: number
  quickFilter?: EmergencyQuickFilter
}) {
  requireAccess(access, "prevention:emergency:view")
  const limit = Math.min(opts?.limit ?? 50, 500)
  const offset = opts?.offset ?? 0
  const where = and(
    scopeCondition(access.scope, preventionEmergencyPlans.worksiteId),
    emergencyPlanQuickFilterWhere(opts?.quickFilter),
  )
  const [rows, [totalRow2]] = await Promise.all([
    db.select({
      plan: preventionEmergencyPlans,
      worksiteName: worksites.name,
      approverName: users.name,
      scenarios: sql<number>`(SELECT COUNT(*)::int FROM prevention_emergency_scenarios s WHERE s.plan_id = ${preventionEmergencyPlans.id})`,
      roles: sql<number>`(SELECT COUNT(*)::int FROM prevention_emergency_roles r WHERE r.plan_id = ${preventionEmergencyPlans.id})`,
      drills: sql<number>`(SELECT COUNT(*)::int FROM prevention_emergency_drills d WHERE d.plan_id = ${preventionEmergencyPlans.id})`,
    })
      .from(preventionEmergencyPlans)
      .innerJoin(worksites, eq(preventionEmergencyPlans.worksiteId, worksites.id))
      .leftJoin(users, eq(preventionEmergencyPlans.approvedByUserId, users.id))
      .where(where)
      .orderBy(asc(worksites.name))
      .limit(limit)
      .offset(offset),
    db.select({ count: sql<number>`count(*)::int` }).from(preventionEmergencyPlans).where(where),
  ])
  return { rows, total: totalRow2?.count ?? 0, limit, offset }
}

export async function listEmergencyDrills(access: EmergencyAccess, opts?: { quickFilter?: EmergencyQuickFilter }) {
  requireAccess(access, "prevention:emergency:view")
  return db.select({
    drill: preventionEmergencyDrills,
    planTitle: preventionEmergencyPlans.title,
    worksiteName: worksites.name,
  })
    .from(preventionEmergencyDrills)
    .innerJoin(preventionEmergencyPlans, eq(preventionEmergencyDrills.planId, preventionEmergencyPlans.id))
    .innerJoin(worksites, eq(preventionEmergencyDrills.worksiteId, worksites.id))
    .where(and(
      scopeCondition(access.scope, preventionEmergencyDrills.worksiteId),
      emergencyDrillQuickFilterWhere(opts?.quickFilter),
    ))
    .orderBy(desc(preventionEmergencyDrills.scheduledFor))
    .limit(300)
}

export async function getEmergencyDashboardCounts(access: EmergencyAccess) {
  requireAccess(access, "prevention:emergency:view")
  const [plans, drills, resources] = await Promise.all([
    db.select({
      totalPlans: sql<number>`count(*)::int`,
      approvedPlans: sql<number>`count(*) filter (where ${preventionEmergencyPlans.status} = 'approved')::int`,
      draftPlans: sql<number>`count(*) filter (where ${preventionEmergencyPlans.status} = 'draft')::int`,
    }).from(preventionEmergencyPlans).where(scopeCondition(access.scope, preventionEmergencyPlans.worksiteId)),
    db.select({
      totalDrills: sql<number>`count(*)::int`,
      completedDrills: sql<number>`count(*) filter (where ${preventionEmergencyDrills.status} = 'completed')::int`,
      needsImprovementDrills: sql<number>`count(*) filter (where ${preventionEmergencyDrills.outcome} = 'needs_improvement')::int`,
    }).from(preventionEmergencyDrills).where(scopeCondition(access.scope, preventionEmergencyDrills.worksiteId)),
    // Hasta ahora nadie consultaba `nextInspectionAt`: era un campo que se
    // llenaba y nunca se miraba. Un extintor con la carga vencida no aparecía
    // en ninguna parte.
    db.select({
      totalResources: sql<number>`count(*)::int`,
      overdueInspection: sql<number>`count(*) filter (where ${preventionEmergencyResources.nextInspectionAt} is not null and ${preventionEmergencyResources.nextInspectionAt} < ${todayInChile()})::int`,
      expired: sql<number>`count(*) filter (where ${preventionEmergencyResources.expiresAt} is not null and ${preventionEmergencyResources.expiresAt} < ${todayInChile()})::int`,
      outOfService: sql<number>`count(*) filter (where ${preventionEmergencyResources.status} <> 'operational')::int`,
    }).from(preventionEmergencyResources).where(scopeCondition(access.scope, preventionEmergencyResources.worksiteId)),
  ])
  const planCounts = plans[0]
  const drillCounts = drills[0]
  const resourceCounts = resources[0]
  return {
    totalPlans: planCounts?.totalPlans ?? 0,
    approvedPlans: planCounts?.approvedPlans ?? 0,
    draftPlans: planCounts?.draftPlans ?? 0,
    totalDrills: drillCounts?.totalDrills ?? 0,
    completedDrills: drillCounts?.completedDrills ?? 0,
    needsImprovementDrills: drillCounts?.needsImprovementDrills ?? 0,
    totalResources: resourceCounts?.totalResources ?? 0,
    resourcesOverdueInspection: resourceCounts?.overdueInspection ?? 0,
    resourcesExpired: resourceCounts?.expired ?? 0,
    resourcesOutOfService: resourceCounts?.outOfService ?? 0,
  }
}

export async function getEmergencyPlanDetail(planId: string, access: EmergencyAccess) {
  requireAccess(access, "prevention:emergency:view")
  const [row] = await db.select({ plan: preventionEmergencyPlans, worksiteName: worksites.name, approverName: users.name })
    .from(preventionEmergencyPlans)
    .innerJoin(worksites, eq(preventionEmergencyPlans.worksiteId, worksites.id))
    .leftJoin(users, eq(preventionEmergencyPlans.approvedByUserId, users.id))
    .where(eq(preventionEmergencyPlans.id, planId)).limit(1)
  if (!row || !scopeAllows(access.scope, row.plan.worksiteId)) return null

  const [scenarios, roleRows, resources, contacts, drillRows] = await Promise.all([
    db.select().from(preventionEmergencyScenarios).where(eq(preventionEmergencyScenarios.planId, planId)),
    db.select({
      role: preventionEmergencyRoles,
      assigneeFirstName: workers.firstName,
      assigneeLastName: workers.lastName,
    })
      .from(preventionEmergencyRoles)
      .innerJoin(workers, eq(preventionEmergencyRoles.assigneeWorkerId, workers.id))
      .where(eq(preventionEmergencyRoles.planId, planId)),
    db.select().from(preventionEmergencyResources).where(eq(preventionEmergencyResources.planId, planId)),
    db.select().from(preventionEmergencyContacts).where(eq(preventionEmergencyContacts.planId, planId)),
    /* El conteo de evidencia activa viaja con el simulacro: es lo que decide
     * si se puede completar, y resolverlo en la UI sería un N+1. */
    db.select({
      drill: preventionEmergencyDrills,
      activeEvidenceCount: sql<number>`(SELECT COUNT(*)::int FROM prevention_emergency_drill_evidence e WHERE e.drill_id = ${preventionEmergencyDrills.id} AND e.state = 'active')`,
    })
      .from(preventionEmergencyDrills)
      .where(eq(preventionEmergencyDrills.planId, planId))
      .orderBy(desc(preventionEmergencyDrills.scheduledFor)),
  ])

  // El reemplazo de un rol es opcional; sólo se resuelve el nombre cuando existe.
  const backupIds = roleRows.map((row) => row.role.backupWorkerId).filter((id): id is string => Boolean(id))
  const backups = backupIds.length > 0
    ? await db.select({ id: workers.id, firstName: workers.firstName, lastName: workers.lastName })
        .from(workers).where(inArray(workers.id, backupIds))
    : []
  const backupNames = new Map(backups.map((worker) => [worker.id, `${worker.lastName}, ${worker.firstName}`]))

  const roles = roleRows.map((row) => ({
    ...row.role,
    assigneeName: `${row.assigneeLastName}, ${row.assigneeFirstName}`,
    backupName: row.role.backupWorkerId ? backupNames.get(row.role.backupWorkerId) ?? null : null,
  }))

  const readiness = assessPlanReadiness({ scenarios, roles })

  // RIE-12: cobertura de los escenarios mínimos, riesgo de la MIPER de cada uno
  // y la justificación con que se aprobó, si faltaba alguno.
  const minimumCoverage = minimumScenarioCoverage(scenarios.map((scenario) => scenario.type))
  const riskIds = [...new Set(scenarios.map((scenario) => scenario.riskEntryId).filter((id): id is string => Boolean(id)))]
  const riskRows = riskIds.length > 0
    ? await db.select({ id: preventionRiskEntries.id, hazard: preventionRiskEntries.hazard, hazardCode: preventionRiskEntries.hazardCode, risk: preventionRiskEntries.risk, rowNumber: preventionRiskEntries.rowNumber })
        .from(preventionRiskEntries).where(inArray(preventionRiskEntries.id, riskIds))
    : []
  const riskLabelById = new Map(riskRows.map((risk) => [risk.id, `${risk.rowNumber ? `N° ${risk.rowNumber} · ` : ""}${risk.hazard ?? risk.hazardCode}${risk.risk ? ` → ${risk.risk}` : ""}`]))
  const missingJustification = row.plan.status === "approved" ? await readMissingScenariosJustification(planId) : null

  return {
    plan: row.plan,
    worksiteName: row.worksiteName,
    approverName: row.approverName,
    minimumCoverage,
    missingScenariosJustification: missingJustification,
    scenarios: scenarios.map((scenario) => ({ ...scenario, riskLabel: scenario.riskEntryId ? riskLabelById.get(scenario.riskEntryId) ?? null : null })),
    roles,
    resources,
    contacts,
    drills: drillRows.map((row) => ({ ...row.drill, activeEvidenceCount: row.activeEvidenceCount })),
    readiness,
  }
}

/**
 * La justificación escrita al aprobar sin todos los escenarios mínimos. Vive en
 * la bitácora de la aprobación (el plan no tiene columna propia).
 */
async function readMissingScenariosJustification(planId: string): Promise<string | null> {
  const [row] = await db.select({ newState: auditLog.newState })
    .from(auditLog)
    .where(and(
      eq(auditLog.entityType, "emergency:plan"),
      eq(auditLog.entityId, planId),
      sql`${auditLog.newState}::jsonb ->> 'changeType' = 'approved'`,
    ))
    .orderBy(desc(auditLog.createdAt))
    .limit(1)
  if (!row?.newState) return null
  try {
    const state = JSON.parse(row.newState) as { missingScenariosJustification?: string | null }
    return state.missingScenariosJustification?.trim() || null
  } catch {
    return null
  }
}

/** Riesgos de la MIPER vigente de la faena del plan, para el selector del escenario. */
export async function listEmergencyRiskOptions(worksiteId: string, access: EmergencyAccess) {
  requireAccess(access, "prevention:emergency:view", worksiteId)
  const rows = await db.select({
    id: preventionRiskEntries.id,
    rowNumber: preventionRiskEntries.rowNumber,
    hazardCode: preventionRiskEntries.hazardCode,
    hazard: preventionRiskEntries.hazard,
    risk: preventionRiskEntries.risk,
    probability: preventionRiskEntries.probability,
    consequence: preventionRiskEntries.consequence,
  })
    .from(preventionRiskEntries)
    .innerJoin(preventionRiskMatrices, eq(preventionRiskEntries.matrixId, preventionRiskMatrices.id))
    .where(and(eq(preventionRiskMatrices.worksiteId, worksiteId), eq(preventionRiskMatrices.status, "published")))
    .orderBy(asc(preventionRiskEntries.rowNumber))
    .limit(1000)
  return rows.map((row) => ({
    id: row.id,
    label: `${row.rowNumber ? `N° ${row.rowNumber} · ` : ""}${row.hazard ?? row.hazardCode}${row.risk ? ` → ${row.risk}` : ""}`,
    vep: vepFromRisk(row.probability, row.consequence),
  }))
}

/** Faenas visibles para el alcance, para crear planes. */
export async function listEmergencyWorksites(access: EmergencyAccess) {
  requireAccess(access, "prevention:emergency:view")
  if (access.scope.mode === "none") return []
  return db.select({ id: worksites.id, name: worksites.name })
    .from(worksites)
    .where(and(
      eq(worksites.isActive, true),
      access.scope.mode === "some" ? inArray(worksites.id, access.scope.ids) : undefined,
    ))
    .orderBy(asc(worksites.name))
}

/**
 * Dotación activa dentro del alcance, para organigrama y participantes de
 * simulacro. Devuelve `worksiteId` porque el servicio rechaza personas de otra
 * faena.
 *
 * EMERGENCIAS-11: `worksiteId` filtra en SQL, ANTES del tope de 2000. El único
 * llamador siempre quiere la dotación de UNA faena (la del plan) y filtraba en
 * memoria después de traer las 2000 primeras del alcance ordenadas por
 * apellido: con alcance global y dotación grande, unas faenas llegaban
 * completas y otras truncadas según dónde cayera el corte alfabético — y la
 * gente que faltaba no se podía marcar presente en su propio simulacro. El tope
 * sigue existiendo como red contra una faena desmedida, pero ahora se aplica
 * sobre el conjunto que realmente se va a mostrar.
 */
export async function listEmergencyWorkers(access: EmergencyAccess, worksiteId?: string) {
  requireAccess(access, "prevention:emergency:view")
  if (access.scope.mode === "none") return []
  // Una faena fuera del alcance no devuelve dotación ajena, devuelve nada:
  // mismo criterio que `scopeCondition`, sin filtrar en memoria después.
  if (worksiteId && !scopeAllows(access.scope, worksiteId)) return []
  return db.select({
    id: workers.id,
    firstName: workers.firstName,
    lastName: workers.lastName,
    position: workers.position,
    worksiteId: workers.worksiteId,
  })
    .from(workers)
    .where(and(
      eq(workers.isActive, true),
      worksiteId ? eq(workers.worksiteId, worksiteId) : undefined,
      access.scope.mode === "some" ? inArray(workers.worksiteId, access.scope.ids) : undefined,
    ))
    .orderBy(asc(workers.lastName), asc(workers.firstName))
    .limit(2000)
}

/** Candidatos a responsable de una acción CAPA derivada de un simulacro. */
export async function listEmergencyAssignees(access: EmergencyAccess) {
  requireAccess(access, "prevention:emergency:view")
  const ids = await getUserIdsWithPermission("prevention:emergency:manage")
  if (ids.length === 0) return []
  return db.select({ id: users.id, name: users.name })
    .from(users)
    .where(and(inArray(users.id, ids), eq(users.isActive, true)))
    .orderBy(asc(users.name))
}

/**
 * Pedirle a quien sí puede que apruebe el plan de emergencia.
 *
 * Espeja `remindTemplateApproval` de Inspecciones. Acá la segregación es
 * doblemente estricta: además del permiso, `approveEmergencyPlan` rechaza que
 * quien aprueba sea quien creó el plan, así que el redactor **nunca** puede
 * cerrarlo solo. Sin este recordatorio, el informe de cobertura le señalaba un
 * plan sin aprobar y le dejaba el problema sin salida.
 *
 * No se exige `readiness.ready`: un plan al que todavía le faltan escenarios
 * igual necesita que su aprobador sepa que existe, y el detalle del plan ya
 * muestra qué le falta antes de habilitar el botón.
 */
export async function remindEmergencyPlanApproval(input: unknown, access: EmergencyAccess) {
  const data = z.object({ planId: z.string().min(1) }).parse(input)

  const [plan] = await db.select().from(preventionEmergencyPlans)
    .where(eq(preventionEmergencyPlans.id, data.planId)).limit(1)
  if (!plan) throw new EmergencyDomainError("Plan de emergencia no encontrado.")
  // El permiso se verifica contra la faena del plan: el alcance por faena es
  // parte del contrato de este módulo, a diferencia de las plantillas.
  requireAccess(access, "prevention:emergency:manage", plan.worksiteId)
  if (plan.status !== "draft") throw new EmergencyDomainError("Sólo un plan en borrador espera aprobación.")

  const approverIds = await getUserIdsWithPermission("prevention:emergency:approve")
  const approvers = approverIds.length === 0 ? [] : await db.select({ id: users.id, name: users.name }).from(users)
    // Quien creó el plan no lo puede aprobar, así que avisarle sería mandarlo a
    // un botón deshabilitado. Se excluye del destinatario.
    .where(and(inArray(users.id, approverIds), eq(users.isActive, true)))
  const targets = approvers.filter((approver) => approver.id !== plan.createdByUserId)
  if (targets.length === 0) throw new EmergencyDomainError("Nadie distinto de quien creó el plan puede aprobarlo. Avisa a un administrador.")

  await createNotifications(targets.map((approver) => approver.id), {
    type: "system_alert",
    title: "Solicitud de aprobación de plan de emergencia",
    body: `${plan.title} (${plan.code}) espera aprobación para habilitarse.`,
    entityType: "emergency_plan",
    entityId: plan.id,
    entityHref: `/prevencion/emergencias/${plan.id}`,
    dedupeKey: `emergency:plan-approval:${plan.id}:${todayInChile()}`,
  })
  return { notified: targets.map((approver) => approver.name) }
}
