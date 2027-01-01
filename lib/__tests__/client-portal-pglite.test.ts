/**
 * Portal de mandantes: qué ve cada uno, qué no puede tener una cuenta externa y quién publica qué. Contra una base real
 * porque casi todo lo que importa aquí —el alcance, los triggers y el alta de la cuenta— vive en consultas.
 */
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq, isNull } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import type { DB } from "@/db"
import * as schema from "@/db/schema"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { addDaysToPlainDate, todayInChile } from "@/lib/utils"
import { daysAgo, IDS, seedMantFixtures } from "./mantencion-sync-fixtures"

const mail = vi.hoisted(() => ({ client: vi.fn(async () => ({ sent: true })), staff: vi.fn(async () => ({ sent: true })) }))
vi.mock("@/lib/email/smtp", async (original) => ({
  ...(await original<typeof import("@/lib/email/smtp")>()),
  sendClientInvitationEmail: mail.client,
  sendInvitationEmail: mail.staff,
}))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))

const pg = new PGlite()
const testDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = testDb
// Los fixtures importan `@/db` antes de que exista `testDb`: el getter lo resuelve en cada uso.
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))

const { getUserRbacById } = await import("@/lib/auth/rbac")
const { operatingAccount } = await import("@/lib/auth/self-service-accounts")
const { getUserIdsWithPermission } = await import("@/lib/services/notification-targeting")
const { getClientEquipment, loadClientEquipment } = await import("@/lib/services/client-portal/equipment")
const access = await import("@/lib/services/client-portal/access")
const reports = await import("@/lib/services/client-portal/reports")
const { countUnassignedByWorksite, findClient, listClientOverviews } = await import("@/lib/services/client-portal/overview")
const settings = await import("@/lib/services/client-portal/settings")
const { loadClientOperation } = await import("@/lib/services/client-portal/operation")
const { loadClientPeople, loadClientSafety } = await import("@/lib/services/client-portal/worksite-figures")
const { recordPortalVisit } = await import("@/lib/services/client-portal/visits")
const { createUserInvitation } = await import("@/lib/services/user-invitations")
const { registerUser } = await import("@/app/(auth)/registro/actions")

const BIO = "cli-bio"
const ARA = "cli-ara"
const TODAY = todayInChile()
const portal = (clientId: string) => ({ clientIds: [clientId], worksites: "all" as const })
const actor = (worksites: string[] | "all", userId: string = IDS.jefe) => ({ userId, email: `${userId}@chome.test`, name: "Quien invita", worksites })
const GLOBAL = actor("all")
const PDF = { name: "Informe semanal.pdf", bytes: new TextEncoder().encode("%PDF-1.7\n%prueba\n") }

let storage: string
beforeAll(async () => {
  storage = await mkdtemp(path.join(tmpdir(), "client-portal-"))
  vi.stubEnv("STORAGE_PATH", storage)
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedMantFixtures(testDb)
  await testDb.insert(schema.clients).values([
    { id: BIO, rut: "76047175-5", name: "Biodiversa S.A." },
    { id: ARA, rut: "96510970-6", name: "Maderas Arauco S.A." },
  ])
  const contract = (id: string, clientId: string, worksiteId: string, name: string, status: "active" | "suspended" | "closed" = "active") =>
    ({ id, code: id, clientId, worksiteId, name, status, billingCycle: "none" as const })
  await testDb.insert(schema.contracts).values([
    contract("k-bio", BIO, IDS.wsBio, "Biosólidos"),
    contract("k-residuos", ARA, IDS.wsCho, "Residuos"),
    contract("k-maquinas", ARA, IDS.wsCho, "Máquinas"),
    contract("k-horcones", ARA, IDS.wsAra, "Horcones", "suspended"),
  ])
  const assign = (id: string, contractId: string, vehicleId: string, validFrom: string, validTo: string | null = null) => ({ id, contractId, vehicleId, validFrom, validTo })
  await testDb.insert(schema.contractVehicleAssignments).values([
    assign("a-1", "k-bio", IDS.truckBio, daysAgo(30)),
    assign("a-2", "k-bio", IDS.machineBio, TODAY),
    // Dado de baja: sigue asignado, pero no trabaja.
    assign("a-3", "k-bio", IDS.retired, daysAgo(30)),
    assign("a-4", "k-residuos", IDS.truckCho, daysAgo(30)),
    // El contrato está suspendido.
    assign("a-5", "k-horcones", IDS.truckAra, daysAgo(30)),
  ])
})
afterAll(async () => {
  vi.unstubAllEnvs()
  await rm(storage, { recursive: true, force: true })
  delete testGlobal.__db
  await pg.close()
})

const publish = (by: typeof GLOBAL, clientId: string, target: string, title = "Informe semanal", file: typeof PDF | null = PDF) =>
  reports.publishClientReport(by, { clientId, target, title }, file)
const ids = (items: Array<{ id: string }>) => items.map((item) => item.id).sort()

describe("equipos en vivo", () => {
  it("cada mandante ve los asignados hoy a sus contratos vigentes, y nada del otro", async () => {
    expect(ids(await loadClientEquipment(portal(BIO)))).toEqual([IDS.machineBio, IDS.truckBio].sort())
    expect(ids(await loadClientEquipment(portal(ARA)))).toEqual([IDS.truckCho])
    expect(await getClientEquipment(portal(BIO), IDS.truckCho)).toBeNull()
    expect(await getClientEquipment(portal(ARA), IDS.truckAra)).toBeNull()
    expect(await loadClientEquipment({ clientIds: [], worksites: "all" })).toEqual([])
    expect(await loadClientEquipment({ clientIds: [BIO], worksites: [] })).toEqual([])
  })

  it("un equipo entra y sale con las fechas de su asignación", async () => {
    const seen = async (today: string) => ids(await loadClientEquipment(portal(BIO), { today }))
    expect(await seen(addDaysToPlainDate(TODAY, -1))).toEqual([IDS.truckBio])
    await testDb.update(schema.contractVehicleAssignments).set({ validTo: TODAY }).where(eq(schema.contractVehicleAssignments.id, "a-1"))
    expect(await seen(TODAY)).toContain(IDS.truckBio)
    expect(await seen(addDaysToPlainDate(TODAY, 1))).toEqual([IDS.machineBio])
    await testDb.update(schema.contractVehicleAssignments).set({ validTo: null }).where(eq(schema.contractVehicleAssignments.id, "a-1"))
  })

  it("un contrato que sigue «activo» pero cuya fecha de término ya pasó no está vigente", async () => {
    const endsOn = (endDate: string | null) => testDb.update(schema.contracts).set({ endDate }).where(eq(schema.contracts.id, "k-bio"))
    await endsOn(TODAY)
    expect((await findClient(BIO, "all"))!.contracts).toHaveLength(1)
    expect(await loadClientEquipment(portal(BIO))).toHaveLength(2)
    await endsOn(daysAgo(1))
    expect((await findClient(BIO, "all"))!.contracts).toEqual([])
    expect((await listClientOverviews("all")).find((client) => client.id === BIO)!.contracts).toEqual([])
    expect(await loadClientEquipment(portal(BIO))).toEqual([])
    await expect(access.invitePortalPerson(GLOBAL, { clientId: BIO, name: "Otra Persona", email: "otra@biodiversa.test", jobTitle: null }))
      .rejects.toThrow("no tiene contratos vigentes")
    await endsOn(null)
  })

  it("en uso personal no figura: hoy no trabaja para el contrato", async () => {
    await testDb.insert(schema.fuelVehiclePersonalUsePeriods).values({ id: "pu-1", vehicleId: IDS.truckBio, startedOn: TODAY, endedOn: null, createdByUserId: IDS.jefe })
    expect(ids(await loadClientEquipment(portal(BIO)))).toEqual([IDS.machineBio])
    await testDb.delete(schema.fuelVehiclePersonalUsePeriods)
  })

  it("sale sólo lo de la lista blanca: ni folios, ni motivos, ni personas, ni costos", async () => {
    await testDb.update(schema.fuelVehicles).set({ notes: "NOTA INTERNA", operationalStatus: "reparacion", soapExpiresAt: daysAgo(3) }).where(eq(schema.fuelVehicles.id, IDS.truckBio))
    await testDb.insert(schema.fuelVehicleOperationalIntervals).values({
      id: "int-1", vehicleId: IDS.truckBio, status: "reparacion", startedAt: `${daysAgo(4)}T15:00:00Z`, reason: "OT-BIO-0001: MOTIVO INTERNO", changedBy: IDS.jefe,
    })
    const [truck] = await loadClientEquipment(portal(BIO), { vehicleId: IDS.truckBio })
    expect(Object.keys(truck!).sort()).toEqual([
      "brandModel", "clientId", "code", "contractId", "contractName", "documents", "id", "maintenance", "plate", "preventives", "typeName", "workshop", "worksiteName", "year",
    ])
    expect(JSON.stringify(truck)).not.toMatch(/INTERN|OT-BIO|Alexis/)
    expect(truck).toMatchObject({
      code: "KA-135", plate: "RBYD-98", contractName: "Biosólidos", worksiteName: "Biodiversa",
      workshop: { kind: "reparacion", since: daysAgo(4), days: 4 },
    })
    expect(truck!.documents.map((document) => document.status?.state)).toEqual(["sin_fecha", "sin_fecha", "vencido"])
    // La máquina repite su código en la patente: no tiene, y los documentos de circulación no le corresponden.
    const machine = await getClientEquipment(portal(BIO), IDS.machineBio)
    expect(machine).toMatchObject({ plate: null, workshop: null })
    expect(machine!.documents.every((document) => document.status === null)).toBe(true)
  })
})

describe("cuentas de un mandante", () => {
  const EMAIL = "planificador@biodiversa.test"
  const invite = (extra: Record<string, unknown> = {}) =>
    access.invitePortalPerson(GLOBAL, { clientId: BIO, name: "Paula Planificadora", email: EMAIL, jobTitle: "", ...extra })
  const userIdOf = async (email: string) => (await testDb.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)))[0]!.id

  it("nace ligada a su mandante, sin roles, y con su propio correo", async () => {
    expect(await invite()).toMatchObject({ sent: true })
    expect(mail.client).toHaveBeenCalledWith(expect.objectContaining({ to: EMAIL, clientName: "Biodiversa S.A.", inviteUrl: expect.stringContaining("/registro?token=") }))
    expect(mail.staff).not.toHaveBeenCalled()
    expect(await getUserRbacById(await userIdOf(EMAIL), true)).toMatchObject({ clientId: BIO, roles: [], permissions: [], worksiteIds: [], isGlobal: false })
    expect(await access.listPortalPeople(BIO)).toEqual([expect.objectContaining({ email: EMAIL, jobTitle: null, status: "invitada", lastVisitAt: null })])
    expect(await access.listPortalPeople(ARA)).toEqual([])
  })

  it("la base no deja darle un rol, un permiso ni una faena, ni pasar una cuenta de Chome a un mandante", async () => {
    const userId = await userIdOf(EMAIL)
    const [permission] = await testDb.select().from(schema.permissions).limit(1)
    // Drizzle envuelve el error de Postgres: el mensaje del trigger viene en `cause`.
    const rejected = async (query: Promise<unknown>) => {
      const error = await query.then(() => null, (cause: Error) => cause)
      return `${error?.message} ${(error?.cause as Error | undefined)?.message}`
    }
    expect(await rejected(testDb.insert(schema.userRoles).values({ userId, roleId: "rol-jefe-mant" }))).toContain("CLIENT_PORTAL_ACCOUNT")
    expect(await rejected(testDb.insert(schema.userPermissions).values({ userId, permissionId: permission!.id }))).toContain("CLIENT_PORTAL_ACCOUNT")
    expect(await rejected(testDb.insert(schema.worksiteUsers).values({ userId, worksiteId: IDS.wsBio }))).toContain("CLIENT_PORTAL_ACCOUNT")
    expect(await rejected(testDb.insert(schema.clientPortalUsers).values({ userId: IDS.jefe, clientId: BIO }))).toContain("CLIENT_PORTAL_ACCOUNT")
  })

  it("no se ofrece como responsable ni recibe avisos internos", async () => {
    const userId = await userIdOf(EMAIL)
    const offered = (await testDb.select({ id: schema.users.id }).from(schema.users).where(operatingAccount)).map((row) => row.id)
    expect(offered).toContain(IDS.jefe)
    expect(offered).not.toContain(userId)
    expect(await getUserIdsWithPermission("mant:ot:manage")).not.toContain(userId)
  })

  it("un correo que ya tiene cuenta no se invita, y dice por qué", async () => {
    await expect(invite()).rejects.toThrow("Esa persona ya está en la lista")
    await expect(invite({ clientId: ARA })).rejects.toThrow("ya es de alguien de Biodiversa S.A.")
    await expect(invite({ email: `${IDS.jefe}@chome.test` })).rejects.toThrow("ya tiene una cuenta en la plataforma")
    expect(await testDb.select().from(schema.clientPortalUsers)).toHaveLength(1)
  })

  it("sólo da acceso quien ve todas las faenas, y sólo a un mandante con contratos vigentes", async () => {
    await expect(access.invitePortalPerson(actor([IDS.wsBio], IDS.adminBio), { clientId: BIO, name: "Otra Persona", email: "otra@biodiversa.test", jobTitle: null }))
      .rejects.toThrow("Sólo quien ve todas las faenas")
    await testDb.insert(schema.clients).values({ id: "cli-sin", rut: "11111111-1", name: "Sin contratos" })
    await expect(invite({ clientId: "cli-sin", email: "x@sin.test" })).rejects.toThrow("no tiene contratos vigentes")
  })

  it("quitarle el acceso la deja sin sesión y anula su invitación; devolvérselo manda otra", async () => {
    const userId = await userIdOf(EMAIL)
    await access.revokePortalAccess(GLOBAL, userId)
    expect(await getUserRbacById(userId, true)).toBeNull()
    const live = and(eq(schema.userInvitations.email, EMAIL), isNull(schema.userInvitations.acceptedAt), isNull(schema.userInvitations.cancelledAt), isNull(schema.userInvitations.replacedAt))
    expect(await testDb.select().from(schema.userInvitations).where(live)).toHaveLength(0)
    // El vínculo queda: sin él volvería como una cuenta interna.
    expect(await access.listPortalPeople(BIO)).toEqual([expect.objectContaining({ userId, status: "sin_acceso" })])
    await expect(access.resendPortalInvitation(GLOBAL, userId)).rejects.toThrow("Devuélveselo primero")

    expect(await access.restorePortalAccess(GLOBAL, userId)).toMatchObject({ invitation: { sent: true } })
    expect(await testDb.select().from(schema.userInvitations).where(live)).toHaveLength(1)
    expect((await getUserRbacById(userId, true))?.clientId).toBe(BIO)
  })

  it("un correo con una invitación de Chome pendiente no se invita: la anularía sin que nadie lo note", async () => {
    const invitation = (id: string, expiresAt: string) => ({ id, email: `${id}@correo.test`, tokenHash: id, roleIdsJson: "[]", worksiteAssignmentsJson: "[]", expiresAt })
    await testDb.insert(schema.userInvitations).values([
      invitation("futura", `${addDaysToPlainDate(TODAY, 5)}T12:00:00Z`), invitation("vencida", `${daysAgo(2)}T12:00:00Z`),
    ])
    await expect(invite({ email: "Futura@correo.test" })).rejects.toThrow("invitación para trabajar en la plataforma")
    expect(await testDb.select().from(schema.users).where(eq(schema.users.email, "futura@correo.test"))).toEqual([])
    expect((await testDb.select().from(schema.userInvitations).where(eq(schema.userInvitations.id, "futura")))[0]).toMatchObject({ replacedAt: null, cancelledAt: null })
    // Una que ya venció no estorba.
    expect(await invite({ name: "Zulema Traspasada", email: "vencida@correo.test" })).toMatchObject({ sent: true })
  })

  it("si se la invitó al mandante equivocado, se le quita el acceso y se la invita al correcto", async () => {
    const email = "vencida@correo.test"
    const userId = await userIdOf(email)
    await expect(invite({ clientId: ARA, email })).rejects.toThrow("Biodiversa S.A.: quítale el acceso allá primero")
    await recordPortalVisit({ userId: (await access.listPortalPeople(BIO)).find((person) => person.email === email)!.userId, clientId: BIO, page: "equipos" })
    await access.revokePortalAccess(GLOBAL, userId)
    await expect(invite({ email })).rejects.toThrow("sin acceso. Devuélveselo ahí")

    await access.invitePortalPerson(GLOBAL, { clientId: ARA, name: "Zulema Traspasada", email, jobTitle: "Administradora" })
    // Lo que visitó como persona del otro mandante no cuenta como visita a éste.
    expect(await access.listPortalPeople(ARA)).toEqual([expect.objectContaining({ userId, jobTitle: "Administradora", status: "invitada", lastVisitAt: null })])
    expect((await access.listPortalPeople(BIO)).map((person) => person.userId)).not.toContain(userId)
    expect((await getUserRbacById(userId, true))?.clientId).toBe(ARA)
    await access.revokePortalAccess(GLOBAL, userId)
    await testDb.delete(schema.clientPortalVisits)
  })

  it("ningún enlace devuelve un acceso quitado, tampoco uno que se reenvió mientras se lo quitaban", async () => {
    const email = "zoe@biodiversa.test"
    const register = (inviteUrl: string) => {
      const form = new FormData()
      for (const [field, value] of Object.entries({
        name: "Zoe Externa", email, password: "clave-de-prueba-2026", confirmPassword: "clave-de-prueba-2026", token: new URL(inviteUrl).searchParams.get("token")!,
      })) form.set(field, value)
      return registerUser({ ok: false }, form)
    }
    await invite({ name: "Zoe Externa", email })
    const userId = await userIdOf(email)
    await access.revokePortalAccess(GLOBAL, userId)
    const crossed = await createUserInvitation({
      email, name: "Zoe Externa", workerId: null, roleIds: [], worksiteAssignments: [], expiresInDays: 1, invitedBy: { id: IDS.jefe }, portalOf: "Biodiversa S.A.",
    })
    expect(await register(crossed.inviteUrl)).toMatchObject({ ok: false, fieldErrors: { token: ["Invitación inválida o ya utilizada"] } })
    expect(await getUserRbacById(userId, true)).toBeNull()

    const { invitation } = await access.restorePortalAccess(GLOBAL, userId)
    expect(await register(invitation!.inviteUrl)).toMatchObject({ ok: true })
    expect((await getUserRbacById(userId, true))?.clientId).toBe(BIO)
    await access.revokePortalAccess(GLOBAL, userId)
  })

  it("una cuenta de Chome no se toca desde aquí", async () => {
    await expect(access.revokePortalAccess(GLOBAL, IDS.jefe)).rejects.toThrow("ya no está en la lista")
    expect((await getUserRbacById(IDS.jefe, true))?.isActive).toBe(true)
  })
})

describe("informes", () => {
  const adminBio = actor([IDS.wsBio], IDS.adminBio)

  it("ofrece la faena, y sus contratos sólo donde hay más de uno; «todas», a quien las ve todas", async () => {
    expect((await reports.listReportTargets(BIO, "all")).map((target) => target.label)).toEqual(["Biodiversa"])
    expect((await reports.listReportTargets(ARA, "all")).map((target) => target.label))
      .toEqual(["Todas sus faenas", "Arauco", "Cholguán, toda la faena", "Cholguán · Máquinas", "Cholguán · Residuos"])
    expect((await reports.listReportTargets(ARA, [IDS.wsAra])).map((target) => target.value)).toEqual([`faena:${IDS.wsAra}`])
    expect(await reports.listReportTargets(ARA, [IDS.wsBio])).toEqual([])
  })

  it("el mandante ve y abre los suyos; el otro, ninguno", async () => {
    const { id } = await publish(adminBio, BIO, `faena:${IDS.wsBio}`)
    expect(await reports.listPublishedReports(BIO)).toEqual([{
      id, title: "Informe semanal", scopeLabel: "Biodiversa", fileName: "Informe semanal.pdf", fileSize: PDF.bytes.byteLength, publishedAt: expect.any(String),
    }])
    expect(await reports.listPublishedReports(ARA)).toEqual([])
    expect((await reports.readReportFile(id, { portalClientId: BIO }))?.bytes.toString()).toContain("%PDF")
    expect(await reports.readReportFile(id, { portalClientId: ARA })).toBeNull()
    // En Chome manda la faena.
    expect(await reports.readReportFile(id, { worksites: [IDS.wsCho] })).toBeNull()
    expect(await reports.readReportFile(id, { worksites: [IDS.wsBio] })).not.toBeNull()
  })

  it("nadie publica fuera de sus faenas ni con un destino de otro mandante", async () => {
    await expect(publish(adminBio, ARA, `faena:${IDS.wsCho}`)).rejects.toThrow("Elige para qué faena")
    await expect(publish(adminBio, BIO, "todas")).rejects.toThrow("Elige para qué faena")
    await expect(publish(GLOBAL, BIO, "contrato:k-residuos")).rejects.toThrow("Elige para qué faena")
  })

  it("con el mandante inactivo en Facturación el portal está cerrado: no se descarga, no se publica y no se da acceso", async () => {
    const id = (await reports.listPublishedReports(BIO))[0]!.id
    const userId = (await access.listPortalPeople(BIO))[0]!.userId
    const setActive = (isActive: boolean) => testDb.update(schema.clients).set({ isActive }).where(eq(schema.clients.id, BIO))
    const closed = "su portal está cerrado"
    await setActive(false)
    expect(await findClient(BIO, "all")).toMatchObject({ isActive: false })
    expect(await reports.readReportFile(id, { portalClientId: BIO })).toBeNull()
    expect(await reports.readReportFile(id, { worksites: "all" })).not.toBeNull()
    await expect(publish(GLOBAL, BIO, `faena:${IDS.wsBio}`)).rejects.toThrow(closed)
    await expect(access.invitePortalPerson(GLOBAL, { clientId: BIO, name: "Otra Persona", email: "otra@biodiversa.test", jobTitle: null })).rejects.toThrow(closed)
    await expect(access.resendPortalInvitation(GLOBAL, userId)).rejects.toThrow(closed)
    await expect(access.restorePortalAccess(GLOBAL, userId)).rejects.toThrow(closed)
    await setActive(true)
    expect(await reports.readReportFile(id, { portalClientId: BIO })).not.toBeNull()
  })

  it("un informe de todas las faenas no se le muestra a quien sólo ve una", async () => {
    const { id } = await publish(GLOBAL, ARA, "todas", "Certificado de tasas")
    expect((await reports.listStaffReports(ARA, "all")).map((report) => report.scopeLabel)).toEqual(["Todas sus faenas"])
    expect(await reports.listStaffReports(ARA, [IDS.wsCho])).toEqual([])
    expect(await reports.readReportFile(id, { worksites: [IDS.wsCho] })).toBeNull()
    await expect(reports.withdrawClientReport(actor([IDS.wsCho]), id)).rejects.toThrow("ya no está publicado")
  })

  it("rechaza lo que no es PDF, Word ni Excel, y no deja el archivo en disco", async () => {
    const files = () => readdir(path.join(storage, "client-reports"))
    const before = await files()
    await expect(publish(GLOBAL, BIO, `faena:${IDS.wsBio}`, "Con script", { name: "a.html", bytes: new TextEncoder().encode("<html><script>1</script>") })).rejects.toThrow()
    await expect(publish(GLOBAL, BIO, `faena:${IDS.wsBio}`, "Disfrazado", { ...PDF, name: "informe.exe" })).rejects.toThrow("no termina en .pdf")
    await expect(publish(GLOBAL, BIO, `faena:${IDS.wsBio}`, "Sin archivo", null)).rejects.toThrow("Elige el archivo")
    await expect(publish(GLOBAL, BIO, `faena:${IDS.wsBio}`, "x")).rejects.toThrow("al menos 3 caracteres")
    // Con todo mal se dice todo de una vez.
    await expect(publish(GLOBAL, BIO, "", "", null)).rejects.toMatchObject({ fieldErrors: { title: [expect.any(String)], target: [expect.any(String)], file: [expect.any(String)] } })
    expect(await files()).toEqual(before)
  })

  it("retirado desaparece del portal, pero en Chome queda con quién alcanzó a abrirlo", async () => {
    const id = (await reports.listPublishedReports(BIO))[0]!.id
    const userId = (await access.listPortalPeople(BIO))[0]!.userId
    await recordPortalVisit({ userId, clientId: BIO, page: "informe", targetId: id })
    await recordPortalVisit({ userId, clientId: BIO, page: "informe", targetId: id })
    expect(await testDb.select({ views: schema.clientPortalVisits.views }).from(schema.clientPortalVisits)).toEqual([{ views: 2 }])

    await reports.withdrawClientReport(adminBio, id)
    expect(await reports.listPublishedReports(BIO)).toEqual([])
    expect(await reports.readReportFile(id, { portalClientId: BIO })).toBeNull()
    expect(await reports.listStaffReports(BIO, "all")).toEqual([
      expect.objectContaining({ id, withdrawnAt: expect.any(String), openings: [{ name: "Paula Planificadora", lastAt: expect.any(String) }] }),
    ])
  })
})

describe("la lista de Chome", () => {
  it("resume lo que cada mandante está viendo, dentro de las faenas de quien mira", async () => {
    const all = await listClientOverviews("all")
    expect(all.map((client) => client.name)).toEqual(["Biodiversa S.A.", "Maderas Arauco S.A."])
    // Su único informe se retiró: ya no lo tiene.
    expect(all[0]).toMatchObject({
      equipment: { todos: 2, taller: 1, documentos: 1 }, lastReport: null,
      people: [{ name: "Paula Planificadora", lastVisitAt: expect.any(String) }], blocks: ["equipos", "documentos", "mantencion", "informes"], reachesAll: true,
    })
    // El contrato suspendido no cuenta como vigente.
    expect(all[1]).toMatchObject({
      equipment: { todos: 1 }, people: [], lastReport: { title: "Certificado de tasas", openings: [] }, contracts: [{ name: "Máquinas" }, { name: "Residuos" }],
    })
    // Quien ve una sola faena no ve el informe de todas.
    const [scoped, ...others] = await listClientOverviews([IDS.wsCho])
    expect(others).toEqual([])
    // Tampoco define qué ve: también tiene un contrato en Arauco.
    expect(scoped).toMatchObject({ id: ARA, lastReport: null, reachesAll: false })
    expect(await listClientOverviews([])).toEqual([])
    expect(await findClient(ARA, [IDS.wsBio])).toBeNull()
  })

  it("de cada mandante, sólo su gente con acceso y su último informe", async () => {
    const { userId } = (await access.listPortalPeople(BIO))[0]!
    await publish(GLOBAL, BIO, `faena:${IDS.wsBio}`, "Informe anterior")
    const { id } = await publish(GLOBAL, BIO, `faena:${IDS.wsBio}`, "Informe nuevo")
    await testDb.update(schema.clientReports).set({ publishedAt: `${daysAgo(-1)}T12:00:00Z` }).where(eq(schema.clientReports.id, id))
    await recordPortalVisit({ userId, clientId: BIO, page: "informe", targetId: id })
    const overview = async () => (await listClientOverviews("all")).find((client) => client.id === BIO)!
    expect((await overview()).lastReport).toEqual({ id, title: "Informe nuevo", publishedAt: expect.any(String), openings: [{ name: "Paula Planificadora", lastAt: expect.any(String) }] })

    await access.revokePortalAccess(GLOBAL, userId)
    expect((await overview()).people).toEqual([])
    await access.restorePortalAccess(GLOBAL, userId)
    expect((await overview()).people).toEqual([expect.objectContaining({ userId })])
  })

  it("dice cuántos equipos de la faena no ve el mandante porque nadie los asignó", async () => {
    await testDb.delete(schema.contractVehicleAssignments).where(eq(schema.contractVehicleAssignments.id, "a-4"))
    expect(await countUnassignedByWorksite([IDS.wsBio, IDS.wsCho])).toEqual(new Map([[IDS.wsCho, 1]]))
  })
})

describe("qué ve cada mandante", () => {
  const save = (by: typeof GLOBAL, clientId: string, blocks: string[]) => settings.savePortalBlocks(by, { clientId, blocks })
  const ADMIN_BIO = actor([IDS.wsBio], IDS.adminBio)

  it("lo define quien alcanza todos sus contratos, y queda en la auditoría", async () => {
    await expect(save(actor([IDS.wsCho], IDS.adminCho), ARA, ["equipos"])).rejects.toThrow("faenas que no son tuyas")
    await expect(save(actor([IDS.wsCho], IDS.adminCho), BIO, ["equipos"])).rejects.toThrow("faenas que no son tuyas")
    await expect(save(ADMIN_BIO, BIO, ["sueldos"])).rejects.toThrow("vuelve a elegir")
    expect((await save(ADMIN_BIO, BIO, ["documentos", "uso"])).blocks).toEqual(["uso"])
    expect(await settings.getPortalBlocks(BIO)).toEqual(["uso"])
    expect(await settings.getPortalBlocks(ARA)).toEqual(["equipos", "documentos", "mantencion", "informes"])
    const [entry] = await testDb.select().from(schema.auditLog).where(eq(schema.auditLog.entityType, "client_portal_settings"))
    expect(entry).toMatchObject({ entityId: BIO, userId: IDS.adminBio, newState: JSON.stringify({ blocks: ["uso"] }) })
    expect((await settings.listPortalSettings([IDS.wsCho])).map((row) => [row.id, row.canConfigure])).toEqual([[ARA, false]])
  })

  it("los datos de un bloque apagado no salen del servidor", async () => {
    const [full] = await loadClientEquipment(portal(BIO), { vehicleId: IDS.truckBio, blocks: ["equipos", "documentos", "mantencion"] })
    const [bare] = await loadClientEquipment(portal(BIO), { vehicleId: IDS.truckBio, blocks: ["equipos"] })
    expect(full!.documents).toHaveLength(3)
    expect(bare).toMatchObject({ documents: [], preventives: [], maintenance: { state: "sin_informacion", last: null, next: null } })
    expect(await loadClientOperation(portal(BIO), TODAY.slice(0, 7), ["equipos"])).toEqual({ availability: null, usage: null })
  })

  it("sin el bloque de informes no se sube ninguno", async () => {
    await expect(publish(GLOBAL, BIO, `faena:${IDS.wsBio}`)).rejects.toThrow("no ve informes en su portal")
    await save(GLOBAL, BIO, ["equipos", "informes"])
    await expect(publish(GLOBAL, BIO, `faena:${IDS.wsBio}`)).resolves.toMatchObject({ clientName: "Biodiversa S.A." })
  })

  it("el uso cuenta sólo los días asignados al mandante, y sin GPS dice que no hay medición", async () => {
    const now = new Date("2026-06-20T16:00:00Z")
    await testDb.update(schema.contractVehicleAssignments).set({ validFrom: "2026-06-03" }).where(eq(schema.contractVehicleAssignments.id, "a-1"))
    await testDb.update(schema.contractVehicleAssignments).set({ validFrom: "2026-06-01" }).where(eq(schema.contractVehicleAssignments.id, "a-2"))
    await testDb.insert(schema.fuelMeterReadings).values([["01", 1000], ["02", 1100], ["03", 1250], ["04", 1300]].map(([day, value]) => ({
      id: `mr-${day}`, vehicleId: IDS.truckBio, plate: "RBYD98", source: "gps_wialon", sourceRef: `s-${day}`, occurredAt: `2026-06-${day}T20:00:00.000Z`, meterType: "odometer", value: Number(value),
    })))
    const { usage } = await loadClientOperation(portal(BIO), "2026-06", ["uso"], now)
    // 100 km del día 2 fueron antes de llegar al contrato.
    expect(usage).toEqual([
      expect.objectContaining({ id: IDS.truckBio, plate: "RBYD-98", km: 200, hours: null }),
      expect.objectContaining({ id: IDS.machineBio, plate: null, km: null, hours: null }),
    ])
    expect(JSON.stringify(await loadClientOperation(portal(ARA), "2026-06", ["uso"], now))).not.toContain(IDS.truckBio)
  })

  it("seguridad y personal salen en cantidades, sin nombres", async () => {
    const at = new Date().toISOString()
    await testDb.insert(schema.workers).values(["Rosa Reservada", "Saúl Reservado"].map((name, index) => ({
      id: `w-${index}`, firstName: name.split(" ")[0]!, lastName: name.split(" ")[1]!, rut: `1111111${index}-1`, worksiteId: IDS.wsBio, isActive: true,
    })))
    await testDb.insert(schema.preventionCourseSessions).values([["s-1", "cerrada"], ["s-2", "borrador"]].map(([id, status]) => ({
      id: id!, status: status!, worksiteId: IDS.wsBio, kind: "especifica", title: "Izaje", startsOn: `${TODAY.slice(0, 4)}-01-01`, durationMinutes: 60, facilitatorName: "Relatora Reservada", createdByUserId: IDS.jefe, createdAt: at, updatedAt: at,
    })))
    await testDb.insert(schema.preventionCourseAttendees).values([{ id: "at-1", sessionId: "s-1", workerId: "w-0", attended: true, createdAt: at }, { id: "at-2", sessionId: "s-1", workerId: "w-1", attended: false, createdAt: at }])

    const year = Number(TODAY.slice(0, 4))
    const safety = await loadClientSafety(portal(BIO), year, ["accidentes", "capacitaciones", "inspecciones"])
    expect(safety).toEqual({ shared: [], rows: [{
      worksiteId: IDS.wsBio, worksiteName: "Biodiversa", accidents: { confirmed: { accidents: 0, lostDays: 0 }, rates: null }, trainings: { sessions: 1, attendances: 1 }, inspections: 0,
    }] })
    const people = await loadClientPeople(portal(BIO), ["dotacion", "licencias", "cursos"])
    expect(people.rows).toEqual([{ worksiteId: IDS.wsBio, worksiteName: "Biodiversa", headcount: 2, licenses: { valid: 0, expiring: 0, pending: 0 }, course: { valid: 0, total: 2 } }])
    expect(JSON.stringify([safety, people])).not.toMatch(/Reservad|1111111/)
    expect((await loadClientPeople(portal(BIO), ["dotacion"])).rows[0]).toMatchObject({ licenses: null, course: null })
  })

  it("en una faena con otro mandante no hay cifras: mezclarían a la gente de los dos", async () => {
    const other = { id: "k-vecino", code: "k-vecino", clientId: ARA, worksiteId: IDS.wsBio, name: "Vecino", status: "active" as const, billingCycle: "none" as const }
    await testDb.insert(schema.contracts).values(other)
    expect(await loadClientPeople(portal(BIO), ["dotacion"])).toEqual({ rows: [], shared: ["Biodiversa"] })
    expect((await settings.listPortalSettings("all")).find((row) => row.id === BIO)?.shared).toEqual(["Biodiversa"])

    // Ya se fue: hoy no la comparte, pero las cifras de ese año todavía traen a su gente.
    const year = Number(TODAY.slice(0, 4)) - 1
    await testDb.update(schema.contracts).set({ status: "closed", startDate: `${year}-01-01`, endDate: `${year}-06-30` }).where(eq(schema.contracts.id, other.id))
    expect((await loadClientPeople(portal(BIO), ["dotacion"])).rows).toHaveLength(1)
    expect((await loadClientSafety(portal(BIO), year, ["inspecciones"])).shared).toEqual(["Biodiversa"])
    expect((await loadClientSafety(portal(BIO), year + 1, ["inspecciones"])).shared).toEqual([])
  })
})
