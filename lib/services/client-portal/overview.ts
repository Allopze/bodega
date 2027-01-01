import { and, eq, inArray, isNull, notInArray, or, gte, lte, count } from "drizzle-orm"
import { db } from "@/db"
import { contractVehicleAssignments, fuelVehicles } from "@/db/schema"
import { countEquipment, type EquipmentFilter } from "@/lib/client-portal/equipment-view"
import type { PortalBlock } from "@/lib/client-portal/blocks"
import { todayInChile } from "@/lib/utils"
import { listPortalPeopleByClient, type PortalPerson } from "./access"
import { loadClientEquipment } from "./equipment"
import { latestReportByClient, type LatestReport } from "./reports"
import { configurableClients, loadPortalBlocks } from "./settings"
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
  /** Personas con acceso, hayan creado o no su clave: primero la que entró hace menos. */
  people: Array<Pick<PortalPerson, "userId" | "name" | "status" | "lastVisitAt">>
  /** El último informe publicado en esas faenas que sigue en su portal. */
  lastReport: LatestReport | null
  /** Qué se eligió mostrarle. */
  blocks: PortalBlock[]
  /** Quien mira alcanza todos sus contratos: puede elegirlo, si además tiene el permiso. */
  reachesAll: boolean
}

/** Los mandantes con algún contrato en las faenas de quien mira. */
export async function listClientOverviews(worksites: string[] | "all"): Promise<ClientOverview[]> {
  const contracts = await listClientContracts({ clientIds: "all", worksites })
  const clientIds = [...new Set(contracts.map((contract) => contract.clientId))]
  if (clientIds.length === 0) return []

  const [equipment, people, lastReports, blocks, configurable] = await Promise.all([
    loadClientEquipment({ clientIds, worksites }),
    listPortalPeopleByClient(clientIds),
    latestReportByClient(clientIds, worksites),
    loadPortalBlocks(clientIds),
    configurableClients(clientIds, worksites),
  ])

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
      people: (people.get(id) ?? [])
        .filter((person) => person.status !== "sin_acceso")
        .sort((a, b) => (b.lastVisitAt ?? "").localeCompare(a.lastVisitAt ?? ""))
        .map(({ userId, name, status, lastVisitAt }) => ({ userId, name, status, lastVisitAt })),
      lastReport: lastReports.get(id) ?? null,
      blocks: blocks.get(id)!,
      reachesAll: configurable.has(id),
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
