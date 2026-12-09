/**
 * lib/services/prevention-substances.ts
 *
 * Contrato compartido de la Tanda 3 del plan normativo (Paso 0). Lo completa la
 * línea 3-E (sustancias peligrosas y lodos). `listSubstancesForPosition` arma el
 * bloque N°4 del registro de información de riesgos (art. 15 inc. 3 N°4 DS 44:
 * productos y sustancias según la HDS y el etiquetado).
 */

import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm"
import { z } from "zod"
import { db, type DB, type Tx } from "@/db"
import {
  preventionEvidenceUploads,
  preventionHazardousSubstances,
  preventionRiskEntries,
  preventionRiskMatrices,
  preventionSdsDeliveries,
  preventionSludgeGenerators,
  preventionSubstancePositions,
  products,
  users,
  workerPositions,
  worksites,
} from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import {
  HAZARD_CLASSES,
  SDS_DOCUMENT_TYPES,
  SLUDGE_CLASSES,
  normalizeHazardClasses,
  normalizeUnNumber,
  sdsState,
  sludgeAuthorizationStatus,
  type SdsState,
  type SludgeAuthorizationStatus,
} from "@/lib/prevention/substances"
import { todayInChile } from "@/lib/utils"

type Client = DB | Tx

export interface SubstanceForPosition {
  id: string
  name: string
  sdsPath: string | null
  sdsIssuedOn: string | null
  sdsVersion: string | null
  hazardClasses: string[]
  unNumber: string | null
  storage: string | null
}

/** Sustancias vigentes que usa el puesto (`worker_positions.id`), por nombre. */
export async function listSubstancesForPosition(positionId: string, client: Client = db): Promise<SubstanceForPosition[]> {
  return client
    .select({
      id:            preventionHazardousSubstances.id,
      name:          preventionHazardousSubstances.name,
      sdsPath:       preventionHazardousSubstances.sdsPath,
      sdsIssuedOn:   preventionHazardousSubstances.sdsIssuedOn,
      sdsVersion:    preventionHazardousSubstances.sdsVersion,
      hazardClasses: preventionHazardousSubstances.hazardClasses,
      unNumber:      preventionHazardousSubstances.unNumber,
      storage:       preventionHazardousSubstances.storage,
    })
    .from(preventionSubstancePositions)
    .innerJoin(preventionHazardousSubstances, eq(preventionHazardousSubstances.id, preventionSubstancePositions.substanceId))
    .where(and(
      eq(preventionSubstancePositions.workerPositionId, positionId),
      eq(preventionHazardousSubstances.status, "vigente"),
    ))
    .orderBy(asc(preventionHazardousSubstances.name))
}

// ── Permisos, alcance y errores ───────────────────────────────────────────

export const SUBSTANCES_VIEW_PERMISSION = "prevention:substances:view"
export const SUBSTANCES_MANAGE_PERMISSION = "prevention:substances:manage"

export interface SubstancesAccess {
  userId: string
  userEmail?: string
  /** `"all"` o las faenas visibles (como `serviceWorksiteScope`). */
  scope: string[] | "all"
  permissions: readonly string[]
}

/** Error de dominio: su mensaje se le muestra a la persona tal cual. */
export class SubstancesError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "SubstancesError"
  }
}

function requireManage(access: SubstancesAccess) {
  if (!access.permissions.includes(SUBSTANCES_MANAGE_PERMISSION)) throw new SubstancesError("No tienes permiso para esta operación.")
}

function worksiteVisible(scope: SubstancesAccess["scope"], worksiteId: string | null): boolean {
  return worksiteId === null || scope === "all" || scope.includes(worksiteId)
}

/** Un generador de otra faena (o corporativo, sin faena) sólo lo modifica quien tiene alcance sobre esa faena (o `all`). */
function assertCanTouchGenerator(scope: SubstancesAccess["scope"], currentWorksiteId: string | null) {
  const allowed = scope === "all" || (currentWorksiteId !== null && scope.includes(currentWorksiteId))
  if (!allowed) throw new SubstancesError("El generador es de una faena fuera de tu alcance.")
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.")
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((v) => (v ? v : null))
const optionalDate = z.string().trim().optional().transform((v) => (v ? v : null)).pipe(isoDate.nullable())

/**
 * El archivo tiene que haberse subido a la plataforma en el dominio `substances`
 * por quien lo vincula. La HDS y la autorización son de la empresa, no de una
 * faena: no se usa `claimPreventionEvidenceUpload` (liga a una faena).
 * Si el archivo es el que el registro ya tenía, no se vuelve a exigir.
 */
async function assertEvidence(client: Client, path: string | null, current: string | null, userId: string) {
  if (!path || path === current) return
  const [row] = await client.select().from(preventionEvidenceUploads).where(eq(preventionEvidenceUploads.path, path)).limit(1)
  if (!row || row.domain !== "substances") throw new SubstancesError("El archivo debe subirse a la plataforma desde este formulario.")
  if (row.uploadedByUserId !== userId) throw new SubstancesError("Sólo quien subió el archivo puede vincularlo.")
}

// ── Catálogo de sustancias ────────────────────────────────────────────────

export interface SubstanceRow {
  id: string
  name: string
  productId: string | null
  productName: string | null
  sdsPath: string | null
  sdsIssuedOn: string | null
  sdsVersion: string | null
  sdsState: SdsState
  hazardClasses: string[]
  unNumber: string | null
  storage: string | null
  incompatibilities: string | null
  riskEntryId: string | null
  riskLabel: string | null
  status: string
  positionIds: string[]
  positionNames: string[]
}

export async function listSubstances(access: SubstancesAccess, options: { includeRetired?: boolean } = {}): Promise<SubstanceRow[]> {
  if (!access.permissions.includes(SUBSTANCES_VIEW_PERMISSION)) throw new SubstancesError("No tienes permiso para esta operación.")
  const rows = await db.select({
    substance: preventionHazardousSubstances,
    productName: products.name,
    riskHazard: preventionRiskEntries.hazard,
    riskText: preventionRiskEntries.risk,
  }).from(preventionHazardousSubstances)
    .leftJoin(products, eq(products.id, preventionHazardousSubstances.productId))
    .leftJoin(preventionRiskEntries, eq(preventionRiskEntries.id, preventionHazardousSubstances.riskEntryId))
    .where(options.includeRetired ? undefined : eq(preventionHazardousSubstances.status, "vigente"))
    .orderBy(asc(preventionHazardousSubstances.name))
  if (rows.length === 0) return []
  const links = await db.select({
    substanceId: preventionSubstancePositions.substanceId,
    positionId: workerPositions.id,
    positionName: workerPositions.name,
  }).from(preventionSubstancePositions)
    .innerJoin(workerPositions, eq(workerPositions.id, preventionSubstancePositions.workerPositionId))
    .where(inArray(preventionSubstancePositions.substanceId, rows.map((r) => r.substance.id)))
    .orderBy(asc(workerPositions.name))
  return rows.map(({ substance, productName, riskHazard, riskText }) => {
    const mine = links.filter((l) => l.substanceId === substance.id)
    return {
      id: substance.id, name: substance.name, productId: substance.productId, productName,
      sdsPath: substance.sdsPath, sdsIssuedOn: substance.sdsIssuedOn, sdsVersion: substance.sdsVersion,
      sdsState: sdsState(substance),
      hazardClasses: substance.hazardClasses, unNumber: substance.unNumber,
      storage: substance.storage, incompatibilities: substance.incompatibilities,
      riskEntryId: substance.riskEntryId,
      riskLabel: riskHazard || riskText ? [riskHazard, riskText].filter(Boolean).join(" · ") : null,
      status: substance.status,
      positionIds: mine.map((l) => l.positionId), positionNames: mine.map((l) => l.positionName),
    }
  })
}

const substanceSchema = z.object({
  id: z.string().trim().optional(),
  name: z.string().trim().min(2, "Escribe el nombre de la sustancia.").max(200),
  productId: optionalText(100),
  sdsPath: optionalText(500),
  sdsIssuedOn: optionalDate,
  sdsVersion: optionalText(60),
  hazardClasses: z.array(z.string()).default([]),
  unNumber: z.string().optional(),
  storage: optionalText(1000),
  incompatibilities: optionalText(1000),
  riskEntryId: optionalText(100),
  positionIds: z.array(z.string()).default([]),
})

/** Crea o corrige una sustancia (con `id`). Reemplaza los puestos que la usan. */
export async function saveSubstance(input: unknown, access: SubstancesAccess): Promise<{ id: string }> {
  requireManage(access)
  const parsed = substanceSchema.safeParse(input)
  if (!parsed.success) throw new SubstancesError(parsed.error.issues[0]?.message ?? "Revisa los datos de la sustancia.")
  const data = parsed.data
  const unNumber = normalizeUnNumber(data.unNumber)
  if (unNumber === undefined) throw new SubstancesError("El N° ONU son cuatro dígitos, por ejemplo UN1993.")
  const unknownClass = data.hazardClasses.find((c) => !(HAZARD_CLASSES as readonly string[]).includes(c))
  if (unknownClass) throw new SubstancesError("Una clase de peligro no es válida.")
  const hazardClasses = normalizeHazardClasses(data.hazardClasses)
  const positionIds = [...new Set(data.positionIds)]

  return db.transaction(async (tx) => {
    const [clash] = await tx.select({ id: preventionHazardousSubstances.id }).from(preventionHazardousSubstances)
      .where(and(sql`lower(${preventionHazardousSubstances.name}) = lower(${data.name})`, eq(preventionHazardousSubstances.status, "vigente"))).limit(1)
    if (clash && clash.id !== data.id) throw new SubstancesError("Ya hay una sustancia vigente con ese nombre.")

    if (data.productId) {
      const [product] = await tx.select({ id: products.id }).from(products).where(eq(products.id, data.productId)).limit(1)
      if (!product) throw new SubstancesError("El producto de bodega no existe.")
    }
    if (positionIds.length > 0) {
      const found = await tx.select({ id: workerPositions.id }).from(workerPositions).where(inArray(workerPositions.id, positionIds))
      if (found.length !== positionIds.length) throw new SubstancesError("Uno de los puestos elegidos no existe.")
    }

    const now = new Date().toISOString()
    let id = data.id
    if (id) {
      const [current] = await tx.select().from(preventionHazardousSubstances).where(eq(preventionHazardousSubstances.id, id)).for("update").limit(1)
      if (!current) throw new SubstancesError("La sustancia no existe.")
      if (current.status !== "vigente") throw new SubstancesError("La sustancia está retirada: no se puede modificar.")
      await assertEvidence(tx, data.sdsPath, current.sdsPath, access.userId)
      await tx.update(preventionHazardousSubstances).set({
        name: data.name, productId: data.productId, sdsPath: data.sdsPath, sdsIssuedOn: data.sdsIssuedOn, sdsVersion: data.sdsVersion,
        hazardClasses, unNumber, storage: data.storage, incompatibilities: data.incompatibilities, riskEntryId: data.riskEntryId, updatedAt: now,
      }).where(eq(preventionHazardousSubstances.id, id))
      await recordAudit({
        userId: access.userId, userEmail: access.userEmail, action: "update", entityType: "prevention_hazardous_substance", entityId: id,
        oldState: { name: current.name, sdsPath: current.sdsPath, hazardClasses: current.hazardClasses, unNumber: current.unNumber },
        newState: { name: data.name, sdsPath: data.sdsPath, hazardClasses, unNumber },
      }, tx)
    } else {
      id = `hsub-${nanoid()}`
      await assertEvidence(tx, data.sdsPath, null, access.userId)
      await tx.insert(preventionHazardousSubstances).values({
        id, name: data.name, productId: data.productId, sdsPath: data.sdsPath, sdsIssuedOn: data.sdsIssuedOn, sdsVersion: data.sdsVersion,
        hazardClasses, unNumber, storage: data.storage, incompatibilities: data.incompatibilities, riskEntryId: data.riskEntryId,
        status: "vigente", createdByUserId: access.userId, createdAt: now, updatedAt: now,
      })
      await recordAudit({
        userId: access.userId, userEmail: access.userEmail, action: "create", entityType: "prevention_hazardous_substance", entityId: id,
        newState: { name: data.name, hazardClasses, unNumber },
      }, tx)
    }

    await tx.delete(preventionSubstancePositions).where(eq(preventionSubstancePositions.substanceId, id))
    if (positionIds.length > 0) {
      await tx.insert(preventionSubstancePositions).values(positionIds.map((workerPositionId) => ({ substanceId: id!, workerPositionId })))
    }
    return { id }
  })
}

/** Retira la sustancia del catálogo (`status = 'retirada'`): deja de aparecer en la información de riesgos. */
export async function retireSubstance(substanceId: string, reason: string, access: SubstancesAccess): Promise<void> {
  requireManage(access)
  const why = reason.trim()
  if (why.length < 5) throw new SubstancesError("Escribe el motivo del retiro (al menos 5 caracteres).")
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(preventionHazardousSubstances).where(eq(preventionHazardousSubstances.id, substanceId)).for("update").limit(1)
    if (!current) throw new SubstancesError("La sustancia no existe.")
    if (current.status === "retirada") throw new SubstancesError("La sustancia ya estaba retirada.")
    await tx.update(preventionHazardousSubstances).set({ status: "retirada", updatedAt: new Date().toISOString() })
      .where(eq(preventionHazardousSubstances.id, substanceId))
    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: "update", entityType: "prevention_hazardous_substance", entityId: substanceId,
      oldState: { status: "vigente" }, newState: { status: "retirada" }, reason: why,
    }, tx)
  })
}

export interface SubstanceFormOptions {
  products: { id: string; name: string; sku: string }[]
  positions: { id: string; name: string }[]
  risks: { id: string; label: string; worksiteName: string }[]
}

const MAX_RISK_OPTIONS = 600

/** Listas de los selectores: productos de bodega, puestos y riesgos de las MIPER vigentes. */
export async function getSubstanceFormOptions(): Promise<SubstanceFormOptions> {
  const [productRows, positionRows, riskRows] = await Promise.all([
    db.select({ id: products.id, name: products.name, sku: products.sku }).from(products)
      .where(eq(products.isActive, true)).orderBy(asc(products.name)).limit(2000),
    db.select({ id: workerPositions.id, name: workerPositions.name }).from(workerPositions)
      .where(eq(workerPositions.isActive, true)).orderBy(asc(workerPositions.name)),
    db.select({ id: preventionRiskEntries.id, hazard: preventionRiskEntries.hazard, hazardCode: preventionRiskEntries.hazardCode, risk: preventionRiskEntries.risk, worksiteName: worksites.name })
      .from(preventionRiskEntries)
      .innerJoin(preventionRiskMatrices, eq(preventionRiskMatrices.id, preventionRiskEntries.matrixId))
      .innerJoin(worksites, eq(worksites.id, preventionRiskMatrices.worksiteId))
      .where(eq(preventionRiskMatrices.status, "published"))
      .orderBy(asc(worksites.name), asc(preventionRiskEntries.rowNumber)).limit(MAX_RISK_OPTIONS),
  ])
  return {
    products: productRows,
    positions: positionRows,
    risks: riskRows.map((r) => ({ id: r.id, label: [r.hazard?.trim() || r.hazardCode, r.risk?.trim()].filter(Boolean).join(" · "), worksiteName: r.worksiteName })),
  }
}

// ── Constancias de entrega de la HDS (art. 31 DS 298) ────────────────────

export interface SdsDeliveryRow {
  id: string
  substanceId: string
  substanceName: string
  worksiteId: string | null
  worksiteName: string | null
  deliveredOn: string
  tripOrClient: string
  documentType: string
  documentNumber: string
  recordedByName: string | null
}

export async function listSdsDeliveries(access: SubstancesAccess, filter: { substanceId?: string } = {}): Promise<SdsDeliveryRow[]> {
  if (!access.permissions.includes(SUBSTANCES_VIEW_PERMISSION)) throw new SubstancesError("No tienes permiso para esta operación.")
  const scopeFilter = access.scope === "all" ? undefined : or(isNull(preventionSdsDeliveries.worksiteId), inArray(preventionSdsDeliveries.worksiteId, access.scope.length > 0 ? access.scope : ["__none__"]))
  const rows = await db.select({
    delivery: preventionSdsDeliveries,
    substanceName: preventionHazardousSubstances.name,
    worksiteName: worksites.name,
    recordedByName: users.name,
  }).from(preventionSdsDeliveries)
    .innerJoin(preventionHazardousSubstances, eq(preventionHazardousSubstances.id, preventionSdsDeliveries.substanceId))
    .leftJoin(worksites, eq(worksites.id, preventionSdsDeliveries.worksiteId))
    .leftJoin(users, eq(users.id, preventionSdsDeliveries.recordedByUserId))
    .where(and(filter.substanceId ? eq(preventionSdsDeliveries.substanceId, filter.substanceId) : undefined, scopeFilter))
    .orderBy(desc(preventionSdsDeliveries.deliveredOn), desc(preventionSdsDeliveries.createdAt))
    .limit(500)
  return rows.map(({ delivery, substanceName, worksiteName, recordedByName }) => ({
    id: delivery.id, substanceId: delivery.substanceId, substanceName,
    worksiteId: delivery.worksiteId, worksiteName,
    deliveredOn: delivery.deliveredOn, tripOrClient: delivery.tripOrClient,
    documentType: delivery.documentType, documentNumber: delivery.documentNumber,
    recordedByName,
  }))
}

const deliverySchema = z.object({
  substanceId: z.string().trim().min(1, "Elige la sustancia."),
  worksiteId: optionalText(100),
  deliveredOn: isoDate,
  tripOrClient: z.string().trim().min(2, "Indica el viaje o el cliente.").max(200),
  documentType: z.enum(SDS_DOCUMENT_TYPES, { message: "Elige si fue guía de despacho o factura." }),
  documentNumber: z.string().trim().min(1, "Escribe el número de la guía o de la factura.").max(60),
})

/** Deja constancia de que la HDS se entregó con la carga (art. 31 DS 298): en la guía o la factura. */
export async function recordSdsDelivery(input: unknown, access: SubstancesAccess): Promise<{ id: string }> {
  requireManage(access)
  const parsed = deliverySchema.safeParse(input)
  if (!parsed.success) throw new SubstancesError(parsed.error.issues[0]?.message ?? "Revisa los datos de la entrega.")
  const data = parsed.data
  if (data.deliveredOn > todayInChile()) throw new SubstancesError("La fecha de entrega no puede ser futura.")
  if (!worksiteVisible(access.scope, data.worksiteId)) throw new SubstancesError("La faena está fuera de tu alcance.")

  return db.transaction(async (tx) => {
    const [substance] = await tx.select({ id: preventionHazardousSubstances.id, status: preventionHazardousSubstances.status, sdsPath: preventionHazardousSubstances.sdsPath })
      .from(preventionHazardousSubstances).where(eq(preventionHazardousSubstances.id, data.substanceId)).limit(1)
    if (!substance) throw new SubstancesError("La sustancia no existe.")
    if (substance.status !== "vigente") throw new SubstancesError("La sustancia está retirada.")
    const id = `sdsd-${nanoid()}`
    await tx.insert(preventionSdsDeliveries).values({
      id, substanceId: data.substanceId, worksiteId: data.worksiteId, deliveredOn: data.deliveredOn, tripOrClient: data.tripOrClient,
      documentType: data.documentType, documentNumber: data.documentNumber, recordedByUserId: access.userId,
    })
    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: "create", entityType: "prevention_sds_delivery", entityId: id,
      newState: { substanceId: data.substanceId, documentType: data.documentType, documentNumber: data.documentNumber }, worksiteId: data.worksiteId,
    }, tx)
    return { id }
  })
}

// ── Generadores de lodos (DS 4/2009) ─────────────────────────────────────

export interface SludgeGeneratorRow {
  id: string
  name: string
  worksiteId: string | null
  worksiteName: string | null
  sludgeClass: string
  authorizationNumber: string | null
  authorizationPath: string | null
  authorizationExpiresOn: string | null
  status: string
  authorization: SludgeAuthorizationStatus
}

export async function listSludgeGenerators(access: SubstancesAccess, options: { includeRetired?: boolean; today?: string } = {}): Promise<SludgeGeneratorRow[]> {
  if (!access.permissions.includes(SUBSTANCES_VIEW_PERMISSION)) throw new SubstancesError("No tienes permiso para esta operación.")
  const today = options.today ?? todayInChile()
  const scopeFilter = access.scope === "all" ? undefined : or(isNull(preventionSludgeGenerators.worksiteId), inArray(preventionSludgeGenerators.worksiteId, access.scope.length > 0 ? access.scope : ["__none__"]))
  const rows = await db.select({ generator: preventionSludgeGenerators, worksiteName: worksites.name })
    .from(preventionSludgeGenerators)
    .leftJoin(worksites, eq(worksites.id, preventionSludgeGenerators.worksiteId))
    .where(and(options.includeRetired ? undefined : eq(preventionSludgeGenerators.status, "vigente"), scopeFilter))
    .orderBy(asc(preventionSludgeGenerators.name))
  return rows.map(({ generator, worksiteName }) => ({
    id: generator.id, name: generator.name, worksiteId: generator.worksiteId, worksiteName,
    sludgeClass: generator.sludgeClass, authorizationNumber: generator.authorizationNumber,
    authorizationPath: generator.authorizationPath, authorizationExpiresOn: generator.authorizationExpiresOn,
    status: generator.status,
    authorization: sludgeAuthorizationStatus(generator, today),
  }))
}

const generatorSchema = z.object({
  id: z.string().trim().optional(),
  name: z.string().trim().min(2, "Escribe el nombre del generador.").max(200),
  worksiteId: optionalText(100),
  sludgeClass: z.enum(SLUDGE_CLASSES, { message: "Elige la clase del lodo." }),
  authorizationNumber: optionalText(100),
  authorizationPath: optionalText(500),
  authorizationExpiresOn: optionalDate,
})

/** Crea o corrige un generador de lodos. Con autorización, exige número y vencimiento. */
export async function saveSludgeGenerator(input: unknown, access: SubstancesAccess): Promise<{ id: string }> {
  requireManage(access)
  const parsed = generatorSchema.safeParse(input)
  if (!parsed.success) throw new SubstancesError(parsed.error.issues[0]?.message ?? "Revisa los datos del generador.")
  const data = parsed.data
  const hasAny = Boolean(data.authorizationNumber || data.authorizationPath || data.authorizationExpiresOn)
  if (hasAny && (!data.authorizationNumber || !data.authorizationExpiresOn)) {
    throw new SubstancesError("La autorización sanitaria necesita su número y su fecha de vencimiento.")
  }
  if (!worksiteVisible(access.scope, data.worksiteId)) throw new SubstancesError("La faena está fuera de tu alcance.")
  // Un generador corporativo (sin faena) lo crea o lo convierte sólo quien ve todas las faenas.
  if (data.worksiteId === null && access.scope !== "all") throw new SubstancesError("Elige la faena del generador: sólo quien ve todas las faenas puede dejarlo sin faena.")

  return db.transaction(async (tx) => {
    const now = new Date().toISOString()
    if (data.id) {
      const [current] = await tx.select().from(preventionSludgeGenerators).where(eq(preventionSludgeGenerators.id, data.id)).for("update").limit(1)
      if (!current) throw new SubstancesError("El generador no existe.")
      if (current.status !== "vigente") throw new SubstancesError("El generador está retirado: no se puede modificar.")
      // El alcance se exige sobre la faena ACTUAL del registro (y arriba sobre la nueva, al moverlo).
      assertCanTouchGenerator(access.scope, current.worksiteId)
      await assertEvidence(tx, data.authorizationPath, current.authorizationPath, access.userId)
      await tx.update(preventionSludgeGenerators).set({
        name: data.name, worksiteId: data.worksiteId, sludgeClass: data.sludgeClass, authorizationNumber: data.authorizationNumber,
        authorizationPath: data.authorizationPath, authorizationExpiresOn: data.authorizationExpiresOn, updatedAt: now,
      }).where(eq(preventionSludgeGenerators.id, data.id))
      await recordAudit({
        userId: access.userId, userEmail: access.userEmail, action: "update", entityType: "prevention_sludge_generator", entityId: data.id,
        oldState: { sludgeClass: current.sludgeClass, authorizationExpiresOn: current.authorizationExpiresOn },
        newState: { sludgeClass: data.sludgeClass, authorizationExpiresOn: data.authorizationExpiresOn }, worksiteId: data.worksiteId,
      }, tx)
      return { id: data.id }
    }
    const id = `slgen-${nanoid()}`
    await assertEvidence(tx, data.authorizationPath, null, access.userId)
    await tx.insert(preventionSludgeGenerators).values({
      id, name: data.name, worksiteId: data.worksiteId, sludgeClass: data.sludgeClass, authorizationNumber: data.authorizationNumber,
      authorizationPath: data.authorizationPath, authorizationExpiresOn: data.authorizationExpiresOn,
      status: "vigente", createdByUserId: access.userId, createdAt: now, updatedAt: now,
    })
    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: "create", entityType: "prevention_sludge_generator", entityId: id,
      newState: { name: data.name, sludgeClass: data.sludgeClass }, worksiteId: data.worksiteId,
    }, tx)
    return { id }
  })
}

export async function retireSludgeGenerator(generatorId: string, reason: string, access: SubstancesAccess): Promise<void> {
  requireManage(access)
  const why = reason.trim()
  if (why.length < 5) throw new SubstancesError("Escribe el motivo del retiro (al menos 5 caracteres).")
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(preventionSludgeGenerators).where(eq(preventionSludgeGenerators.id, generatorId)).for("update").limit(1)
    if (!current) throw new SubstancesError("El generador no existe.")
    assertCanTouchGenerator(access.scope, current.worksiteId)
    if (current.status === "retirado") throw new SubstancesError("El generador ya estaba retirado.")
    await tx.update(preventionSludgeGenerators).set({ status: "retirado", updatedAt: new Date().toISOString() }).where(eq(preventionSludgeGenerators.id, generatorId))
    await recordAudit({
      userId: access.userId, userEmail: access.userEmail, action: "update", entityType: "prevention_sludge_generator", entityId: generatorId,
      oldState: { status: "vigente" }, newState: { status: "retirado" }, reason: why, worksiteId: current.worksiteId,
    }, tx)
  })
}

/** Generadores vigentes con la autorización vencida o por vencer a 30 días (o sin autorización). */
export function sludgeAttention(rows: readonly SludgeGeneratorRow[]): { expired: SludgeGeneratorRow[]; expiring: SludgeGeneratorRow[]; missing: SludgeGeneratorRow[] } {
  const live = rows.filter((r) => r.status === "vigente")
  return {
    expired: live.filter((r) => r.authorization.state === "vencido"),
    expiring: live.filter((r) => r.authorization.state === "por_vencer"),
    missing: live.filter((r) => r.authorization.state === "sin_autorizacion"),
  }
}
