import { and, eq, inArray, ne } from "drizzle-orm"
import { z } from "zod"
import { db, type Tx } from "@/db"
import { clientPortalSettings, clients, contracts, users } from "@/db/schema"
import { recordAudit } from "@/lib/audit"
import { DEFAULT_PORTAL_BLOCKS, normalizePortalBlocks, PORTAL_BLOCKS, type PortalBlock } from "@/lib/client-portal/blocks"
import { ClientPortalError, type MandantesActor } from "./actor"
import { listClientContracts, openClientName, sharedWorksites } from "./scope"

/** Qué ve cada mandante. El que nadie ha definido trae los bloques de partida. */
export async function loadPortalBlocks(clientIds: readonly string[], client: typeof db | Tx = db): Promise<Map<string, PortalBlock[]>> {
  if (clientIds.length === 0) return new Map()
  const rows = await client.select({ clientId: clientPortalSettings.clientId, blocks: clientPortalSettings.blocks })
    .from(clientPortalSettings).where(inArray(clientPortalSettings.clientId, [...clientIds]))
  const saved = new Map(rows.map((row) => [row.clientId, normalizePortalBlocks(row.blocks)]))
  return new Map(clientIds.map((id) => [id, saved.get(id) ?? [...DEFAULT_PORTAL_BLOCKS]]))
}

export async function getPortalBlocks(clientId: string): Promise<PortalBlock[]> {
  return (await loadPortalBlocks([clientId])).get(clientId)!
}

/**
 * De esos mandantes, los que puede definir quien tiene ese alcance: lo elegido vale para todos sus contratos, así que
 * tiene que alcanzarlos todos. Un contrato sin faena sólo lo alcanza quien ve todas.
 */
export async function configurableClients(clientIds: readonly string[], worksites: string[] | "all"): Promise<Set<string>> {
  if (worksites === "all" || clientIds.length === 0) return new Set(clientIds)
  const rows = await db.select({ clientId: contracts.clientId, worksiteId: contracts.worksiteId })
    .from(contracts).where(and(inArray(contracts.clientId, [...clientIds]), ne(contracts.status, "closed")))
  const own = new Set(worksites)
  const reached = new Set(rows.map((row) => row.clientId))
  for (const row of rows) if (!row.worksiteId || !own.has(row.worksiteId)) reached.delete(row.clientId)
  return reached
}

export interface PortalClientSettings {
  id: string
  name: string
  worksites: string[]
  blocks: PortalBlock[]
  /** Nulo = nadie lo ha definido todavía. */
  updatedAt: string | null
  updatedByName: string | null
  canConfigure: boolean
  /** Faenas suyas donde también trabaja otro mandante: sus cifras por faena no se muestran. */
  shared: string[]
}

/** Los mandantes con contrato vigente en las faenas de quien mira, con lo que ve cada uno. */
export async function listPortalSettings(worksites: string[] | "all"): Promise<PortalClientSettings[]> {
  const rows = (await listClientContracts({ clientIds: "all", worksites }, { currentOnly: true })).filter((row) => row.clientIsActive)
  const ids = [...new Set(rows.map((row) => row.clientId))]
  if (ids.length === 0) return []
  const [blocks, configurable, saved, shared] = await Promise.all([
    loadPortalBlocks(ids),
    configurableClients(ids, worksites),
    db.select({ clientId: clientPortalSettings.clientId, updatedAt: clientPortalSettings.updatedAt, name: users.name })
      .from(clientPortalSettings).leftJoin(users, eq(users.id, clientPortalSettings.updatedByUserId)).where(inArray(clientPortalSettings.clientId, ids)),
    sharedWorksites(rows),
  ])
  const savedBy = new Map(saved.map((row) => [row.clientId, row]))
  return ids.map((id) => {
    const own = rows.filter((row) => row.clientId === id)
    const sites = new Map(own.flatMap((row) => (row.worksiteId ? [[row.worksiteId, row.worksiteName ?? "Faena"] as const] : [])))
    return {
      id,
      name: own[0]!.clientName,
      worksites: [...sites.values()],
      blocks: blocks.get(id)!,
      updatedAt: savedBy.get(id)?.updatedAt ?? null,
      updatedByName: savedBy.get(id)?.name ?? null,
      canConfigure: configurable.has(id),
      shared: [...sites].filter(([worksiteId]) => shared.has(worksiteId)).map(([, name]) => name),
    }
  })
}

const settingsSchema = z.object({ clientId: z.string().min(1), blocks: z.array(z.enum(PORTAL_BLOCKS)) })

export async function savePortalBlocks(actor: MandantesActor, input: unknown): Promise<{ clientName: string; blocks: PortalBlock[] }> {
  const parsed = settingsSchema.safeParse(input)
  if (!parsed.success) throw new ClientPortalError("Recarga la página y vuelve a elegir.")
  const { clientId } = parsed.data
  if (!(await configurableClients([clientId], actor.worksites)).has(clientId)) {
    throw new ClientPortalError("Este mandante tiene contratos en faenas que no son tuyas. Lo define la jefatura.")
  }
  const clientName = await openClientName(clientId)
  const blocks = normalizePortalBlocks(parsed.data.blocks)
  await db.transaction(async (tx) => {
    // Serializa dos cambios a la vez, también el primero, que todavía no tiene fila que bloquear.
    await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, clientId)).for("update")
    const before = (await loadPortalBlocks([clientId], tx)).get(clientId)
    const values = { blocks, updatedByUserId: actor.userId, updatedAt: new Date().toISOString() }
    await tx.insert(clientPortalSettings).values({ clientId, ...values }).onConflictDoUpdate({ target: clientPortalSettings.clientId, set: values })
    await recordAudit({
      userId: actor.userId, userEmail: actor.email ?? undefined, action: "update", entityType: "client_portal_settings",
      entityId: clientId, entityCode: clientName, oldState: { blocks: before }, newState: { blocks },
      reason: "Cambió qué ve el mandante en su portal.",
    }, tx)
  })
  return { clientName, blocks }
}
