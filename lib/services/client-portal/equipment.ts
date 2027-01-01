import { and, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm"
import { db } from "@/db"
import {
  contractVehicleAssignments, fleetVehicleDocuments, fuelEquipmentTypes, fuelVehicleOperationalIntervals, fuelVehicles,
} from "@/db/schema"
import { portalDocuments, portalMaintenance, portalWorkshop, sortEquipment, withVisibleBlocks, type PortalEquipment } from "@/lib/client-portal/equipment-view"
import type { PortalBlock } from "@/lib/client-portal/blocks"
import { notPersonalUseOnDaySql } from "@/lib/fleet/personal-use-sql"
import { brandAndModel } from "@/lib/mantencion/format"
import { normalizeCode } from "@/lib/mantencion/normalize"
import { loadFleet } from "@/lib/services/mantencion/fleet"
import { getFleetAdminSettings } from "@/lib/services/system-settings"
import { todayInChile } from "@/lib/utils"
import { expiringDocuments } from "@/lib/validation/fleet-documents"
import { listClientContracts, type ClientScope } from "./scope"

/**
 * Los equipos que un mandante ve en vivo: los asignados HOY a sus contratos vigentes.
 *
 * El estado de taller y de preventivas sale de `loadFleet`, la misma fuente que Mantención, así que Chome y el mandante
 * leen lo mismo en el mismo momento. Quedan fuera los dados de baja y los que están en uso personal: hoy no trabajan
 * para el contrato, y mostrarlos como operativos sería falso.
 *
 * `loadFleet` va con `scope: "all"` a propósito: el alcance ya lo dan los contratos (`scope`) y sólo se le piden esos ids.
 *
 * `blocks` = lo que ve el mandante: los datos de un bloque apagado no salen de aquí. Sin él van todos.
 */
export async function loadClientEquipment(
  scope: ClientScope,
  options: { vehicleId?: string; today?: string; blocks?: readonly PortalBlock[] } = {},
): Promise<PortalEquipment[]> {
  const today = options.today ?? todayInChile()
  const contracts = await listClientContracts(scope, { currentOnly: true, today })
  if (contracts.length === 0) return []
  const contractById = new Map(contracts.map((contract) => [contract.id, contract]))

  const vehicles = await db.select({
    id: fuelVehicles.id, code: fuelVehicles.code, plate: fuelVehicles.plate, typeName: fuelEquipmentTypes.name,
    brand: fuelVehicles.brand, model: fuelVehicles.model, year: fuelVehicles.year,
    operationalStatus: fuelVehicles.operationalStatus,
    soapExpiresAt: fuelVehicles.soapExpiresAt,
    technicalReviewExpiresAt: fuelVehicles.technicalReviewExpiresAt,
    circulationPermitExpiresAt: fuelVehicles.circulationPermitExpiresAt,
    contractId: contractVehicleAssignments.contractId,
  })
    .from(contractVehicleAssignments)
    .innerJoin(fuelVehicles, eq(fuelVehicles.id, contractVehicleAssignments.vehicleId))
    .innerJoin(fuelEquipmentTypes, eq(fuelEquipmentTypes.id, fuelVehicles.equipmentTypeId))
    .where(and(
      inArray(contractVehicleAssignments.contractId, [...contractById.keys()]),
      lte(contractVehicleAssignments.validFrom, today),
      or(isNull(contractVehicleAssignments.validTo), gte(contractVehicleAssignments.validTo, today)),
      eq(fuelVehicles.isActive, true),
      ne(fuelVehicles.operationalStatus, "baja"),
      notPersonalUseOnDaySql(fuelVehicles.id, sql`${today}`),
      options.vehicleId ? eq(fuelVehicles.id, options.vehicleId) : undefined,
    ))
  if (vehicles.length === 0) return []

  const vehicleIds = vehicles.map((vehicle) => vehicle.id)
  const [fleet, documents, intervals, { warningDays }] = await Promise.all([
    loadFleet({ scope: "all", vehicleIds, today }),
    db.select({
      vehicleId: fleetVehicleDocuments.vehicleId, documentType: fleetVehicleDocuments.documentType, expiresAt: fleetVehicleDocuments.expiresAt,
    }).from(fleetVehicleDocuments)
      .where(and(inArray(fleetVehicleDocuments.vehicleId, vehicleIds), eq(fleetVehicleDocuments.status, "current"))),
    db.select({ vehicleId: fuelVehicleOperationalIntervals.vehicleId, startedAt: fuelVehicleOperationalIntervals.startedAt })
      .from(fuelVehicleOperationalIntervals)
      .where(and(inArray(fuelVehicleOperationalIntervals.vehicleId, vehicleIds), isNull(fuelVehicleOperationalIntervals.endedAt))),
    getFleetAdminSettings(),
  ])
  const maintenanceById = new Map(fleet.map((row) => [row.vehicleId, row]))
  const statusSinceById = new Map(intervals.map((row) => [row.vehicleId, todayInChile(row.startedAt)]))

  return sortEquipment(vehicles.map((vehicle) => {
    const contract = contractById.get(vehicle.contractId)!
    const maintenance = maintenanceById.get(vehicle.id)
    // Sin patente, la ficha repite el código interno en su lugar.
    const hasPlate = !maintenance?.noPlate && (!vehicle.code || normalizeCode(vehicle.plate) !== normalizeCode(vehicle.code))
    const item: PortalEquipment = {
      id: vehicle.id,
      code: vehicle.code,
      plate: hasPlate ? vehicle.plate : null,
      typeName: vehicle.typeName,
      brandModel: brandAndModel(maintenance?.brandName ?? vehicle.brand, vehicle.model) || null,
      year: vehicle.year,
      clientId: contract.clientId,
      contractId: contract.id,
      contractName: contract.name,
      worksiteName: contract.worksiteName,
      workshop: portalWorkshop({
        open: maintenance?.workshop ?? null,
        operationalStatus: vehicle.operationalStatus,
        statusSince: statusSinceById.get(vehicle.id) ?? null,
        today,
      }),
      documents: portalDocuments(
        expiringDocuments(vehicle, documents.filter((document) => document.vehicleId === vehicle.id)),
        { hasPlate, today, warningDays },
      ),
      maintenance: portalMaintenance(maintenance?.status ?? null, maintenance?.unit ?? null),
      preventives: (maintenance?.recentPreventives ?? []).map(({ date, reading }) => ({ date, reading })),
    }
    return options.blocks ? withVisibleBlocks(item, options.blocks) : item
  }))
}

/** Un equipo, o null si hoy no trabaja para un contrato del alcance (no se distingue de «no existe»). */
export async function getClientEquipment(scope: ClientScope, vehicleId: string, blocks?: readonly PortalBlock[]): Promise<PortalEquipment | null> {
  return (await loadClientEquipment(scope, { vehicleId, blocks }))[0] ?? null
}
