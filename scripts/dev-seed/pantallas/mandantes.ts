/**
 * Mandantes: qué ve cada uno, gente que entra al portal, informes publicados y qué abrió cada uno. Los equipos salen solos de los
 * contratos que siembra Facturación. `dev.mandante@portalchome.cl` abre `/portal` con la clave de las cuentas de prueba.
 */
import { asc, eq } from "drizzle-orm"
import { addDaysToPlainDate, formatDate, todayInChile } from "@/lib/utils"
import { DEFAULT_PORTAL_BLOCKS, PORTAL_BLOCKS } from "../../../lib/client-portal/blocks"
import * as schema from "../../../db/schema"
import type { SeedContext, SeedResult } from "../shared"

/** Las de cada mandante: la primera entra; la segunda todavía no crea su clave y la tercera ya no tiene acceso. */
const PEOPLE = [
  [
    { name: "Paula Riquelme", jobTitle: "Administradora de contrato" },
    { name: "Cristóbal Vega", jobTitle: "Planificador de transporte" },
    { name: "Marcela Oñate", jobTitle: "Prevencionista de riesgos" },
  ],
  [
    { name: "Rodrigo Sepúlveda", jobTitle: "Jefe de logística" },
    { name: "Daniela Fuentealba", jobTitle: "Administradora de contrato" },
  ],
  [{ name: "Ignacio Cerda", jobTitle: "Superintendente de planta" }],
] as const

const at = (day: string, time: string) => `${day}T${time}:00.000Z`

export async function seedMandantes({ db, actor, apply }: SeedContext): Promise<SeedResult> {
  const result: SeedResult = { domain: "mandantes", inserted: 0, skipped: 0, notes: [] }
  const today = todayInChile()
  const contracts = await db.select({ id: schema.contracts.id, clientId: schema.contracts.clientId, worksiteId: schema.contracts.worksiteId })
    .from(schema.contracts).where(eq(schema.contracts.status, "active")).orderBy(asc(schema.contracts.clientId), asc(schema.contracts.id))
  const clientIds = [...new Set(contracts.map((contract) => contract.clientId))].slice(0, 3)
  const [model] = await db.select({ hash: schema.users.hashedPassword }).from(schema.users).where(eq(schema.users.id, actor("dev-mecanico")))
  if (clientIds.length === 0 || !model) return { ...result, notes: ["Sin contratos vigentes: corre antes «facturacion»."] }

  const people = clientIds.flatMap((clientId, client) => PEOPLE[client]!.map((person, order) => {
    const first = client === 0 && order === 0
    return {
      clientId, jobTitle: person.jobTitle, enters: order === 0,
      user: {
        id: first ? "dev-mandante" : `dev-mandante-${client}-${order}`,
        name: person.name, email: first ? "dev.mandante@portalchome.cl" : `mandante${client}${order}@example.com`,
        hashedPassword: order === 1 ? `pending-password:dev-mandante-${client}` : model.hash,
        isActive: order !== 2, emailNotifications: false,
      },
    }
  }))
  const reports = clientIds.flatMap((clientId, client) => contracts.filter((contract) => contract.clientId === clientId && contract.worksiteId).flatMap((contract, order) =>
    [6, 13, 20].slice(0, 3 - client).map((daysAgo, week) => {
      const until = addDaysToPlainDate(today, -daysAgo)
      const name = `dev-informe-${client}-${order}-${week}.pdf`
      const withdrawn = client === 0 && order === 0 && week === 2
      return {
        id: `dev-client-report-${client}-${order}-${week}`, clientId, worksiteId: contract.worksiteId, contractId: contract.id,
        title: `Informe semanal del ${formatDate(addDaysToPlainDate(until, -6))} al ${formatDate(until)}`,
        filePath: `storage/client-reports/${name}`, fileName: `Informe semanal ${until}.pdf`, fileSize: 1200, mimeType: "application/pdf",
        publishedByUserId: actor("dev-admin-contrato"), publishedAt: at(addDaysToPlainDate(until, 1), "13:20"),
        ...(withdrawn && { withdrawnByUserId: actor("dev-jefa"), withdrawnAt: at(addDaysToPlainDate(until, 2), "14:05") }),
      }
    })))
  const visits = people.filter((person) => person.enters).flatMap(({ clientId, user }) => [
    { userId: user.id, clientId, page: "equipos", targetId: "", day: addDaysToPlainDate(today, -1), views: 3, lastAt: at(addDaysToPlainDate(today, -1), "18:40") },
    { userId: user.id, clientId, page: "informes", targetId: "", day: addDaysToPlainDate(today, -4), views: 1, lastAt: at(addDaysToPlainDate(today, -4), "12:10") },
    ...reports.filter((report) => report.clientId === clientId).slice(1, 3).map((report) => (
      { userId: user.id, clientId, page: "informe", targetId: report.id, day: addDaysToPlainDate(today, -4), views: 1, lastAt: at(addDaysToPlainDate(today, -4), "12:12") }
    )),
  ])
  // El primero ve todo; el segundo, lo de partida más el uso; el tercero queda sin definir.
  const settings = [[...PORTAL_BLOCKS], [...DEFAULT_PORTAL_BLOCKS, "uso"]].slice(0, clientIds.length)
    .map((blocks, client) => ({ clientId: clientIds[client]!, blocks, updatedByUserId: actor("dev-jefa") }))
  const total = people.length + reports.length + visits.length + settings.length
  if (!apply) return { ...result, skipped: total, notes: ["Simulación"] }

  await db.transaction(async (tx) => {
    // Cuenta y vínculo, en ese orden y juntos: sin el vínculo sería una cuenta interna.
    const users = await tx.insert(schema.users).values(people.map((person) => person.user)).onConflictDoNothing().returning({ id: schema.users.id })
    const fresh = new Set(users.map((user) => user.id))
    const links = people.filter((person) => fresh.has(person.user.id))
    if (links.length > 0) {
      await tx.insert(schema.clientPortalUsers).values(links.map(({ user, clientId, jobTitle }) => ({ userId: user.id, clientId, jobTitle, invitedByUserId: actor("dev-jefa") })))
    }
    result.inserted += links.length
    result.inserted += (await tx.insert(schema.clientReports).values(reports).onConflictDoNothing().returning({ id: schema.clientReports.id })).length
    result.inserted += (await tx.insert(schema.clientPortalSettings).values(settings).onConflictDoNothing().returning({ id: schema.clientPortalSettings.clientId })).length
    // Sólo de las cuentas sembradas aquí; en otra base el id podría no existir.
    const known = new Set((await tx.select({ id: schema.clientPortalUsers.userId }).from(schema.clientPortalUsers)).map((row) => row.id))
    const opened = visits.filter((visit) => known.has(visit.userId))
    if (opened.length > 0) {
      result.inserted += (await tx.insert(schema.clientPortalVisits).values(opened).onConflictDoNothing().returning({ page: schema.clientPortalVisits.page })).length
    }
  })
  result.skipped = total - result.inserted
  return result
}
