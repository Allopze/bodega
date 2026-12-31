import { and, eq, inArray, isNull, notInArray, or, gte, lte, count, max } from "drizzle-orm"
import { db } from "@/db"
import { clientPortalUsers, clientPortalVisits, clientReports, contractVehicleAssignments, fuelVehicles, users } from "@/db/schema"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { countEquipment, type EquipmentFilter } from "@/lib/client-portal/equipment-view"
import { todayInChile } from "@/lib/utils"
import { loadClientEquipment } from "./equipment"
import { listClientContracts, type ClientContract } from "./scope"

/** Un mandante en la lista de Chome: qué está viendo hoy y quién entra. */
export interface ClientOverview {
  id: string
  name: string
  rut: string
  /** Falso = su portal está cerrado (inactivo en Facturación). */
  isActive: boolean
  /** Contratos vigentes en las faenas de quien mira. */
  contracts: Array<Pick<ClientContract, "id" | "name" | "worksiteId" | "worksiteName">>
  equipment: Record<EquipmentFilter, number>
  /** Personas con acceso, hayan creado o no su clave. */
  people: number
  lastVisitAt: string | null
  /** Informes publicados en esas faenas. */
  reports: number
}

/** Los mandantes con algún contrato en las faenas de quien mira. */
export async function listClientOverviews(worksites: string[] | "all"): Promise<ClientOverview[]> {
  const contracts = await listClientContracts({ clientIds: "all", worksites })
  const clientIds = [...new Set(contracts.map((contract) => contract.clientId))]
  if (clientIds.length === 0) return []

  const [equipment, peopleRows, visitRows, reportRows] = await Promise.all([
    loadClientEquipment({ clientIds, worksites }),
    db.select({ clientId: clientPortalUsers.clientId, total: count() }).from(clientPortalUsers)
      .innerJoin(users, and(eq(users.id, clientPortalUsers.userId), eq(users.isActive, true)))
      .where(inArray(clientPortalUsers.clientId, clientIds)).groupBy(clientPortalUsers.clientId),
    db.select({ clientId: clientPortalVisits.clientId, lastAt: max(clientPortalVisits.lastAt) }).from(clientPortalVisits)
      .where(inArray(clientPortalVisits.clientId, clientIds)).groupBy(clientPortalVisits.clientId),
    db.select({ clientId: clientReports.clientId, total: count() }).from(clientReports)
      .where(and(inArray(clientReports.clientId, clientIds), isNull(clientReports.withdrawnAt), worksiteScopeSqlFor(worksites, clientReports.worksiteId)))
      .groupBy(clientReports.clientId),
  ])
  const people = new Map(peopleRows.map((row) => [row.clientId, row.total]))
  const visits = new Map(visitRows.map((row) => [row.clientId, row.lastAt]))
  const reports = new Map(reportRows.map((row) => [row.clientId, row.total]))

  return clientIds.map((id) => {
    const own = contracts.filter((contract) => contract.clientId === id)
    return {
      id,
      name: own[0]!.clientName,
      rut: own[0]!.clientRut,
      isActive: own[0]!.clientIsActive,
      contracts: own.filter((contract) => contract.isCurrent)
        .map(({ id: contractId, name, worksiteId, worksiteName }) => ({ id: contractId, name, worksiteId, worksiteName })),
      equipment: countEquipment(equipment.filter((item) => item.clientId === id)),
      people: people.get(id) ?? 0,
      lastVisitAt: visits.get(id) ?? null,
      reports: reports.get(id) ?? 0,
    }
  })
}

/** El mandante, si tiene algún contrato en las faenas de quien mira. */
export async function findClient(
  clientId: string, worksites: string[] | "all",
): Promise<{ id: string; name: string; isActive: boolean; contracts: ClientContract[] } | null> {
  const contracts = await listClientContracts({ clientIds: [clientId], worksites })
  if (contracts.length === 0) return null
  const { clientName, clientIsActive } = contracts[0]!
  return { id: clientId, name: clientName, isActive: clientIsActive, contracts: contracts.filter((contract) => contract.isCurrent) }
}

/** Equipos activos de cada faena que hoy no trabajan para ningún contrato: el mandante no los ve. */
export async function countUnassignedByWorksite(worksiteIds: readonly string[], today: string = todayInChile()): Promise<Map<string, number>> {
  if (worksiteIds.length === 0) return new Map()
  const assigned = db.select({ vehicleId: contractVehicleAssignments.vehicleId }).from(contractVehicleAssignments)
    .where(and(lte(contractVehicleAssignments.validFrom, today), or(isNull(contractVehicleAssignments.validTo), gte(contractVehicleAssignments.validTo, today))))
  const rows = await db.select({ worksiteId: fuelVehicles.worksiteId, total: count() }).from(fuelVehicles)
    .where(and(inArray(fuelVehicles.worksiteId, [...worksiteIds]), eq(fuelVehicles.isActive, true), notInArray(fuelVehicles.id, assigned)))
    .groupBy(fuelVehicles.worksiteId)
  return new Map(rows.map((row) => [row.worksiteId, row.total]))
}
