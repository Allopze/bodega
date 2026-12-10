/**
 * lib/services/prevention-documents/pts-equipment.ts
 *
 * GOB-26: equipo o máquina de la flota al que aplica un procedimiento de trabajo
 * seguro. Guarda `sst_documents.equipment_vehicle_id`. Flota es de SÓLO LECTURA
 * acá: nunca se escribe `fuel_vehicles` (la faena de un equipo cambia sólo con
 * `transferVehiclesTx`).
 */
import { and, asc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { fuelVehicles, sstDocuments, sstDocumentTypes } from "@/db/schema"
import type { WorksiteScope } from "@/lib/auth/scope"
import { PTS_DOCUMENT_TYPE_CODE } from "@/lib/prevention/document-sections"
import { PreventionDocumentDomainError } from "./errors"
import { assertConfidentialityAllowed, assertScopeAccess, recordAuditEntry, type RequestContext, type SstDocumentConfidentiality } from "./utils"

export interface PtsEquipmentOption {
  id: string
  label: string
}

/** Equipos activos de las faenas visibles, ordenados por código interno o patente. */
export async function listPtsEquipmentOptions(scope: WorksiteScope): Promise<PtsEquipmentOption[]> {
  if (scope.mode === "none") return []
  const rows = await db.select({
    id: fuelVehicles.id,
    code: fuelVehicles.code,
    plate: fuelVehicles.plate,
    type: fuelVehicles.type,
    brand: fuelVehicles.brand,
    model: fuelVehicles.model,
  }).from(fuelVehicles)
    .where(scope.mode === "all"
      ? eq(fuelVehicles.isActive, true)
      : and(eq(fuelVehicles.isActive, true), inArray(fuelVehicles.worksiteId, scope.ids)))
    .orderBy(asc(fuelVehicles.code), asc(fuelVehicles.plate))
  return rows.map((row) => ({
    id: row.id,
    label: [row.code ?? row.plate, row.code ? row.plate : null, [row.brand, row.model].filter(Boolean).join(" ") || row.type].filter(Boolean).join(" · "),
  }))
}

/** Etiqueta del equipo ya vinculado, aunque esté inactivo o fuera del alcance de la lista. */
export async function getPtsEquipmentLabel(vehicleId: string | null): Promise<string | null> {
  if (!vehicleId) return null
  const [row] = await db.select({ code: fuelVehicles.code, plate: fuelVehicles.plate, type: fuelVehicles.type })
    .from(fuelVehicles).where(eq(fuelVehicles.id, vehicleId)).limit(1)
  return row ? `${row.code ?? row.plate}${row.code ? ` · ${row.plate}` : ""} · ${row.type}` : null
}

export async function setPtsEquipment(args: {
  documentId: string
  vehicleId: string | null
  ctx: RequestContext
  scope: WorksiteScope
  permissions: readonly string[]
}): Promise<void> {
  await db.transaction(async (tx) => {
    const [doc] = await tx.select({
      id: sstDocuments.id,
      typeId: sstDocuments.typeId,
      worksiteId: sstDocuments.worksiteId,
      confidentiality: sstDocuments.confidentiality,
      equipmentVehicleId: sstDocuments.equipmentVehicleId,
    }).from(sstDocuments).where(eq(sstDocuments.id, args.documentId)).for("update")
    if (!doc) throw new PreventionDocumentDomainError("Documento no encontrado.")
    assertScopeAccess(doc.worksiteId, args.scope)
    assertConfidentialityAllowed(doc.confidentiality as SstDocumentConfidentiality, args.permissions)
    const [type] = doc.typeId
      ? await tx.select({ code: sstDocumentTypes.code }).from(sstDocumentTypes).where(eq(sstDocumentTypes.id, doc.typeId))
      : []
    if (type?.code !== PTS_DOCUMENT_TYPE_CODE) {
      throw new PreventionDocumentDomainError("El equipo sólo se indica en un procedimiento de trabajo seguro.")
    }
    if (args.vehicleId) {
      const [vehicle] = await tx.select({ id: fuelVehicles.id, worksiteId: fuelVehicles.worksiteId })
        .from(fuelVehicles).where(eq(fuelVehicles.id, args.vehicleId)).limit(1)
      if (!vehicle) throw new PreventionDocumentDomainError("El equipo no existe en la flota.")
      if (args.scope.mode === "none" || (args.scope.mode === "some" && !args.scope.ids.includes(vehicle.worksiteId))) {
        throw new PreventionDocumentDomainError("El equipo no está en una faena a la que tengas acceso.")
      }
    }
    if (doc.equipmentVehicleId === args.vehicleId) return
    await tx.update(sstDocuments)
      .set({ equipmentVehicleId: args.vehicleId, updatedAt: new Date().toISOString() })
      .where(eq(sstDocuments.id, doc.id))
    await recordAuditEntry({
      documentId: doc.id,
      userId: args.ctx.userId,
      userEmail: args.ctx.userEmail,
      action: "edit",
      comment: args.vehicleId ? "Equipo o máquina del PTS actualizado" : "Equipo o máquina del PTS quitado",
      metadata: { equipmentVehicleId: { from: doc.equipmentVehicleId, to: args.vehicleId } },
      ip: args.ctx.ip ?? null,
    }, tx)
  })
}
