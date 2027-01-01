import { and, asc, eq, inArray } from "drizzle-orm"
import { db } from "@/db"
import { clients, contracts, worksites } from "@/db/schema"
import { worksiteScopeSqlFor } from "@/lib/auth/scope"
import { todayInChile } from "@/lib/utils"
import { ClientPortalError } from "./actor"

/**
 * De qué mandante y de qué faenas se puede leer.
 *
 * - En el portal, `clientIds` es el mandante de la sesión y `worksites` es `"all"`: ve todos sus contratos.
 * - En Chome, `worksites` es el alcance de la persona: un administrador de contrato ve lo del mandante en SUS faenas.
 *
 * Una lista vacía de cualquiera de los dos es «nada», nunca «sin filtro».
 */
export interface ClientScope {
  clientIds: string[] | "all"
  worksites: string[] | "all"
}

export interface ClientContract {
  id: string
  code: string
  name: string
  status: "active" | "suspended" | "closed"
  /** Vigente: activo y sin una fecha de término que ya pasó. Nadie lo cierra sólo porque venció esa fecha. */
  isCurrent: boolean
  clientId: string
  clientName: string
  clientRut: string
  /** Falso = inactivo en Facturación: su portal está cerrado. */
  clientIsActive: boolean
  worksiteId: string | null
  worksiteName: string | null
}

/** Contratos dentro del alcance. `currentOnly` = los vigentes, que son los que el mandante ve. */
export async function listClientContracts(
  scope: ClientScope, options: { currentOnly?: boolean; today?: string } = {},
): Promise<ClientContract[]> {
  const today = options.today ?? todayInChile()
  const rows = await db.select({
    id: contracts.id, code: contracts.code, name: contracts.name, status: contracts.status, endDate: contracts.endDate,
    clientId: contracts.clientId, clientName: clients.name, clientRut: clients.rut, clientIsActive: clients.isActive,
    worksiteId: contracts.worksiteId, worksiteName: worksites.name,
  })
    .from(contracts)
    .innerJoin(clients, eq(clients.id, contracts.clientId))
    .leftJoin(worksites, eq(worksites.id, contracts.worksiteId))
    .where(and(
      worksiteScopeSqlFor(scope.clientIds, contracts.clientId),
      worksiteScopeSqlFor(scope.worksites, contracts.worksiteId),
    ))
    .orderBy(asc(clients.name), asc(worksites.name), asc(contracts.name))
  const inScope = rows.map(({ endDate, ...contract }) => ({
    ...contract, isCurrent: contract.status === "active" && (endDate === null || endDate >= today),
  }))
  return options.currentOnly ? inScope.filter((contract) => contract.isCurrent) : inScope
}

/**
 * Las faenas de esos contratos donde también trabajó otro mandante entre `from` y `to` (por omisión, hoy). Las cifras de
 * seguridad y de personal se llevan por faena, así que ahí mezclarían a la gente de los dos. Un contrato ajeno sin fecha se
 * cuenta como si cubriera todo: ante la duda no se muestra.
 */
export async function sharedWorksites(
  own: ReadonlyArray<Pick<ClientContract, "clientId" | "worksiteId">>,
  range: { from: string; to: string } = { from: todayInChile(), to: todayInChile() },
): Promise<Set<string>> {
  const ids = [...new Set(own.flatMap((row) => row.worksiteId ?? []))]
  if (ids.length === 0) return new Set()
  const rows = await db.select({ clientId: contracts.clientId, worksiteId: contracts.worksiteId, startDate: contracts.startDate, endDate: contracts.endDate, status: contracts.status })
    .from(contracts).where(inArray(contracts.worksiteId, ids))
  const today = todayInChile()
  const during = rows.filter((row) => (row.startDate ?? "") <= range.to && (row.endDate ?? "9999") >= range.from
    // Cerrado sin fecha de término: se sabe que hoy ya no está, no hasta cuándo estuvo.
    && !(row.status === "closed" && range.from >= today))
  const clientsBy = new Map<string, Set<string>>()
  for (const row of during) clientsBy.set(row.worksiteId!, (clientsBy.get(row.worksiteId!) ?? new Set()).add(row.clientId))
  for (const row of own) if (row.worksiteId) clientsBy.set(row.worksiteId, (clientsBy.get(row.worksiteId) ?? new Set()).add(row.clientId))
  return new Set([...clientsBy].filter(([, clientIds]) => clientIds.size > 1).map(([worksiteId]) => worksiteId))
}

export const CLOSED_PORTAL_MESSAGE = "Este mandante está inactivo en Facturación y su portal está cerrado. Actívalo primero."

/** El nombre del mandante, si su portal está abierto. */
export async function openClientName(clientId: string): Promise<string> {
  const [client] = await db.select({ name: clients.name, isActive: clients.isActive }).from(clients).where(eq(clients.id, clientId)).limit(1)
  if (!client) throw new ClientPortalError("Ese mandante ya no existe. Recarga la página.")
  if (!client.isActive) throw new ClientPortalError(CLOSED_PORTAL_MESSAGE)
  return client.name
}
