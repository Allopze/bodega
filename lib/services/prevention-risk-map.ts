/**
 * Mapa de riesgos espacial: un plano de planta por faena con marcadores
 * ubicados sobre la imagen, cada uno enlazado a una entrada de la MIPER
 * vigente. Requisito Oro de la certificación CPHS Mutual
 * (`risk_map` en lib/prevention/cphs-certification.ts).
 *
 * Reusa el alcance y los permisos de MIPER (`prevention:risk:view`/`:edit`):
 * es una vista adicional sobre los mismos datos, no un dominio nuevo con
 * permisos propios. La imagen se sube por separado
 * (POST /api/prevencion/cgrd/mapa) — este servicio sólo registra la
 * referencia y los marcadores.
 */
import { and, desc, eq, inArray } from "drizzle-orm"
import { z } from "zod"
import { db, type DB, type Tx } from "@/db"
import {
  preventionRiskEntries,
  preventionRiskMapLayouts,
  preventionRiskMapMarkers,
  preventionRiskMatrices,
  preventionRiskMatrixVersions,
  worksites,
} from "@/db/schema"
import { recordModuleHistory } from "@/lib/audit"
import { nanoid } from "@/lib/id"
import { computeMapCoverage } from "@/lib/prevention/risk-map"
import { effectiveRiskLevel } from "@/lib/prevention/risk-levels"
import type { RiskLegalAccess } from "@/lib/services/prevention-risk-legal"
import { RiskLegalDomainError } from "@/lib/services/prevention-risk-legal-errors"

type Client = DB | Tx

const NOT_FOUND = "Registro preventivo no encontrado o fuera de alcance."

function scopeAllows(scope: RiskLegalAccess["scope"], worksiteId: string) {
  return scope.mode === "all" || (scope.mode === "some" && scope.ids.includes(worksiteId))
}

function requireAccess(access: RiskLegalAccess, permission: string, worksiteId?: string) {
  if (!access.permissions.includes(permission) || (worksiteId && !scopeAllows(access.scope, worksiteId))) {
    throw new RiskLegalDomainError(NOT_FOUND)
  }
}

async function history(client: Client, args: {
  entityType: string
  entityId: string
  worksiteId?: string | null
  changeType: string
  reason: string
  actorUserId?: string | null
}) {
  await recordModuleHistory(client, {
    module: "risk_legal:risk",
    entityType: args.entityType,
    entityId: args.entityId,
    worksiteId: args.worksiteId ?? null,
    changeType: args.changeType,
    reason: args.reason,
    actorUserId: args.actorUserId ?? null,
  })
}

/* ── Plano ────────────────────────────────────────────────────────────────── */

/** Versión sellada vigente de la MIPER de la faena (la más nueva de la matriz publicada). */
export interface CurrentMiper {
  matrixId: string
  /** `null` si la matriz vigente nunca selló una versión (matrices anteriores al sellado). */
  version: { id: string; number: number; approvedAt: string } | null
}

export async function getCurrentMiper(client: Client, worksiteId: string): Promise<CurrentMiper | null> {
  return (await getCurrentMipers(client, [worksiteId])).get(worksiteId) ?? null
}

async function getCurrentMipers(client: Client, worksiteIds: string[]): Promise<Map<string, CurrentMiper>> {
  const result = new Map<string, CurrentMiper>()
  if (worksiteIds.length === 0) return result
  const matrices = await client.select({ id: preventionRiskMatrices.id, worksiteId: preventionRiskMatrices.worksiteId })
    .from(preventionRiskMatrices)
    .where(and(inArray(preventionRiskMatrices.worksiteId, worksiteIds), eq(preventionRiskMatrices.status, "published")))
  if (matrices.length === 0) return result
  const versions = await client.select({
    id: preventionRiskMatrixVersions.id,
    matrixId: preventionRiskMatrixVersions.matrixId,
    number: preventionRiskMatrixVersions.versionNumber,
    approvedAt: preventionRiskMatrixVersions.approvedAt,
  }).from(preventionRiskMatrixVersions)
    .where(inArray(preventionRiskMatrixVersions.matrixId, matrices.map((matrix) => matrix.id)))
    .orderBy(desc(preventionRiskMatrixVersions.versionNumber))
  for (const matrix of matrices) {
    const latest = versions.find((version) => version.matrixId === matrix.id)
    result.set(matrix.worksiteId, {
      matrixId: matrix.id,
      version: latest ? { id: latest.id, number: latest.number, approvedAt: latest.approvedAt } : null,
    })
  }
  return result
}

const uploadLayoutSchema = z.object({
  worksiteId: z.string().min(1),
  title: z.string().trim().min(3).max(200),
  imagePath: z.string().trim().min(1).max(500),
  imageMimeType: z.string().trim().min(1).max(100),
})

/**
 * Un plano vigente por faena: subir uno nuevo archiva el anterior (no lo
 * borra — sus marcadores y el archivo quedan como historial).
 */
export async function uploadRiskMapLayout(input: unknown, access: RiskLegalAccess) {
  const data = uploadLayoutSchema.parse(input)
  requireAccess(access, "prevention:risk:edit", data.worksiteId)

  return db.transaction(async (tx) => {
    const [worksite] = await tx.select({ id: worksites.id }).from(worksites)
      .where(eq(worksites.id, data.worksiteId)).limit(1)
    if (!worksite) throw new RiskLegalDomainError(NOT_FOUND)

    await tx.update(preventionRiskMapLayouts).set({ status: "archived", updatedAt: new Date().toISOString() })
      .where(and(eq(preventionRiskMapLayouts.worksiteId, data.worksiteId), eq(preventionRiskMapLayouts.status, "active")))

    const [created] = await tx.insert(preventionRiskMapLayouts).values({
      id: `riskmap-${nanoid()}`,
      worksiteId: data.worksiteId,
      title: data.title,
      imagePath: data.imagePath,
      imageMimeType: data.imageMimeType,
      // RIE-10: el mapa queda fechado contra la versión sellada de la MIPER vigente al subirlo.
      miperVersionId: (await getCurrentMiper(tx, data.worksiteId))?.version?.id ?? null,
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo registrar el plano.")

    await history(tx, { entityType: "risk_map_layout", entityId: created.id, worksiteId: data.worksiteId, changeType: "uploaded", reason: `Plano "${data.title}" cargado`, actorUserId: access.userId })
    return created
  })
}

const confirmLayoutSchema = z.object({ layoutId: z.string().min(1) })

/**
 * RIE-11: «Revisé los marcadores contra la MIPER vigente». Fecha el mapa contra
 * la versión sellada de hoy y sube la versión propia del plano. No mueve ni crea
 * marcadores: eso lo decide quien revisa.
 */
export async function confirmRiskMapUpToDate(input: unknown, access: RiskLegalAccess) {
  const data = confirmLayoutSchema.parse(input)

  return db.transaction(async (tx) => {
    // Bloquea el plano: dos confirmaciones a la vez no pisan `version`.
    const [layout] = await tx.select().from(preventionRiskMapLayouts)
      .where(eq(preventionRiskMapLayouts.id, data.layoutId)).for("update").limit(1)
    if (!layout) throw new RiskLegalDomainError(NOT_FOUND)
    requireAccess(access, "prevention:risk:edit", layout.worksiteId)
    if (layout.status !== "active") throw new RiskLegalDomainError("Sólo se puede actualizar el plano vigente de la faena.")

    const current = await getCurrentMiper(tx, layout.worksiteId)
    if (!current) throw new RiskLegalDomainError("No hay MIPER vigente en esta faena: no se pueden ubicar riesgos.")
    if (!current.version) throw new RiskLegalDomainError("La MIPER vigente aún no tiene una versión sellada contra la cual fechar el mapa.")

    // «Al día» fecha el plano contra la versión vigente de la MIPER; la cobertura es
    // otra medida. No se bloquea con riesgos críticos sin ubicar: los hay sin lugar
    // físico en el plano (conducción en ruta, psicosociales, trayecto). Se deja
    // constancia de cuántos quedaron fuera y la pantalla lo avisa.
    const entryRows = await tx.select({
      id: preventionRiskEntries.id, hazard: preventionRiskEntries.hazard, residualLevel: preventionRiskEntries.residualLevel, classification: preventionRiskEntries.classification,
    }).from(preventionRiskEntries).where(eq(preventionRiskEntries.matrixId, current.matrixId))
    const placedRows = await tx.select({ riskEntryId: preventionRiskMapMarkers.riskEntryId }).from(preventionRiskMapMarkers)
      .where(eq(preventionRiskMapMarkers.layoutId, layout.id))
    const coverage = computeMapCoverage(
      entryRows.map((row) => ({ id: row.id, hazard: row.hazard ?? "", riskLevel: effectiveRiskLevel(row) ?? "medium" })),
      placedRows,
    )

    const [updated] = await tx.update(preventionRiskMapLayouts).set({
      miperVersionId: current.version.id,
      version: layout.version + 1,
      updatedAt: new Date().toISOString(),
    }).where(eq(preventionRiskMapLayouts.id, layout.id)).returning()
    await history(tx, { entityType: "risk_map_layout", entityId: layout.id, worksiteId: layout.worksiteId, changeType: "reviewed", reason: `Mapa revisado contra la MIPER v${current.version.number} (ubicados ${coverage.placed} de ${coverage.total} riesgos Importantes e Intolerables)`, actorUserId: access.userId })
    return { ...updated, coverage: { placed: coverage.placed, total: coverage.total, missing: coverage.missing.length } }
  })
}

/**
 * ¿El peligro pertenece a la matriz MIPER VIGENTE (publicada) de esa faena?
 *
 * Una sola definición para todo lo que se ancla a un peligro —el marcador del
 * plano y el permiso de trabajo (#21)—: ni el riesgo de otro centro de trabajo,
 * ni el de un borrador o una versión reemplazada.
 */
export async function isPublishedRiskEntryOfWorksite(client: Client, riskEntryId: string, worksiteId: string): Promise<boolean> {
  const [entry] = await client.select({ worksiteId: preventionRiskMatrices.worksiteId })
    .from(preventionRiskEntries)
    .innerJoin(preventionRiskMatrices, eq(preventionRiskMatrices.id, preventionRiskEntries.matrixId))
    .where(and(eq(preventionRiskEntries.id, riskEntryId), eq(preventionRiskMatrices.status, "published"))).limit(1)
  return Boolean(entry) && entry!.worksiteId === worksiteId
}

/* ── Marcadores ───────────────────────────────────────────────────────────── */

const addMarkerSchema = z.object({
  layoutId: z.string().min(1),
  riskEntryId: z.string().min(1),
  xPct: z.number().min(0).max(100),
  yPct: z.number().min(0).max(100),
  label: z.string().trim().max(200).nullable().optional(),
})

export async function addRiskMapMarker(input: unknown, access: RiskLegalAccess) {
  const data = addMarkerSchema.parse(input)

  return db.transaction(async (tx) => {
    const [layout] = await tx.select().from(preventionRiskMapLayouts)
      .where(eq(preventionRiskMapLayouts.id, data.layoutId)).limit(1)
    if (!layout) throw new RiskLegalDomainError(NOT_FOUND)
    requireAccess(access, "prevention:risk:edit", layout.worksiteId)

    // El peligro debe venir de la matriz VIGENTE de la MISMA faena que el plano:
    // un marcador no puede apuntar al riesgo de otro centro de trabajo, ni a un
    // borrador o a una versión reemplazada. El picker ya sólo ofrece entradas
    // publicadas; esto lo vuelve la regla y no una cortesía de la UI (y es la
    // otra mitad del reapuntado de MIPER-05: sin esto un marcador podía nacer
    // sobre una entrada `superseded`).
    if (!(await isPublishedRiskEntryOfWorksite(tx, data.riskEntryId, layout.worksiteId))) {
      throw new RiskLegalDomainError("El peligro debe pertenecer a la matriz MIPER vigente de esta misma faena.")
    }

    const [created] = await tx.insert(preventionRiskMapMarkers).values({
      id: `riskmapmk-${nanoid()}`,
      layoutId: data.layoutId,
      riskEntryId: data.riskEntryId,
      xPct: data.xPct,
      yPct: data.yPct,
      label: data.label ?? null,
      createdByUserId: access.userId,
    }).returning()
    if (!created) throw new Error("No se pudo ubicar el marcador.")
    return created
  })
}

const removeMarkerSchema = z.object({ markerId: z.string().min(1) })

export async function removeRiskMapMarker(input: unknown, access: RiskLegalAccess) {
  const data = removeMarkerSchema.parse(input)

  return db.transaction(async (tx) => {
    const [row] = await tx.select({ marker: preventionRiskMapMarkers, worksiteId: preventionRiskMapLayouts.worksiteId })
      .from(preventionRiskMapMarkers)
      .innerJoin(preventionRiskMapLayouts, eq(preventionRiskMapLayouts.id, preventionRiskMapMarkers.layoutId))
      .where(eq(preventionRiskMapMarkers.id, data.markerId)).limit(1)
    if (!row) throw new RiskLegalDomainError(NOT_FOUND)
    requireAccess(access, "prevention:risk:edit", row.worksiteId)

    await tx.delete(preventionRiskMapMarkers).where(eq(preventionRiskMapMarkers.id, data.markerId))
    return { removed: true }
  })
}

/* ── Lectura ──────────────────────────────────────────────────────────────── */

export interface RiskMapView {
  layout: typeof preventionRiskMapLayouts.$inferSelect
  /** Versión de la MIPER con la que se fechó el mapa (`null` en mapas anteriores a 0419). */
  layoutMiper: { id: string; number: number; approvedAt: string } | null
  markers: Array<{
    id: string
    xPct: number
    yPct: number
    label: string | null
    riskEntryId: string
    hazard: string
    riskLevel: string
  }>
}

/**
 * Trae el plano activo y sus marcadores para todas las faenas del alcance en
 * un solo par de consultas — evita N+1 al cargar el panel con varias faenas.
 */
export async function listRiskMapsForScope(worksiteIds: string[], access: RiskLegalAccess): Promise<Map<string, RiskMapView>> {
  requireAccess(access, "prevention:risk:view")
  if (worksiteIds.length === 0) return new Map()

  const layouts = await db.select().from(preventionRiskMapLayouts)
    .where(and(inArray(preventionRiskMapLayouts.worksiteId, worksiteIds), eq(preventionRiskMapLayouts.status, "active")))
  if (layouts.length === 0) return new Map()

  const markerRows = await db.select({
    marker: preventionRiskMapMarkers,
    hazard: preventionRiskEntries.hazard,
    residualLevel: preventionRiskEntries.residualLevel,
    classification: preventionRiskEntries.classification,
  })
    .from(preventionRiskMapMarkers)
    .innerJoin(preventionRiskEntries, eq(preventionRiskEntries.id, preventionRiskMapMarkers.riskEntryId))
    // El mapa nunca sirve un peligro de una matriz que ya no rige:
    // `addRiskMapMarker` exige matriz publicada al crearlos, y este filtro cubre
    // la otra vía —filas históricas anteriores a esa regla, y marcadores que
    // apuntan a una versión reemplazada—, que de otro modo seguirían pintándose.
    // Se filtra en lectura en vez de borrarlas por migración: un marcador es trabajo
    // manual de posicionamiento y no se destruye sin que alguien lo decida.
    .innerJoin(preventionRiskMatrices, eq(preventionRiskMatrices.id, preventionRiskEntries.matrixId))
    .where(and(
      inArray(preventionRiskMapMarkers.layoutId, layouts.map((layout) => layout.id)),
      eq(preventionRiskMatrices.status, "published"),
    ))

  const markersByLayout = new Map<string, RiskMapView["markers"]>()
  for (const row of markerRows) {
    const list = markersByLayout.get(row.marker.layoutId) ?? []
    list.push({
      id: row.marker.id,
      xPct: row.marker.xPct,
      yPct: row.marker.yPct,
      label: row.marker.label,
      riskEntryId: row.marker.riskEntryId,
      hazard: row.hazard ?? "Peligro sin describir",
      riskLevel: effectiveRiskLevel(row) ?? "medium",
    })
    markersByLayout.set(row.marker.layoutId, list)
  }

  const versionIds = layouts.flatMap((layout) => layout.miperVersionId ? [layout.miperVersionId] : [])
  const versionRows = versionIds.length ? await db.select({
    id: preventionRiskMatrixVersions.id,
    number: preventionRiskMatrixVersions.versionNumber,
    approvedAt: preventionRiskMatrixVersions.approvedAt,
  }).from(preventionRiskMatrixVersions).where(inArray(preventionRiskMatrixVersions.id, versionIds)) : []
  const versionById = new Map(versionRows.map((row) => [row.id, row]))

  const result = new Map<string, RiskMapView>()
  for (const layout of layouts) {
    result.set(layout.worksiteId, {
      layout,
      layoutMiper: layout.miperVersionId ? versionById.get(layout.miperVersionId) ?? null : null,
      markers: markersByLayout.get(layout.id) ?? [],
    })
  }
  return result
}

/** MIPER vigente (y su versión sellada) de cada faena del alcance, para el aviso previo y el desfase. */
export async function listCurrentMipersForScope(worksiteIds: string[], access: RiskLegalAccess): Promise<Map<string, CurrentMiper>> {
  requireAccess(access, "prevention:risk:view")
  return getCurrentMipers(db, worksiteIds)
}
