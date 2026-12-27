import { and, asc, desc, eq, inArray, lt, ne, notInArray, sql } from "drizzle-orm"
import { z } from "zod"
import { db, type DB, type Tx } from "@/db"
import {
  preventionCapaActions,
  preventionCapaEvidence,
  preventionCapaFollowups,
  preventionCapaTransitions,
  preventionInspectionRuns,
  // Sólo la tabla, no el servicio de inspecciones: `prevention-inspections.ts`
  // importa `createCapaActionWithClient` de aquí y el ciclo rompería el build.
  preventionInspectionFindings,
  users,
  worksites,
  worksiteUsers,
} from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { operatingAccount } from "@/lib/auth/self-service-accounts"
import { recordAudit } from "@/lib/audit"
import { isUniqueViolation } from "@/lib/action-error"
import { nextCodeTx } from "@/lib/code-sequences"
import { nanoid } from "@/lib/id"
import {
  CAPA_CANNOT_ACT_REASON,
  capaActPermissions,
  capaCloseConflict,
  capaVerificationConflict,
  capaViewIsOwnOnly,
  orderCapaAssignees,
} from "@/lib/prevention/capa"
import { getUserIdsWithPermissionsForWorksite } from "@/lib/services/notification-targeting"
import { notifyAfterCommit } from "@/lib/services/notification-create"
import { notifyCapaAssigned, notifyCapaTransition } from "@/lib/services/prevention-capa-notify"
import { recordOperationalActivity } from "@/lib/services/operational-activity"
import type { RequestContext } from "@/lib/services/prevention-documents/utils"
import type { ReportData } from "@/lib/reports/export"
import { sanitizeCell as excelSafe } from "@/lib/reports/export-module/excel-builder"
import {
  CAPA_OPEN_VIEW,
  buildCapaStatusCounts,
  type CapaQuickFilter,
  type CapaStatusCounts,
  type CapaStatusView,
} from "@/lib/prevention/capa-list-filters"
import { EXCEL_DATE_FORMAT, excelDateTime, excelPlainDate } from "@/lib/reports/excel-dates"
import { chileDateParts, codeYear, todayInChile} from "@/lib/utils"
import { checkEvidence, describeEvidenceProblems } from "@/lib/validation/evidence-contract"
import { assertPdtpEvidenceLinkable } from "@/lib/services/pdtp/evidence-references"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { resolveCapaEvidenceFile } from "@/lib/storage/config"
import { REASON_MAX_LENGTH, isValidReason, reasonRequiredMessage } from "@/lib/validation/reason-thresholds"

export const CAPA_STATUSES = [
  "pending",
  "in_progress",
  "pending_verification",
  "verified",
  "closed",
  "reopened",
  "cancelled",
] as const

export type CapaStatus = typeof CAPA_STATUSES[number]
export type CapaClient = DB | Tx

function chileToday() {
  const { year, month, day } = chileDateParts()
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

function capaQuickFilterWhere(filter: CapaQuickFilter | undefined) {
  if (!filter || filter === "all") return undefined
  if (filter === "open") return notInArray(preventionCapaActions.status, ["closed", "cancelled"])
  if (filter === "overdue") return and(
    notInArray(preventionCapaActions.status, ["verified", "closed", "cancelled"]),
    lt(preventionCapaActions.targetDate, chileToday()),
  )
  if (filter === "pending_verification") return eq(preventionCapaActions.status, "pending_verification")
  if (filter === "unreconciled") return ne(preventionCapaActions.reconciliationStatus, "reconciled")
  return and(
    eq(preventionCapaActions.requiresImmediateStop, true),
    notInArray(preventionCapaActions.status, ["closed", "cancelled"]),
  )
}

/**
 * Filtros que la lista de /prevencion/capa resuelve en el servidor. Las tarjetas
 * (`getCapaDashboardCounts`) y las pestañas de estado (`getCapaStatusCounts`) se
 * construyen con ESTA misma cláusula y esta misma puerta de alcance: si cada una
 * armara la suya, el número de una tarjeta o pestaña y las filas que aparecen al
 * activarla terminarían separándose.
 */
type CapaListFilters = {
  scope: WorksiteScope
  /** Un estado guardado o `open` (ni cerradas ni canceladas: la pestaña «Abiertas»). */
  status?: CapaStatusView
  sourceType?: string
  worksiteId?: string
  /** Quién mira, para el filtro «sólo lo mío» de quien no gestiona CAPA (AR-6). */
  viewerUserId?: string
}

/**
 * AR-6: quien ve CAPA sin gestionarlas (el jefe de terreno) sólo ve donde es el responsable.
 * Sin identidad del que mira no se adivina: no ve ninguna.
 */
function capaOwnOnlyWhere(permissions: readonly string[] | undefined, viewerUserId: string | undefined) {
  if (!permissions || !capaViewIsOwnOnly(permissions)) return undefined
  return viewerUserId ? eq(preventionCapaActions.responsibleUserId, viewerUserId) : sql`false`
}

/** Falso cuando el alcance no deja ver nada (o la faena pedida es ajena): lista y tarjetas van en vacío. */
function capaListIsVisible(args: Pick<CapaListFilters, "scope" | "worksiteId">) {
  if (args.scope.mode === "none") return false
  return !args.worksiteId || scopeAllows(args.scope, args.worksiteId)
}

function capaListWhere(args: CapaListFilters & { permissions?: readonly string[] }) {
  const scopeWhere = args.worksiteId
    ? eq(preventionCapaActions.worksiteId, args.worksiteId)
    : args.scope.mode === "some"
      ? inArray(preventionCapaActions.worksiteId, args.scope.ids)
      : undefined
  return and(
    scopeWhere,
    args.status === CAPA_OPEN_VIEW
      ? notInArray(preventionCapaActions.status, ["closed", "cancelled"])
      : args.status ? eq(preventionCapaActions.status, args.status) : undefined,
    args.sourceType ? eq(preventionCapaActions.sourceType, args.sourceType) : undefined,
    capaOwnOnlyWhere(args.permissions, args.viewerUserId),
  )
}

/** La fila ajena no existe para quien sólo ve lo suyo (misma respuesta que fuera de alcance). */
function assertCapaRowVisible(
  row: { responsibleUserId: string | null },
  permissions: readonly string[],
  viewerUserId: string | undefined,
) {
  if (capaViewIsOwnOnly(permissions) && row.responsibleUserId !== viewerUserId) {
    throw new Error("Acción CAPA no encontrada o fuera de alcance.")
  }
}

/**
 * Entradas públicas (la pantalla): quien sólo ve lo suyo tampoco mueve la ajena. Los módulos que
 * transicionan su propia CAPA (PPA, PDTP, cierre de faena) llaman a las variantes `WithClient`
 * con un acceso propio y no pasan por aquí.
 */
async function assertOwnCapaVisibleById(actionId: unknown, permissions: readonly string[], viewerUserId: string | undefined) {
  if (typeof actionId !== "string" || !capaViewIsOwnOnly(permissions)) return
  const [row] = await db.select({ responsibleUserId: preventionCapaActions.responsibleUserId })
    .from(preventionCapaActions).where(eq(preventionCapaActions.id, actionId)).limit(1)
  if (row) assertCapaRowVisible(row, permissions, viewerUserId)
}

const capaCreateBaseSchema = z.object({
  sourceType: z.enum(["pdtp", "sst_evaluation", "ppa", "incident", "risk", "legal_requirement", "training", "work_permit", "inspection", "cphs", "emergency", "epp", "external_engagement", "cgrd", "gps_onway", "manual"]),
  sourceId: z.string().min(1).max(200),
  sourceItemId: z.string().min(1).max(300).nullable().optional(),
  worksiteId: z.string().min(1),
  finding: z.string().trim().min(3).max(3000),
  potentialDamageDescription: z.string().trim().max(3000).nullable().optional(),
  immediateMeasure: z.string().trim().max(3000).nullable().optional(),
  rootCause: z.string().trim().max(3000).nullable().optional(),
  actionDescription: z.string().trim().min(3).max(3000),
  responsibleUserId: z.string().min(1).nullable().optional(),
  responsibleSnapshot: z.string().trim().max(300).nullable().optional(),
  responsibleRole: z.string().trim().max(120).nullable().optional(),
  priority: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha objetivo inválida"),
  evidenceRequired: z.boolean().optional(),
  /**
   * CAPA-002: por qué esta acción no exigirá evidencia. Obligatorio cuando
   * `evidenceRequired` viene en `false` (ver el refine del schema).
   */
  evidenceExemptionReason: z.string().trim().max(REASON_MAX_LENGTH).nullable().optional(),
  requiresImmediateStop: z.boolean().optional(),
  /** Módulo 04: deriva prioridad y plazo; `fatal` exige detención inmediata. */
  danoPotencial: z.enum(["leve", "moderado", "grave", "fatal"]).nullable().optional(),
  /** Anexo 8: "Normativa legal aplicable". */
  normativaLegal: z.string().trim().max(500).nullable().optional(),
  reconciliationStatus: z.enum(["reconciled", "needs_assignment", "needs_evidence", "needs_review"]).optional(),
  sourceRef: z.record(z.string(), z.unknown()).nullable().optional(),
})

/**
 * CAPA-002: la exención de evidencia, validada en un solo lugar porque la
 * comparten la creación desde un módulo y la creación manual (E2E-006).
 */
function refineEvidenceExemption(
  data: { evidenceRequired?: boolean; evidenceExemptionReason?: string | null },
  ctx: z.RefinementCtx,
) {
  /**
   * CAPA-002 (auditoría 2026-09-14). El gate de evidencia es el control más
   * importante del módulo y se apagaba con una casilla del mismo formulario de
   * creación, con el mismo permiso (`prevention:capa:manage`) y sin dejar
   * constancia: la acción podía recorrer implementación, verificación y cierre
   * sin una sola prueba y nadie sabía por qué se había decidido así.
   *
   * No se cambia quién puede eximir —eso es una decisión de la organización,
   * ver el comentario de `createCapaActionWithClient`—; se exige que la
   * exención esté escrita, con el umbral único de la plataforma
   * (`REASON_MIN_LENGTH`), igual que reabrir o cancelar una acción.
   *
   * El caso contrario también se cierra: pedir evidencia y a la vez escribir un
   * motivo de exención dejaría la fila diciendo dos cosas.
   */
  if (data.evidenceRequired === false) {
    if (!isValidReason(data.evidenceExemptionReason)) {
      ctx.addIssue({
        code: "custom",
        path: ["evidenceExemptionReason"],
        message: reasonRequiredMessage("por qué esta acción no exigirá evidencia"),
      })
    }
    return
  }
  if (data.evidenceExemptionReason && data.evidenceExemptionReason.trim().length > 0) {
    ctx.addIssue({
      code: "custom",
      path: ["evidenceExemptionReason"],
      message: "Sólo se justifica la exención cuando la acción no exige evidencia.",
    })
  }
}

const capaCreateSchema = capaCreateBaseSchema.superRefine(refineEvidenceExemption)

/**
 * E2E-006 (auditoría 2026-09-14) — Abrir una acción correctiva sin origen del
 * sistema.
 *
 * Las quince fuentes que crean CAPA nacen de una fila de otro módulo, y la
 * pantalla de CAPA no tenía creación: una observación de un recorrido, un
 * compromiso de una reunión o un hallazgo de una auditoría externa obligaban a
 * inventar antes un registro en otro módulo. El enum de la base ya contemplaba
 * `manual` y ningún código lo escribía.
 *
 * El origen sigue siendo obligatorio: lo que cambia es que puede ser una
 * persona describiendo de dónde salió el hallazgo (`manualOrigin`), y eso queda
 * en `sourceRef`. `sourceId` se genera aquí —nunca lo declara el cliente— para
 * que no pueda colgarse de la fila de otro módulo, y `sourceItemId` queda en
 * `NULL`: el índice único `prevention_capa_source_item_unique` es
 * `(source_type, source_item_id)` y en Postgres los nulos no colisionan entre
 * sí, así que dos acciones manuales conviven; lo que el índice sigue impidiendo
 * —dos acciones para el MISMO ítem de origen— no aplica cuando no hay ítem.
 */
export const capaManualCreateSchema = capaCreateBaseSchema
  .omit({ sourceType: true, sourceId: true, sourceItemId: true, sourceRef: true, reconciliationStatus: true })
  .extend({
    /** De dónde salió el hallazgo: "recorrido de terreno", "acta del comité", "auditoría externa ...". */
    manualOrigin: z.string().trim().min(3).max(300),
  })
  .superRefine(refineEvidenceExemption)

// Exportado para que transitionCapaActionAction (Server Action) pueda
// validar en el boundary con `parseZ` antes de invocar el servicio —
// misma forma, sin duplicar el schema en un archivo nuevo.
export const capaTransitionSchema = z.object({
  actionId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  toStatus: z.enum(CAPA_STATUSES),
  reason: z.string().trim().max(2000).optional(),
  effectivenessStatus: z.enum(["effective", "ineffective", "not_required"]).optional(),
  effectivenessAssessment: z.string().trim().max(3000).optional(),
  segregationExceptionReason: z.string().trim().max(2000).optional(),
})

export const capaEvidenceSchema = z.object({
  actionId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  kind: z.enum(["document", "photo", "url", "note"]),
  reference: z.string().trim().min(3).max(4000).refine(
    (reference) => !reference.toLowerCase().startsWith("mantencion:"),
    "La referencia mantencion: está reservada para evidencia generada por el sistema.",
  ),
  description: z.string().trim().max(1000).nullable().optional(),
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/).nullable().optional(),
})

export const capaFollowupSchema = z.object({
  actionId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  note: z.string().trim().min(3).max(3000),
  progress: z.number().int().min(0).max(100).nullable().optional(),
})

export const capaUpdateSchema = z.object({
  actionId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  finding: z.string().trim().min(3).max(3000).optional(),
  immediateMeasure: z.string().trim().max(3000).nullable().optional(),
  rootCause: z.string().trim().max(3000).nullable().optional(),
  actionDescription: z.string().trim().min(3).max(3000).optional(),
  responsibleUserId: z.string().min(1).nullable().optional(),
  responsibleSnapshot: z.string().trim().max(300).nullable().optional(),
  responsibleRole: z.string().trim().max(120).nullable().optional(),
  priority: z.enum(["low", "medium", "high", "critical"]).optional(),
  targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).refine((value) => Object.keys(value).some((key) => !["actionId", "expectedVersion"].includes(key)), {
  message: "No hay cambios CAPA para guardar.",
})

export const capaReconcileSchema = z.object({
  actionId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  responsibleUserId: z.string().min(1).nullable(),
  status: z.enum(["reconciled", "needs_assignment", "needs_evidence", "needs_review"]),
  reason: z.string().trim().min(5).max(2000),
})

const TRANSITIONS: Record<CapaStatus, readonly CapaStatus[]> = {
  pending: ["in_progress", "cancelled"],
  in_progress: ["pending_verification", "cancelled"],
  pending_verification: ["verified", "reopened", "cancelled"],
  verified: ["closed", "reopened"],
  closed: ["reopened"],
  reopened: ["in_progress", "cancelled"],
  cancelled: [],
}

const TRANSITION_PERMISSION: Record<CapaStatus, string> = {
  pending: "prevention:capa:manage",
  in_progress: "prevention:capa:complete",
  pending_verification: "prevention:capa:complete",
  verified: "prevention:capa:verify",
  closed: "prevention:capa:close",
  reopened: "prevention:capa:verify",
  cancelled: "prevention:capa:manage",
}

function scopeAllows(scope: WorksiteScope, worksiteId: string) {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function hasPermission(permissions: readonly string[], permission: string) {
  return permissions.includes(permission)
}

function requirePermission(permissions: readonly string[], permission: string) {
  if (!hasPermission(permissions, permission)) throw new Error("Acción CAPA no encontrada o fuera de alcance.")
}

function requireReason(reason: string | undefined, label: string, min = 5) {
  if ((reason?.trim().length ?? 0) < min) throw new Error(`${label} requiere un motivo de al menos ${min} caracteres.`)
}

export function assertCapaTransition(args: {
  fromStatus: CapaStatus
  toStatus: CapaStatus
  priority: string
  evidenceRequired: boolean
  evidenceCount: number
  creatorUserId: string
  actorUserId: string
  permissions: readonly string[]
  reason?: string
  effectivenessStatus?: "effective" | "ineffective" | "not_required"
  effectivenessAssessment?: string
  segregationExceptionReason?: string
  responsibleUserId?: string | null
  completedByUserId?: string | null
  verifiedByUserId?: string | null
  /** Origen de la acción: `ppa` se gobierna por su propio flujo (ver el bloque de segregación). */
  sourceType?: string
}) {
  if (!TRANSITIONS[args.fromStatus].includes(args.toStatus)) {
    throw new Error(`Transición CAPA inválida: ${args.fromStatus} → ${args.toStatus}.`)
  }
  requirePermission(args.permissions, TRANSITION_PERMISSION[args.toStatus])
  if (["reopened", "cancelled"].includes(args.toStatus)) requireReason(args.reason, "La transición")
  if (args.toStatus === "pending_verification" && args.evidenceRequired && args.evidenceCount === 0) {
    throw new Error("La acción exige evidencia antes de enviarse a verificación.")
  }
  if (args.toStatus === "verified") {
    if (args.evidenceRequired && args.evidenceCount === 0) {
      throw new Error("No se puede verificar una acción sin la evidencia exigida.")
    }
    if (!args.effectivenessStatus || args.effectivenessStatus === "ineffective") {
      throw new Error("La verificación exige una evaluación de eficacia positiva o justificadamente no aplicable.")
    }
    if ((args.effectivenessAssessment?.trim().length ?? 0) < 5) {
      throw new Error("La verificación exige documentar la evaluación de eficacia.")
    }
    /* La segregación por identidad NO aplica a las acciones que conduce el PPA.
     * El PPA tiene su propio modelo —segregación por PERMISO y no por persona,
     * decisión registrada y probada— y su CAPA es un detalle de implementación
     * de ese flujo: quien declara la corrección en terreno es quien la verifica,
     * y exigir dos identidades ahí deja el caso detenido sin salida.
     *
     * Es seguro porque el gobierno es exclusivo: `assertNotPpaDriven` impide que
     * el motor genérico toque una acción de origen `ppa`, así que el único
     * conductor es el propio PPA y sus reglas son las que rigen. Sin esta
     * excepción, la SoD de CAPA rompía `verifyPpaCorrection` — lo destapó el
     * e2e, no las pruebas unitarias, porque éstas usaban usuarios distintos. */
    if (capaVerificationConflict(args)) {
      throw new Error("La verificación debe hacerla una persona distinta de quien creó, ejecutó o completó la acción.")
    }
  }
  if (args.toStatus === "closed" && args.fromStatus !== "verified") {
    throw new Error("Sólo una acción verificada puede cerrarse.")
  }
  const closeConflict = args.toStatus === "closed" ? capaCloseConflict(args) : null
  if (closeConflict === "blocked") {
    throw new Error("El cierre debe hacerlo una persona distinta de quien verificó la acción.")
  }
  if (closeConflict === "needs_reason") {
    throw new Error("Verificaste esta acción: para cerrarla tú, escribe el motivo de la excepción de segregación (mín. 10 caracteres).")
  }
}

async function assertActiveResponsible(client: CapaClient, userId: string | null | undefined) {
  if (!userId) return
  const [user] = await client.select({ id: users.id }).from(users)
    .where(and(eq(users.id, userId), eq(users.isActive, true))).limit(1)
  if (!user) throw new Error("El responsable no existe o está inactivo.")
}

export const CAPA_DUPLICATE_SOURCE_MESSAGE =
  "Ya existe una acción CAPA para este mismo origen. Revisa la que está registrada en lugar de crear otra."

/** Traduce la violación de unicidad del origen a un mensaje en español (FR-29). */
export function capaInsertError(error: unknown): unknown {
  // Cualquier índice único de la fila: origen+ítem, evaluación SST o código. Sin
  // el nombre de la constraint, para no depender de cómo la nombró el driver.
  return isUniqueViolation(error) ? new Error(CAPA_DUPLICATE_SOURCE_MESSAGE) : error
}

function insertCapaRow(client: CapaClient, values: typeof preventionCapaActions.$inferInsert) {
  return client.insert(preventionCapaActions).values(values).returning()
}

/**
 * CAPA-002 — lo que sigue pendiente de decidir.
 *
 * El hallazgo tiene dos mitades. La verificable, resuelta aquí: eximir de
 * evidencia exige escribir por qué, y el motivo queda en la fila y en la
 * bitácora de transiciones. La otra —si eximir debería exigir un permiso
 * distinto del de crear, como ya ocurre con
 * `prevention:capa:override_segregation`, o si debería aprobarlo un segundo
 * actor— es una decisión de la organización sobre su propio sistema de
 * gestión, y la plataforma no la declara en ninguna parte. No se inventa acá:
 * hoy sigue bastando `prevention:capa:manage`.
 */
export async function createCapaActionWithClient(
  client: CapaClient,
  input: unknown,
  actorUserId: string,
) {
  const data = capaCreateSchema.parse(input)
  await assertActiveResponsible(client, data.responsibleUserId)
  const id = `capa-${nanoid()}`
  const now = new Date().toISOString()
  const reconciliationStatus = data.reconciliationStatus
    ?? (data.responsibleUserId ? "reconciled" : "needs_assignment")
  // Serie correlativa por año (CAPA-2026-0001), la misma SEQUENCE nativa que los
  // demás folios. Se reserva justo antes del insert, dentro de la transacción de
  // quien llama; esta función no deduplica, así que no hay reintento que cuidar.
  const code = await nextCodeTx(client, "CAPA", codeYear())
  let created: typeof preventionCapaActions.$inferSelect | undefined
  try {
    const rows = await insertCapaRow(client, {
    id,
    code,
    sourceType: data.sourceType,
    sourceId: data.sourceId,
    sourceItemId: data.sourceItemId ?? null,
    worksiteId: data.worksiteId,
    finding: data.finding,
    potentialDamageDescription: data.potentialDamageDescription ?? null,
    immediateMeasure: data.immediateMeasure ?? null,
    rootCause: data.rootCause ?? null,
    actionDescription: data.actionDescription,
    responsibleUserId: data.responsibleUserId ?? null,
    responsibleSnapshot: data.responsibleSnapshot ?? null,
    responsibleRole: data.responsibleRole ?? null,
    priority: data.priority,
    targetDate: data.targetDate,
    status: "pending",
    evidenceRequired: data.evidenceRequired ?? true,
    // CAPA-002: la exención sólo existe acompañada de su motivo; el CHECK
    // `prevention_capa_evidence_exemption_justified` repite la regla en base
    // para los inserts que no pasen por aquí.
    evidenceExemptionReason: data.evidenceRequired === false ? (data.evidenceExemptionReason?.trim() ?? null) : null,
    requiresImmediateStop: data.requiresImmediateStop ?? false,
    danoPotencial: data.danoPotencial ?? null,
    normativaLegal: data.normativaLegal?.trim() || null,
    createdByUserId: actorUserId,
    reconciliationStatus,
    sourceRef: data.sourceRef ?? null,
    version: 1,
    createdAt: now,
    updatedAt: now,
    })
    created = rows[0]
  } catch (error) {
    throw capaInsertError(error)
  }
  if (!created) throw new Error("No se pudo crear la acción CAPA.")
  await client.insert(preventionCapaTransitions).values({
    id: `capat-${nanoid()}`,
    actionId: id,
    changeType: "created",
    fromStatus: null,
    toStatus: "pending",
    reason: "Acción creada",
    changeSet: {
      sourceType: data.sourceType,
      sourceId: data.sourceId,
      // CAPA-002: la exención de evidencia queda también en la bitácora, no
      // sólo en la fila, para que se vea en el historial de la acción.
      ...(data.evidenceRequired === false
        ? { evidenceRequired: false, evidenceExemptionReason: data.evidenceExemptionReason?.trim() ?? null }
        : {}),
    },
    actorUserId,
    createdAt: now,
  })
  await recordOperationalActivity({
    eventType: "capa.created",
    module: "capa",
    entityType: "capa_action",
    entityId: created.id,
    entityCode: created.code,
    worksiteId: created.worksiteId,
    actorUserId,
    payload: { status: created.status, priority: created.priority },
  }, client)
  return created
}

export async function createCapaAction(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  requirePermission(args.permissions, "prevention:capa:manage")
  const data = capaCreateSchema.parse(args.input)
  if (!scopeAllows(args.scope, data.worksiteId)) throw new Error("Acción CAPA no encontrada o fuera de alcance.")
  return db.transaction((tx) => createCapaActionWithClient(tx, data, args.ctx.userId))
}

/**
 * E2E-006 — La CAPA que nace de una persona, no de un registro del sistema.
 *
 * Misma máquina de estados, mismo gate de evidencia y misma segregación de
 * verificación que las quince fuentes automáticas: lo único propio es que el
 * origen se escribe con palabras. Exige `prevention:capa:manage`, el mismo
 * permiso con el que ya se editan y concilian las acciones — no se inventa uno
 * nuevo, que además obligaría a mover el conteo de ARCHITECTURE.md sin que la
 * organización lo haya decidido.
 */
export async function createManualCapaAction(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  requirePermission(args.permissions, "prevention:capa:manage")
  const data = capaManualCreateSchema.parse(args.input)
  if (!scopeAllows(args.scope, data.worksiteId)) throw new Error("Acción CAPA no encontrada o fuera de alcance.")
  await assertCapaResponsibleCanAct({ responsibleUserId: data.responsibleUserId, worksiteId: data.worksiteId, sourceType: "manual" })
  const { manualOrigin, ...rest } = data
  const created = await db.transaction((tx) => createCapaActionWithClient(tx, {
    ...rest,
    sourceType: "manual",
    // El id lo pone el servidor: si lo declarara el cliente, una acción
    // "manual" podría apuntar a la fila de otro módulo y confundir a los
    // consumidores que resuelven el href por origen (`lib/prevention/capa.ts`).
    sourceId: `manual-${nanoid()}`,
    sourceItemId: null,
    sourceRef: { origin: manualOrigin, declaredByUserId: args.ctx.userId },
  }, args.ctx.userId))
  notifyAfterCommit(() => notifyCapaAssigned(created, args.ctx.userId))
  return created
}

/**
 * Las acciones nacidas de un PPA las conduce el flujo del PPA (declarar →
 * verificar → autorizar → cerrar), que mueve el CAPA dentro de su propia
 * transacción vía los `*WithClient`. Si el motor CAPA genérico las mueve por su
 * cuenta —cerrarlas, cancelarlas, reabrirlas—, el caso PPA queda detenido en un
 * bloqueo sin salida: su paso siguiente exige un estado del CAPA que ya no está.
 *
 * El guardia va acá, en los dos envoltorios de nivel petición, porque son los
 * únicos que usa el módulo CAPA (`app/(app)/prevencion/capa/actions.ts`); el
 * PPA entra por los `*WithClient`, que quedan intactos.
 */
async function assertNotPpaDriven(client: CapaClient, actionId: string) {
  const [row] = await client
    .select({ sourceType: preventionCapaActions.sourceType, sourceId: preventionCapaActions.sourceId })
    .from(preventionCapaActions)
    .where(eq(preventionCapaActions.id, actionId))
    .limit(1)
  if (row?.sourceType === "ppa") {
    throw new Error(`Esta acción se gestiona desde su PPA de origen: /prevencion/ppa/${row.sourceId}`)
  }
}

export async function transitionCapaAction(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  const input = capaTransitionSchema.parse(args.input)
  await assertOwnCapaVisibleById(input.actionId, args.permissions, args.ctx.userId)
  const result = await db.transaction(async (tx) => {
    await assertNotPpaDriven(tx, input.actionId)
    const [before] = await tx.select({ status: preventionCapaActions.status }).from(preventionCapaActions)
      .where(eq(preventionCapaActions.id, input.actionId)).limit(1)
    const updated = await transitionCapaActionWithClient(tx, input, args)
    return { updated, fromStatus: before?.status ?? "" }
  })
  // PV-4: avisa a quien sigue, ya confirmada la transición.
  notifyAfterCommit(() => notifyCapaTransition(result.updated, result.fromStatus, args.ctx.userId))
  return result.updated
}

export async function updateCapaActionWithClient(
  client: CapaClient,
  rawInput: unknown,
  access: { ctx: RequestContext; scope: WorksiteScope; permissions: readonly string[] },
) {
  requirePermission(access.permissions, "prevention:capa:manage")
  const input = capaUpdateSchema.parse(rawInput)
  const [current] = await client.select().from(preventionCapaActions)
    .where(eq(preventionCapaActions.id, input.actionId)).limit(1)
  if (!current || !scopeAllows(access.scope, current.worksiteId)) throw new Error("Acción CAPA no encontrada o fuera de alcance.")
  if (current.version !== input.expectedVersion) throw new Error("La acción cambió en otra sesión. Recarga antes de continuar.")
  if (["closed", "cancelled"].includes(current.status)) throw new Error("No se puede editar una acción cerrada o cancelada.")
  await assertActiveResponsible(client, input.responsibleUserId)

  const now = new Date().toISOString()
  const set: Record<string, unknown> = { version: sql`${preventionCapaActions.version} + 1`, updatedAt: now }
  const changes: Array<{ changeType: "assignment" | "target_date" | "priority" | "followup"; changeSet: Record<string, unknown> }> = []
  const metadataChange: Record<string, unknown> = {}
  for (const key of ["finding", "immediateMeasure", "rootCause", "actionDescription"] as const) {
    if (input[key] !== undefined && input[key] !== current[key]) {
      set[key] = input[key]
      metadataChange[key] = { before: current[key], after: input[key] }
    }
  }
  if (
    input.responsibleUserId !== undefined
    || input.responsibleSnapshot !== undefined
    || input.responsibleRole !== undefined
  ) {
    const after = {
      userId: input.responsibleUserId !== undefined ? input.responsibleUserId : current.responsibleUserId,
      snapshot: input.responsibleSnapshot !== undefined ? input.responsibleSnapshot : current.responsibleSnapshot,
      role: input.responsibleRole !== undefined ? input.responsibleRole : current.responsibleRole,
    }
    set.responsibleUserId = after.userId
    set.responsibleSnapshot = after.snapshot
    set.responsibleRole = after.role
    changes.push({
      changeType: "assignment",
      changeSet: {
        before: { userId: current.responsibleUserId, snapshot: current.responsibleSnapshot, role: current.responsibleRole },
        after,
      },
    })
  }
  if (input.targetDate !== undefined && input.targetDate !== current.targetDate) {
    set.targetDate = input.targetDate
    changes.push({ changeType: "target_date", changeSet: { before: current.targetDate, after: input.targetDate } })
  }
  if (input.priority !== undefined && input.priority !== current.priority) {
    set.priority = input.priority
    changes.push({ changeType: "priority", changeSet: { before: current.priority, after: input.priority } })
  }
  if (Object.keys(metadataChange).length > 0) changes.push({ changeType: "followup", changeSet: metadataChange })
  if (changes.length === 0) return current

  const [updated] = await client.update(preventionCapaActions).set(set).where(and(
    eq(preventionCapaActions.id, current.id),
    eq(preventionCapaActions.version, input.expectedVersion),
  )).returning()
  if (!updated) throw new Error("La acción fue actualizada concurrentemente. Recarga antes de continuar.")
  await client.insert(preventionCapaTransitions).values(changes.map((change) => ({
    id: `capat-${nanoid()}`,
    actionId: current.id,
    changeType: change.changeType,
    fromStatus: current.status,
    toStatus: current.status,
    reason: "Actualización de acción CAPA",
    changeSet: change.changeSet,
    actorUserId: access.ctx.userId,
    createdAt: now,
  })))
  await recordOperationalActivity({
    eventType: "capa.updated",
    module: "capa",
    entityType: "capa_action",
    entityId: updated.id,
    entityCode: updated.code,
    worksiteId: updated.worksiteId,
    actorUserId: access.ctx.userId,
    payload: { status: updated.status, priority: updated.priority },
  }, client)
  return updated
}

export async function updateCapaAction(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  const input = capaUpdateSchema.parse(args.input)
  const [before] = await db.select({
    worksiteId: preventionCapaActions.worksiteId,
    sourceType: preventionCapaActions.sourceType,
    sourceId: preventionCapaActions.sourceId,
    responsibleUserId: preventionCapaActions.responsibleUserId,
  }).from(preventionCapaActions).where(eq(preventionCapaActions.id, input.actionId)).limit(1)
  // Reasignar: el nuevo responsable tiene que poder cumplirla (se valida el alcance al actualizar).
  if (before && input.responsibleUserId && input.responsibleUserId !== before.responsibleUserId && scopeAllows(args.scope, before.worksiteId)) {
    await assertCapaResponsibleCanAct({ ...before, responsibleUserId: input.responsibleUserId })
  }
  const updated = await db.transaction(async (tx) => {
    await assertNotPpaDriven(tx, input.actionId)
    return updateCapaActionWithClient(tx, input, args)
  })
  if (before && updated.responsibleUserId && updated.responsibleUserId !== before.responsibleUserId) {
    notifyAfterCommit(() => notifyCapaAssigned(updated, args.ctx.userId))
  }
  return updated
}

export async function transitionCapaActionWithClient(
  client: CapaClient,
  rawInput: unknown,
  access: { ctx: RequestContext; scope: WorksiteScope; permissions: readonly string[] },
) {
    const input = capaTransitionSchema.parse(rawInput)
    const [current] = await client.select().from(preventionCapaActions)
      .where(eq(preventionCapaActions.id, input.actionId)).limit(1)
    if (!current || !scopeAllows(access.scope, current.worksiteId)) {
      throw new Error("Acción CAPA no encontrada o fuera de alcance.")
    }
    if (current.version !== input.expectedVersion) {
      throw new Error("La acción cambió en otra sesión. Recarga antes de continuar.")
    }
    const evidence = await client.select({ kind: preventionCapaEvidence.kind }).from(preventionCapaEvidence)
      .where(and(
        eq(preventionCapaEvidence.actionId, current.id),
        eq(preventionCapaEvidence.status, "active"),
      ))
    const qualifyingEvidenceCount = evidence.filter((item) => item.kind !== "note").length
    assertCapaTransition({
      fromStatus: current.status as CapaStatus,
      toStatus: input.toStatus,
      priority: current.priority,
      evidenceRequired: current.evidenceRequired,
      evidenceCount: qualifyingEvidenceCount,
      creatorUserId: current.createdByUserId,
      sourceType: current.sourceType,
      actorUserId: access.ctx.userId,
      permissions: access.permissions,
      reason: input.reason,
      effectivenessStatus: input.effectivenessStatus,
      effectivenessAssessment: input.effectivenessAssessment,
      segregationExceptionReason: input.segregationExceptionReason,
      responsibleUserId: current.responsibleUserId,
      completedByUserId: current.completedByUserId,
      verifiedByUserId: current.verifiedByUserId,
    })

    const now = new Date().toISOString()
    const set: Record<string, unknown> = {
      status: input.toStatus,
      version: sql`${preventionCapaActions.version} + 1`,
      updatedAt: now,
    }
    if (input.toStatus === "in_progress") {
      set.startedByUserId = access.ctx.userId
      set.startedAt = now
    }
    if (input.toStatus === "pending_verification") {
      set.completedByUserId = access.ctx.userId
      set.completedAt = now
    }
    if (input.toStatus === "verified") {
      set.verifiedByUserId = access.ctx.userId
      set.verifiedAt = now
      set.effectivenessStatus = input.effectivenessStatus
      set.effectivenessAssessment = input.effectivenessAssessment!.trim()
      set.effectivenessAssessedByUserId = access.ctx.userId
      set.effectivenessAssessedAt = now
    }
    if (input.toStatus === "closed") {
      set.closedByUserId = access.ctx.userId
      set.closedAt = now
    }
    if (input.toStatus === "reopened") {
      set.reopenedByUserId = access.ctx.userId
      set.reopenedAt = now
      set.reopenedReason = input.reason!.trim()
      set.effectivenessStatus = input.effectivenessStatus === "ineffective" ? "ineffective" : current.effectivenessStatus
      set.closedByUserId = null
      set.closedAt = null
      set.verifiedByUserId = null
      set.verifiedAt = null
    }
    if (input.toStatus === "cancelled") {
      set.cancelledByUserId = access.ctx.userId
      set.cancelledAt = now
      set.cancellationReason = input.reason!.trim()
    }

    const [updated] = await client.update(preventionCapaActions).set(set).where(and(
      eq(preventionCapaActions.id, current.id),
      eq(preventionCapaActions.status, current.status),
      eq(preventionCapaActions.version, input.expectedVersion),
    )).returning()
    if (!updated) throw new Error("La acción fue actualizada concurrentemente. Recarga antes de continuar.")

    // B-06 (auditoría 2026-08-18): el hallazgo de inspección que originó esta
    // acción sigue su suerte. `prevention_inspection_findings` tenía
    // `status='closed'`, `closedAt` y `closedByUserId` desde el principio y
    // NADA los escribía nunca, así que `openFindings` sólo crecía y el
    // indicador de cierre oportuno no podía calcularse.
    //
    // Va inline y no llamando a `prevention-inspections.ts`: ese módulo ya
    // importa `createCapaActionWithClient` de aquí, y el ciclo rompería el
    // build. El `WHERE capa_action_id` no toca nada si la acción no vino de una
    // inspección, así que las de otros orígenes no se ven afectadas.
    if (input.toStatus === "verified" || input.toStatus === "closed") {
      await client.update(preventionInspectionFindings).set({
        status: "closed",
        closedByUserId: access.ctx.userId,
        closedAt: now,
        updatedAt: now,
      }).where(and(
        eq(preventionInspectionFindings.capaActionId, current.id),
        ne(preventionInspectionFindings.status, "closed"),
      ))
    }
    if (input.toStatus === "cancelled") {
      /* Cancelar la acción NO resuelve la desviación: lo que se canceló es el
       * intento de corregirla. El hallazgo vuelve a `open` y suelta el vínculo.
       *
       * Sin esto quedaba atrapado: `capa_linked` para siempre. No `closed`, así
       * que seguía contando como hallazgo crítico abierto en el dashboard; no
       * `open`, así que el programador de inspecciones lo ignoraba; y
       * `closeInspectionFinding` se negaba a cerrarlo porque conservaba
       * `capa_action_id`. No había forma de sacarlo por la interfaz.
       *
       * El vínculo se suelta además del estado: el guard de cierre mira
       * `capa_action_id`, no el estado, así que dejarlo puesto mantendría el
       * callejón. La traza no se pierde — la acción cancelada conserva su
       * `source_id` apuntando al hallazgo, y la bitácora conserva el enlace. */
      await client.update(preventionInspectionFindings).set({
        status: "open",
        capaActionId: null,
        closedByUserId: null,
        closedAt: null,
        updatedAt: now,
      }).where(and(
        eq(preventionInspectionFindings.capaActionId, current.id),
        ne(preventionInspectionFindings.status, "closed"),
      ))
    }
    if (input.toStatus === "reopened") {
      // Simétrico: si la acción vuelve a estar viva, el hallazgo no está resuelto.
      await client.update(preventionInspectionFindings).set({
        status: "capa_linked",
        closedByUserId: null,
        closedAt: null,
        updatedAt: now,
      }).where(and(
        eq(preventionInspectionFindings.capaActionId, current.id),
        eq(preventionInspectionFindings.status, "closed"),
      ))
    }

    await client.insert(preventionCapaTransitions).values({
      id: `capat-${nanoid()}`,
      actionId: current.id,
      changeType: "status",
      fromStatus: current.status,
      toStatus: input.toStatus,
      reason: input.reason?.trim() || null,
      changeSet: {
        effectivenessStatus: input.effectivenessStatus ?? null,
        effectivenessAssessment: input.effectivenessAssessment ?? null,
        segregationOverride: input.segregationExceptionReason
          ? { reason: input.segregationExceptionReason, actorUserId: access.ctx.userId }
          : null,
      },
      actorUserId: access.ctx.userId,
      createdAt: now,
    })
    await recordOperationalActivity({
      eventType: "capa.transitioned",
      module: "capa",
      entityType: "capa_action",
      entityId: updated.id,
      entityCode: updated.code,
      worksiteId: updated.worksiteId,
      actorUserId: access.ctx.userId,
      payload: { fromStatus: current.status, toStatus: updated.status, priority: updated.priority },
    }, client)
    return updated
}

export async function addCapaEvidenceWithClient(
  client: CapaClient,
  rawInput: unknown,
  access: { ctx: RequestContext; scope: WorksiteScope; permissions: readonly string[] },
) {
    requirePermission(access.permissions, "prevention:capa:complete")
    const input = capaEvidenceSchema.parse(rawInput)

    /*
     * CAPA-001 (auditoría 2026-09-14), patrón P4: una evidencia era una cadena
     * de 3 a 4000 caracteres con el tipo declarado por el cliente y el checksum
     * opcional. Escribir `kind: "photo"`, `reference: "foto tomada en terreno"`
     * satisfacía el gate y habilitaba verificar y cerrar la acción — y esta
     * acción es lo que otros módulos usan como prueba: una mantención la
     * acredita, un PPA no se autoriza sin ella, un requisito legal no se
     * declara cumplido con la suya abierta.
     *
     * El estándar riguroso ya existía a tres archivos de distancia, en la
     * evidencia de un hallazgo de inspección. Ahora es uno solo.
     */
    const problems = checkEvidence({
      kind: input.kind, reference: input.reference, checksumSha256: input.checksumSha256,
    })
    if (problems.length > 0) throw new Error(describeEvidenceProblems(problems)!)

    const [current] = await client.select().from(preventionCapaActions)
      .where(eq(preventionCapaActions.id, input.actionId)).limit(1)
    if (!current || !scopeAllows(access.scope, current.worksiteId)) throw new Error("Acción CAPA no encontrada o fuera de alcance.")
    if (current.version !== input.expectedVersion) throw new Error("La acción cambió en otra sesión. Recarga antes de continuar.")
    if (["closed", "cancelled"].includes(current.status)) throw new Error("No se puede agregar evidencia a una acción cerrada o cancelada.")
    // Revisión final 2026-09-27: la descarga PDTP autoriza la evidencia de una
    // CAPA por la ruta; una ruta del directorio PDTP ya vinculada a otra faena
    // fuera del alcance no se adopta desde aquí.
    await assertPdtpEvidenceLinkable(client, {
      paths: [input.reference],
      worksiteId: current.worksiteId,
      scope: access.scope.mode === "all" ? "all" : access.scope.ids,
      userId: access.ctx.userId,
    })
    await assertCapaEvidenceFileAuthentic(client, {
      reference: input.reference,
      checksumSha256: input.checksumSha256,
      worksiteId: current.worksiteId,
    })
    const now = new Date().toISOString()
    const [evidence] = await client.insert(preventionCapaEvidence).values({
      id: `capae-${nanoid()}`,
      actionId: current.id,
      kind: input.kind,
      reference: input.reference,
      description: input.description ?? null,
      checksumSha256: input.checksumSha256 ?? null,
      uploadedByUserId: access.ctx.userId,
      createdAt: now,
    }).returning()
    const [updated] = await client.update(preventionCapaActions).set({
      version: sql`${preventionCapaActions.version} + 1`, updatedAt: now,
    }).where(and(eq(preventionCapaActions.id, current.id), eq(preventionCapaActions.version, input.expectedVersion))).returning()
    if (!updated) throw new Error("La acción fue actualizada concurrentemente. Recarga antes de continuar.")
    await client.insert(preventionCapaTransitions).values({
      id: `capat-${nanoid()}`, actionId: current.id, changeType: "evidence",
      fromStatus: current.status, toStatus: current.status, reason: input.description ?? "Evidencia agregada",
      changeSet: { evidenceId: evidence!.id, kind: input.kind }, actorUserId: access.ctx.userId, createdAt: now,
    })
    return { evidence: evidence!, action: updated }
}

/**
 * Compuerta de la subida de un archivo de evidencia (B9): la ruta que lo guarda
 * no escribe la evidencia —eso lo hace `addCapaEvidence` con la ruta y el
 * checksum que devuelve—, pero no debe aceptar archivos para una CAPA fuera de
 * la faena de quien sube, ni para una que ya no admite evidencia.
 */
export async function assertCapaEvidenceUploadAllowed(args: {
  actionId: string
  scope: WorksiteScope
  permissions: readonly string[]
  viewerUserId?: string
}) {
  requirePermission(args.permissions, "prevention:capa:complete")
  await assertOwnCapaVisibleById(args.actionId, args.permissions, args.viewerUserId)
  const [action] = await db.select({ worksiteId: preventionCapaActions.worksiteId, status: preventionCapaActions.status })
    .from(preventionCapaActions).where(eq(preventionCapaActions.id, args.actionId)).limit(1)
  if (!action || !scopeAllows(args.scope, action.worksiteId)) throw new Error("Acción CAPA no encontrada o fuera de alcance.")
  if (["closed", "cancelled"].includes(action.status)) throw new Error("No se puede agregar evidencia a una acción cerrada o cancelada.")
}

export async function addCapaEvidence(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  await assertOwnCapaVisibleById((args.input as { actionId?: unknown } | null)?.actionId, args.permissions, args.ctx.userId)
  return db.transaction((tx) => addCapaEvidenceWithClient(tx, args.input, args))
}

export async function addCapaFollowupWithClient(
  client: CapaClient,
  rawInput: unknown,
  access: { ctx: RequestContext; scope: WorksiteScope; permissions: readonly string[] },
) {
    requirePermission(access.permissions, "prevention:capa:manage")
    const input = capaFollowupSchema.parse(rawInput)
    const [current] = await client.select().from(preventionCapaActions)
      .where(eq(preventionCapaActions.id, input.actionId)).limit(1)
    if (!current || !scopeAllows(access.scope, current.worksiteId)) throw new Error("Acción CAPA no encontrada o fuera de alcance.")
    if (current.version !== input.expectedVersion) throw new Error("La acción cambió en otra sesión. Recarga antes de continuar.")
    const now = new Date().toISOString()
    const [followup] = await client.insert(preventionCapaFollowups).values({
      id: `capaf-${nanoid()}`, actionId: current.id, note: input.note,
      progress: input.progress ?? null, createdByUserId: access.ctx.userId, createdAt: now,
    }).returning()
    const [updated] = await client.update(preventionCapaActions).set({
      version: sql`${preventionCapaActions.version} + 1`, updatedAt: now,
    }).where(and(eq(preventionCapaActions.id, current.id), eq(preventionCapaActions.version, input.expectedVersion))).returning()
    if (!updated) throw new Error("La acción fue actualizada concurrentemente. Recarga antes de continuar.")
    await client.insert(preventionCapaTransitions).values({
      id: `capat-${nanoid()}`, actionId: current.id, changeType: "followup",
      fromStatus: current.status, toStatus: current.status, reason: input.note,
      changeSet: { followupId: followup!.id, progress: input.progress ?? null },
      actorUserId: access.ctx.userId, createdAt: now,
    })
    return { followup: followup!, action: updated }
}

export async function addCapaFollowup(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  await assertOwnCapaVisibleById((args.input as { actionId?: unknown } | null)?.actionId, args.permissions, args.ctx.userId)
  return db.transaction((tx) => addCapaFollowupWithClient(tx, args.input, args))
}

export async function listCapaActions(args: {
  scope: WorksiteScope
  permissions: readonly string[]
  status?: CapaStatus
  sourceType?: string
  worksiteId?: string
  viewerUserId?: string
  limit?: number
  offset?: number
}) {
  requirePermission(args.permissions, "prevention:capa:view")
  if (args.scope.mode === "none") return []
  if (args.worksiteId && !scopeAllows(args.scope, args.worksiteId)) return []
  const effectiveLimit = Math.min(args.limit ?? 500, 500)
  const offset = args.offset ?? 0
  const scopeWhere = args.worksiteId
    ? eq(preventionCapaActions.worksiteId, args.worksiteId)
    : args.scope.mode === "some"
      ? inArray(preventionCapaActions.worksiteId, args.scope.ids)
      : undefined
  return db.select().from(preventionCapaActions).where(and(
    scopeWhere,
    args.status ? eq(preventionCapaActions.status, args.status) : undefined,
    args.sourceType ? eq(preventionCapaActions.sourceType, args.sourceType) : undefined,
    capaOwnOnlyWhere(args.permissions, args.viewerUserId),
  )).orderBy(desc(preventionCapaActions.createdAt)).limit(effectiveLimit).offset(offset)
}

export async function listCapaActionsPage(args: CapaListFilters & {
  permissions: readonly string[]
  quickFilter?: CapaQuickFilter
  limit?: number
  offset?: number
}) {
  requirePermission(args.permissions, "prevention:capa:view")
  if (!capaListIsVisible(args)) return { rows: [], total: 0, limit: args.limit ?? 50, offset: args.offset ?? 0 }
  const effectiveLimit = Math.min(args.limit ?? 50, 500)
  const effectiveOffset = args.offset ?? 0
  const where = and(capaListWhere(args), capaQuickFilterWhere(args.quickFilter))
  const [rows, [totalRow]] = await Promise.all([
    db.select().from(preventionCapaActions).where(where).orderBy(desc(preventionCapaActions.createdAt)).limit(effectiveLimit).offset(effectiveOffset),
    db.select({ count: sql<number>`count(*)::int` }).from(preventionCapaActions).where(where),
  ])
  // El nombre del responsable actual. Sin esto la lista mostraba "Usuario
  // asignado" y quien tenía la acción no podía reconocerse en la tabla. Misma
  // técnica que el export (mapa por id sobre la página, no un join que
  // cambiaría la forma de la fila).
  const responsibleIds = [...new Set(rows.map((item) => item.responsibleUserId).filter((id): id is string => !!id))]
  const userRows = responsibleIds.length > 0
    ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, responsibleIds))
    : []
  const userName = new Map(userRows.map((item) => [item.id, item.name]))
  return {
    rows: rows.map((item) => ({
      ...item,
      responsibleName: item.responsibleUserId ? userName.get(item.responsibleUserId) ?? null : null,
    })),
    total: totalRow?.count ?? 0,
    limit: effectiveLimit,
    offset: effectiveOffset,
  }
}

export async function getCapaActionBundle(args: {
  actionId: string
  scope: WorksiteScope
  permissions: readonly string[]
  viewerUserId?: string
}) {
  requirePermission(args.permissions, "prevention:capa:view")
  const [action] = await db.select().from(preventionCapaActions)
    .where(eq(preventionCapaActions.id, args.actionId)).limit(1)
  if (!action || !scopeAllows(args.scope, action.worksiteId)) throw new Error("Acción CAPA no encontrada o fuera de alcance.")
  assertCapaRowVisible(action, args.permissions, args.viewerUserId)
  const [transitions, followups, evidence] = await Promise.all([
    db.select().from(preventionCapaTransitions).where(eq(preventionCapaTransitions.actionId, action.id)).orderBy(preventionCapaTransitions.createdAt),
    db.select().from(preventionCapaFollowups).where(eq(preventionCapaFollowups.actionId, action.id)).orderBy(preventionCapaFollowups.createdAt),
    db.select().from(preventionCapaEvidence).where(eq(preventionCapaEvidence.actionId, action.id)).orderBy(preventionCapaEvidence.createdAt),
  ])
  // IR-8: nombre de quien hizo cada paso. Los usuarios asignables de la pantalla no incluyen a quien ya no es responsable.
  const authorIds = [...new Set([
    ...transitions.map((item) => item.actorUserId),
    ...followups.map((item) => item.createdByUserId),
    ...evidence.map((item) => item.uploadedByUserId),
  ])]
  const names = new Map(authorIds.length === 0 ? [] : (await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, authorIds))).map((row) => [row.id, row.name]))
  return {
    action,
    transitions: transitions.map((item) => ({ ...item, actorName: names.get(item.actorUserId) ?? null })),
    followups: followups.map((item) => ({ ...item, authorName: names.get(item.createdByUserId) ?? null })),
    evidence: evidence.map((item) => ({ ...item, uploadedByName: names.get(item.uploadedByUserId) ?? null })),
  }
}

/**
 * Tarjetas de /prevencion/capa. Honran los mismos filtros de servidor que
 * `listCapaActionsPage` (faena, fuente, estado) y quedan sin filtro cuando se
 * llaman sólo con el alcance —el tablero de inicio—. El filtro rápido (`vista`)
 * no entra: es la tarjeta misma, lo que se está contando. La pantalla sólo muestra
 * «Vencidas», «Exigen detener la tarea» y «Por conciliar»; `open` y
 * `pendingVerification` los sigue leyendo el tablero (en la pantalla son pestañas).
 */
export async function getCapaDashboardCounts(args: CapaListFilters & {
  permissions: readonly string[]
}) {
  requirePermission(args.permissions, "prevention:capa:view")
  if (!capaListIsVisible(args)) {
    return { open: 0, overdue: 0, pendingVerification: 0, unreconciled: 0, immediateStop: 0 }
  }
  const today = chileToday()
  const [row] = await db.select({
    open: sql<number>`count(*) filter (where ${preventionCapaActions.status} not in ('closed', 'cancelled'))::int`,
    overdue: sql<number>`count(*) filter (where ${preventionCapaActions.status} not in ('verified', 'closed', 'cancelled') and ${preventionCapaActions.targetDate} < ${today})::int`,
    pendingVerification: sql<number>`count(*) filter (where ${preventionCapaActions.status} = 'pending_verification')::int`,
    unreconciled: sql<number>`count(*) filter (where ${preventionCapaActions.reconciliationStatus} <> 'reconciled')::int`,
    immediateStop: sql<number>`count(*) filter (where ${preventionCapaActions.requiresImmediateStop} = true and ${preventionCapaActions.status} not in ('closed', 'cancelled'))::int`,
  }).from(preventionCapaActions).where(capaListWhere(args))
  return {
    open: row?.open ?? 0,
    overdue: row?.overdue ?? 0,
    pendingVerification: row?.pendingVerification ?? 0,
    unreconciled: row?.unreconciled ?? 0,
    immediateStop: row?.immediateStop ?? 0,
  }
}

/**
 * Contadores de las pestañas de estado de /prevencion/capa. Cuentan con los mismos
 * filtros que la lista —misma cláusula y misma puerta de alcance— pero SIN el de
 * estado: cada pestaña dice cuántas filas mostraría. El filtro rápido (`vista`: una
 * condición que cruza los estados) sí entra, porque sigue aplicado a la lista.
 * Un `status` que llegue aquí se ignora a propósito.
 */
export async function getCapaStatusCounts(args: Omit<CapaListFilters, "status"> & {
  permissions: readonly string[]
  quickFilter?: CapaQuickFilter
}): Promise<CapaStatusCounts> {
  requirePermission(args.permissions, "prevention:capa:view")
  if (!capaListIsVisible(args)) return buildCapaStatusCounts([])
  const rows = await db.select({
    status: preventionCapaActions.status,
    total: sql<number>`count(*)::int`,
  }).from(preventionCapaActions)
    .where(and(capaListWhere({ ...args, status: undefined }), capaQuickFilterWhere(args.quickFilter)))
    .groupBy(preventionCapaActions.status)
  return buildCapaStatusCounts(rows)
}

/**
 * Quién puede hacerse cargo de algo en una faena: usuarios activos asignados a
 * ella. Sin chequeo de permiso — lo pone cada puerta, porque los dos
 * llamadores exigen permisos distintos sobre la misma pregunta.
 *
 * Existe separada de `listAssignableCapaUsers` porque el motor de inspecciones
 * poblaba el responsable de la CAPA con `listInspectionAssignees`, que devuelve
 * quienes tienen `prevention:inspections:execute`. Un mecánico que sólo repara
 * no aparecía en el selector, aunque el servicio lo aceptaba: "quien ejecuta la
 * inspección" y "quien corrige el hallazgo" no son la misma población.
 */
export async function listWorksiteAssignableUsers(args: {
  worksiteId: string
  scope: WorksiteScope
  /** Origen de la CAPA, para saber quién la cumple (AR-1). Sin él se asume el caso común. */
  context?: CapaActContext
}) {
  if (!scopeAllows(args.scope, args.worksiteId)) return []
  const people = await db.selectDistinct({ id: users.id, name: users.name })
    .from(users)
    .innerJoin(worksiteUsers, and(
      eq(worksiteUsers.userId, users.id),
      eq(worksiteUsers.worksiteId, args.worksiteId),
    ))
    .where(operatingAccount)
    .orderBy(asc(users.name))
  const ableIds = new Set(await capaActorIds(args.worksiteId, args.context))
  return orderCapaAssignees(people.map((person) => {
    const canAct = ableIds.has(person.id)
    return { ...person, canAct, reason: canAct ? null : CAPA_CANNOT_ACT_REASON }
  }))
}

/** De dónde nace la CAPA: define con qué permisos se cumple. */
type CapaActContext = { sourceType?: string | null; sourceId?: string | null }

/** Quién, en la faena, puede cumplir una CAPA de ese origen (`capaActPermissions`). */
async function capaActorIds(worksiteId: string, context: CapaActContext = {}) {
  let equipment = false
  if (context.sourceType === "inspection" && context.sourceId) {
    const [run] = await db.select({ vehicleId: preventionInspectionRuns.subjectVehicleId }).from(preventionInspectionRuns)
      .where(eq(preventionInspectionRuns.id, context.sourceId)).limit(1)
    equipment = Boolean(run?.vehicleId)
  }
  return getUserIdsWithPermissionsForWorksite(capaActPermissions({ sourceType: context.sourceType, equipment }), worksiteId)
}

/**
 * AR-1: un responsable que no puede cumplir la CAPA la deja sin quien la mueva. Corre en las
 * entradas manuales (crear, reasignar, conciliar, derivar un hallazgo), ANTES de abrir la
 * transacción: lee con el `db` global, que dentro de una transacción de PGlite cuelga. Los
 * llamadores automáticos (onway, emergencias, CPHS, PPA, PDTP) no pasan por aquí.
 */
export async function assertCapaResponsibleCanAct(args: {
  responsibleUserId?: string | null
  worksiteId: string
  sourceType?: string | null
  sourceId?: string | null
}) {
  if (!args.responsibleUserId) return
  const ids = await capaActorIds(args.worksiteId, args)
  if (ids.includes(args.responsibleUserId)) return
  throw new Error(`La persona elegida ${CAPA_CANNOT_ACT_REASON}. Elige a otra.`)
}

export async function listAssignableCapaUsers(args: {
  worksiteId: string
  scope: WorksiteScope
  permissions: readonly string[]
  context?: CapaActContext
}) {
  requirePermission(args.permissions, "prevention:capa:view")
  return listWorksiteAssignableUsers(args)
}

export async function listCapaWorksites(args: {
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  requirePermission(args.permissions, "prevention:capa:view")
  if (args.scope.mode === "none") return []
  return db.select({ id: worksites.id, name: worksites.name })
    .from(worksites)
    .where(and(
      eq(worksites.isActive, true),
      args.scope.mode === "some" ? inArray(worksites.id, args.scope.ids) : undefined,
    ))
    .orderBy(asc(worksites.name))
}

export async function reconcileCapaAction(args: {
  input: unknown
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}) {
  requirePermission(args.permissions, "prevention:capa:reconcile")
  const input = capaReconcileSchema.parse(args.input)
  const [before] = await db.select({
    worksiteId: preventionCapaActions.worksiteId,
    sourceType: preventionCapaActions.sourceType,
    sourceId: preventionCapaActions.sourceId,
    responsibleUserId: preventionCapaActions.responsibleUserId,
  }).from(preventionCapaActions).where(eq(preventionCapaActions.id, input.actionId)).limit(1)
  if (before && input.responsibleUserId && input.responsibleUserId !== before.responsibleUserId && scopeAllows(args.scope, before.worksiteId)) {
    await assertCapaResponsibleCanAct({ ...before, responsibleUserId: input.responsibleUserId })
  }
  const reconciled = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(preventionCapaActions)
      .where(eq(preventionCapaActions.id, input.actionId)).limit(1)
    if (!current || !scopeAllows(args.scope, current.worksiteId)) {
      throw new Error("Acción CAPA no encontrada o fuera de alcance.")
    }
    if (current.version !== input.expectedVersion) throw new Error("La acción cambió en otra sesión. Recarga antes de continuar.")
    await assertActiveResponsible(tx, input.responsibleUserId)
    if (input.status === "reconciled" && !input.responsibleUserId) {
      throw new Error("Una CAPA conciliada debe tener un responsable activo asignado.")
    }
    if (input.status === "reconciled" && current.evidenceRequired && ["pending_verification", "verified", "closed"].includes(current.status)) {
      const evidence = await tx.select({ kind: preventionCapaEvidence.kind }).from(preventionCapaEvidence)
        .where(and(
          eq(preventionCapaEvidence.actionId, current.id),
          eq(preventionCapaEvidence.status, "active"),
        ))
      if (!evidence.some((item) => item.kind !== "note")) {
        throw new Error("La acción histórica no puede conciliarse sin evidencia verificable.")
      }
    }
    const now = new Date().toISOString()
    const [updated] = await tx.update(preventionCapaActions).set({
      responsibleUserId: input.responsibleUserId,
      reconciliationStatus: input.status,
      version: sql`${preventionCapaActions.version} + 1`,
      updatedAt: now,
    }).where(and(
      eq(preventionCapaActions.id, current.id),
      eq(preventionCapaActions.version, input.expectedVersion),
    )).returning()
    if (!updated) throw new Error("La acción fue actualizada concurrentemente. Recarga antes de continuar.")
    await tx.insert(preventionCapaTransitions).values({
      id: `capat-${nanoid()}`,
      actionId: current.id,
      changeType: "assignment",
      fromStatus: current.status,
      toStatus: current.status,
      reason: input.reason,
      changeSet: {
        before: { responsibleUserId: current.responsibleUserId, reconciliationStatus: current.reconciliationStatus },
        after: { responsibleUserId: input.responsibleUserId, reconciliationStatus: input.status },
      },
      actorUserId: args.ctx.userId,
      createdAt: now,
    })
    await recordOperationalActivity({
      eventType: "capa.updated",
      module: "capa",
      entityType: "capa_action",
      entityId: updated.id,
      entityCode: updated.code,
      worksiteId: updated.worksiteId,
      actorUserId: args.ctx.userId,
      payload: { status: updated.status, reconciliationStatus: updated.reconciliationStatus },
    }, tx)
    return updated
  })
  if (before && reconciled.responsibleUserId && reconciled.responsibleUserId !== before.responsibleUserId) {
    notifyAfterCommit(() => notifyCapaAssigned(reconciled, args.ctx.userId))
  }
  return reconciled
}

function capaStatusLabel(status: string) {
  return ({
    pending: "Pendiente",
    in_progress: "En proceso",
    pending_verification: "Pendiente de verificación",
    verified: "Verificada",
    closed: "Cerrada",
    reopened: "Reabierta",
    cancelled: "Cancelada",
  } as Record<string, string>)[status] ?? status
}

export async function buildCapaExport(args: {
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<ReportData> {
  const actions = await listCapaActions({ ...args, viewerUserId: args.ctx.userId })
  const actionIds = actions.slice(0, 10_000).map((item) => item.id)
  const rowLimitApplied = actions.length > 10_000
  // Mismo rastro que el registro de incidentes (`buildIncidentRegisterExport`):
  // el Excel CAPA saca hallazgos, responsables y evidencia de la plataforma, y
  // sin esta línea no quedaba quién lo descargó ni cuántas acciones llevaba.
  await recordAudit({
    userId: args.ctx.userId,
    action: "export",
    entityType: "prevention_capa_register",
    entityId: "scope",
    newState: { actionCount: actionIds.length, rowLimitApplied },
    reason: "Exportación Excel de acciones CAPA dentro del alcance autorizado",
    ipAddress: args.ctx.ip,
  })
  if (actionIds.length === 0) {
    return {
      filenameBase: `capa_${todayInChile()}`,
      worksheetName: "Acciones CAPA",
      headers: ["Código", "Fuente", "Estado"],
      rows: [],
      rowLimitApplied,
    }
  }
  const [transitions, evidence, followups, worksiteRows, userRows] = await Promise.all([
    db.select().from(preventionCapaTransitions).where(inArray(preventionCapaTransitions.actionId, actionIds)).orderBy(asc(preventionCapaTransitions.createdAt)),
    db.select().from(preventionCapaEvidence).where(inArray(preventionCapaEvidence.actionId, actionIds)).orderBy(asc(preventionCapaEvidence.createdAt)),
    db.select().from(preventionCapaFollowups).where(inArray(preventionCapaFollowups.actionId, actionIds)).orderBy(asc(preventionCapaFollowups.createdAt)),
    db.select({ id: worksites.id, name: worksites.name }).from(worksites)
      .where(inArray(worksites.id, [...new Set(actions.map((item) => item.worksiteId))])),
    db.select({ id: users.id, name: users.name }).from(users)
      .where(inArray(users.id, [
        ...new Set(actions.flatMap((item) => [item.responsibleUserId, item.createdByUserId, item.completedByUserId, item.verifiedByUserId].filter((id): id is string => id !== null && id !== undefined))),
      ])),
  ])
  const worksiteName = new Map(worksiteRows.map((item) => [item.id, item.name]))
  const userName = new Map(userRows.map((item) => [item.id, item.name]))
  const evidenceCount = new Map<string, number>()
  for (const item of evidence) {
    if (item.status === "active" && item.kind !== "note") evidenceCount.set(item.actionId, (evidenceCount.get(item.actionId) ?? 0) + 1)
  }
  return {
    filenameBase: `capa_${todayInChile()}`,
    worksheetName: "Acciones CAPA",
    headers: [
      "Código", "Fuente", "ID fuente", "Faena", "Hallazgo", "Medida inmediata", "Causa raíz",
      "Acción", "Responsable", "Responsable histórico", "Prioridad", "Fecha objetivo", "Estado",
      "Evidencia exigida", "Evidencias", "Eficacia", "Evaluación de eficacia", "Conciliación",
      "Creada por", "Creada", "Completada por", "Completada", "Verificada por", "Verificada",
      "Cerrada por", "Cerrada", "Versión",
    ],
    rows: actions.slice(0, 10_000).map((item) => [
      item.code, item.sourceType, item.sourceId, worksiteName.get(item.worksiteId) ?? item.worksiteId,
      excelSafe(item.finding), excelSafe(item.immediateMeasure), excelSafe(item.rootCause), excelSafe(item.actionDescription),
      item.responsibleUserId ? userName.get(item.responsibleUserId) ?? item.responsibleUserId : "Sin asignar",
      excelSafe(item.responsibleSnapshot), item.priority, excelPlainDate(item.targetDate) ?? item.targetDate, capaStatusLabel(item.status),
      item.evidenceRequired ? "Sí" : "No", evidenceCount.get(item.id) ?? 0, item.effectivenessStatus,
      excelSafe(item.effectivenessAssessment), item.reconciliationStatus,
      userName.get(item.createdByUserId) ?? item.createdByUserId, excelDateTime(item.createdAt),
      item.completedByUserId ? userName.get(item.completedByUserId) ?? item.completedByUserId : "", excelDateTime(item.completedAt),
      item.verifiedByUserId ? userName.get(item.verifiedByUserId) ?? item.verifiedByUserId : "", excelDateTime(item.verifiedAt),
      item.closedByUserId ? userName.get(item.closedByUserId) ?? item.closedByUserId : "", excelDateTime(item.closedAt), item.version,
    ]),
    columnFormats: { 11: EXCEL_DATE_FORMAT },
    sheets: [
      {
        worksheetName: "Acciones CAPA",
        headers: [
          "Código", "Fuente", "ID fuente", "Faena", "Hallazgo", "Medida inmediata", "Causa raíz",
          "Acción", "Responsable", "Responsable histórico", "Prioridad", "Fecha objetivo", "Estado",
          "Evidencia exigida", "Evidencias", "Eficacia", "Evaluación de eficacia", "Conciliación",
          "Creada por", "Creada", "Completada por", "Completada", "Verificada por", "Verificada",
          "Cerrada por", "Cerrada", "Versión",
        ],
        rows: actions.slice(0, 10_000).map((item) => [
          item.code, item.sourceType, item.sourceId, worksiteName.get(item.worksiteId) ?? item.worksiteId,
          excelSafe(item.finding), excelSafe(item.immediateMeasure), excelSafe(item.rootCause), excelSafe(item.actionDescription),
          item.responsibleUserId ? userName.get(item.responsibleUserId) ?? item.responsibleUserId : "Sin asignar",
          excelSafe(item.responsibleSnapshot), item.priority, excelPlainDate(item.targetDate) ?? item.targetDate, capaStatusLabel(item.status),
          item.evidenceRequired ? "Sí" : "No", evidenceCount.get(item.id) ?? 0, item.effectivenessStatus,
          excelSafe(item.effectivenessAssessment), item.reconciliationStatus,
          userName.get(item.createdByUserId) ?? item.createdByUserId, excelDateTime(item.createdAt),
          item.completedByUserId ? userName.get(item.completedByUserId) ?? item.completedByUserId : "", excelDateTime(item.completedAt),
          item.verifiedByUserId ? userName.get(item.verifiedByUserId) ?? item.verifiedByUserId : "", excelDateTime(item.verifiedAt),
          item.closedByUserId ? userName.get(item.closedByUserId) ?? item.closedByUserId : "", excelDateTime(item.closedAt), item.version,
        ]),
        columnFormats: { 11: EXCEL_DATE_FORMAT },
      },
      {
        worksheetName: "Transiciones",
        headers: ["Acción", "Tipo", "Estado anterior", "Estado nuevo", "Motivo", "Actor", "Fecha"],
        rows: transitions.map((item) => [
          item.actionId, item.changeType, capaStatusLabel(item.fromStatus ?? ""), capaStatusLabel(item.toStatus ?? ""),
          excelSafe(item.reason), userName.get(item.actorUserId) ?? item.actorUserId, excelDateTime(item.createdAt),
        ]),
      },
      {
        worksheetName: "Evidencias",
        headers: ["Acción", "Tipo", "Referencia", "Descripción", "Estado", "Motivo supersesión", "SHA-256", "Cargada por", "Fecha"],
        rows: evidence.map((item) => [
          item.actionId, item.kind, excelSafe(item.reference), excelSafe(item.description), item.status,
          excelSafe(item.supersessionReason), item.checksumSha256 ?? "",
          userName.get(item.uploadedByUserId) ?? item.uploadedByUserId, excelDateTime(item.createdAt),
        ]),
      },
      {
        worksheetName: "Seguimientos",
        headers: ["Acción", "Nota", "Avance", "Registrado por", "Fecha"],
        rows: followups.map((item) => [
          item.actionId, excelSafe(item.note), item.progress ?? "", userName.get(item.createdByUserId) ?? item.createdByUserId, excelDateTime(item.createdAt),
        ]),
      },
    ],
    rowLimitApplied,
  }
}

/**
 * Evidencia subida desde la propia CAPA (`storage/capa-evidence/`).
 *
 * La subida calcula el SHA-256 en el servidor, pero el formulario lo devuelve
 * junto con la ruta y hasta ahora se guardaban tal cual: un checksum inventado,
 * o una ruta a un archivo que no existe, bastaba para que el contrato de
 * evidencia diera por implementada la acción. Por eso el checksum se recalcula
 * sobre el archivo guardado. Y una ruta ya vinculada a una CAPA de otra faena no
 * se adopta, mismo criterio que `assertPdtpEvidenceLinkable` para el PDTP.
 *
 * Sin registro de dueño de la subida (como `pdtp_evidence_uploads`): el nombre
 * es un nanoid de 20 caracteres y no hay ruta para descargarlo, así que lo que
 * importa acá es que el archivo sea el declarado. Rutas de otros directorios no
 * se tocan.
 */
async function assertCapaEvidenceFileAuthentic(
  client: DB | Tx,
  input: { reference: string; checksumSha256?: string | null; worksiteId: string },
): Promise<void> {
  const absolutePath = resolveCapaEvidenceFile(input.reference)
  if (!absolutePath) return

  let content: Buffer
  try {
    content = await readFile(absolutePath)
  } catch {
    throw new Error("El archivo de evidencia no está en el almacenamiento. Vuelve a subirlo.")
  }
  const actual = createHash("sha256").update(content).digest("hex")
  if (!input.checksumSha256 || actual !== input.checksumSha256.toLowerCase()) {
    throw new Error("El archivo de evidencia no corresponde al que se subió. Vuelve a subirlo.")
  }

  const linkedElsewhere = await client.select({ worksiteId: preventionCapaActions.worksiteId })
    .from(preventionCapaEvidence)
    .innerJoin(preventionCapaActions, eq(preventionCapaActions.id, preventionCapaEvidence.actionId))
    .where(and(
      eq(preventionCapaEvidence.reference, input.reference),
      ne(preventionCapaActions.worksiteId, input.worksiteId),
    ))
    .limit(1)
  if (linkedElsewhere.length > 0) {
    throw new Error("Este archivo de evidencia ya está vinculado a una acción de otra faena. Sube el archivo desde esta faena.")
  }
}
