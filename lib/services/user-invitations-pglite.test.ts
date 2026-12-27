import path from "node:path"
import { PGlite } from "@electric-sql/pglite"
import { and, eq } from "drizzle-orm"
import { drizzle } from "drizzle-orm/pglite"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import * as schema from "@/db/schema"
import { HR_OPEN_WORKSITE, hrActor, hrUserId, hrWorkerId, seedHrFixture } from "@/lib/testing/hr-fixture"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { computeRutDv } from "@/lib/rut"

// Ningún correo sale de verdad.
const sendInvitationEmail = vi.hoisted(() => vi.fn())
vi.mock("@/lib/email/smtp", () => ({ getAppBaseUrl: () => "http://localhost", sendInvitationEmail }))
vi.mock("next/headers", () => ({ headers: async () => new Headers() }))

const pg = new PGlite()
const testDb = drizzle(pg, { schema })
const testGlobal = globalThis as typeof globalThis & { __db?: typeof testDb }
// @ts-expect-error PGlite es compatible en tiempo de ejecución
testGlobal.__db = testDb

/** Personas sin cuenta de la faena A, cada una con su problema. */
const EXTRA = {
  sincorreo: null, empresa: "empresa@hr.test", repite1: "doble@correo.test", repite2: "Doble@correo.test",
  enmascarado: "e•••@gmail.com", sincae: "sincae@correo.test", reenvio: "reenvio@correo.test", parecida: "parecida@correo.test",
  deadmin: "deadmin@correo.test", corrige: "corige@correo.test", fallido: "fallido@correo.test", cambio: "cambio@correo.test",
} as const
const extraId = (key: keyof typeof EXTRA) => `w-inv-${key}`

beforeAll(async () => {
  await migratePGlite(pg, path.resolve(process.cwd(), "db/migrations"))
  await seedHrFixture(testDb)
  const keys = Object.keys(EXTRA) as (keyof typeof EXTRA)[]
  await testDb.insert(schema.workers).values(keys.map((key, index) => ({
    id: extraId(key), rut: `${92000001 + index}-${computeRutDv(String(92000001 + index))}`,
    firstName: key === "parecida" ? "Camila Andrea" : "Persona", lastName: key === "parecida" ? "Núñez Ríos" : key, worksiteId: HR_OPEN_WORKSITE,
  })))
  await testDb.insert(schema.hrPeople).values(keys.map((key) => ({ workerId: extraId(key), personalEmail: EXTRA[key] })))
  sendInvitationEmail.mockResolvedValue({ sent: true })
})
afterAll(async () => {
  delete testGlobal.__db
  await pg.close()
})

const service = () => import("./user-invitations")
const invitationsFor = (workerId: string) => testDb.select().from(schema.userInvitations).where(eq(schema.userInvitations.workerId, workerId))

const stateOf = async (key: keyof typeof EXTRA) =>
  (await (await service()).listInvitableWorkers(hrActor("paula"), HR_OPEN_WORKSITE)).find((item) => item.workerId === extraId(key))!
const invite = async (key: keyof typeof EXTRA, confirm = false) => (await service()).inviteWorkers(hrActor("paula"), {
  worksiteId: HR_OPEN_WORKSITE, workerIds: [extraId(key)], confirmedIds: confirm ? [extraId(key)] : [],
})

describe("invitar por faena", () => {
  it("sin rrhh:people:manage no se ve ni se invita", async () => {
    const { listInvitableWorkers, inviteWorkers } = await service()
    await expect(listInvitableWorkers(hrActor("marta"), HR_OPEN_WORKSITE)).rejects.toMatchObject({ code: "forbidden" })
    await expect(inviteWorkers(hrActor("marta"), { worksiteId: HR_OPEN_WORKSITE, workerIds: [hrWorkerId("pedro")] }))
      .rejects.toMatchObject({ code: "forbidden" })
    expect(sendInvitationEmail).not.toHaveBeenCalled()
  })

  it("dice qué pasa con cada persona de la faena", async () => {
    const { listInvitableWorkers } = await service()
    const states = Object.fromEntries((await listInvitableWorkers(hrActor("paula"), HR_OPEN_WORKSITE)).map((item) => [item.workerId, item.state]))
    expect(states).toMatchObject({
      [hrWorkerId("pedro")]: "lista",
      [hrWorkerId("ana")]: "ya_tiene_cuenta",
      [extraId("sincorreo")]: "sin_correo",
      [extraId("enmascarado")]: "sin_correo",
      [extraId("empresa")]: "correo_empresa",
      [extraId("repite1")]: "correo_repetido",
      [extraId("repite2")]: "correo_repetido",
    })
    expect(states).not.toHaveProperty(hrWorkerId("tomas"))
  })

  it("fija rol y faena aunque se manipule la entrada, omite a quien no corresponde y la cuenta nace con su ficha", async () => {
    const { inviteWorkers } = await service()
    const result = await inviteWorkers(hrActor("paula"), {
      worksiteId: HR_OPEN_WORKSITE,
      workerIds: [hrWorkerId("pedro"), hrWorkerId("ana"), hrWorkerId("tomas"), extraId("empresa")],
      ...({ roleIds: ["rol-admin"], email: "atacante@correo.test", worksiteAssignments: [{ worksiteId: "ws-hr-b" }] } as object),
    })
    expect(result.invited).toBe(1)
    expect(result.skipped.map((item) => item.workerId)).toEqual([hrWorkerId("ana"), hrWorkerId("tomas"), extraId("empresa")])
    expect(sendInvitationEmail).toHaveBeenCalledTimes(1)
    const { to, inviteUrl } = sendInvitationEmail.mock.calls[0]![0] as { to: string; inviteUrl: string }
    expect(to).toBe("pedro@correo.test")

    // Repetir no manda un segundo correo.
    const again = await inviteWorkers(hrActor("paula"), { worksiteId: HR_OPEN_WORKSITE, workerIds: [hrWorkerId("pedro")] })
    expect(again.invited).toBe(0)
    expect(sendInvitationEmail).toHaveBeenCalledTimes(1)

    const { registerUser } = await import("@/app/(auth)/registro/actions")
    const form = new FormData()
    form.set("name", "Pedro Lagos")
    form.set("email", to)
    form.set("password", "Una-clave-larga-2026!")
    form.set("confirmPassword", "Una-clave-larga-2026!")
    form.set("token", new URL(inviteUrl).searchParams.get("token")!)
    expect(await registerUser({ ok: false }, form)).toMatchObject({ ok: true })

    const [account] = await testDb.select().from(schema.users).where(eq(schema.users.email, to))
    expect(account!.workerId).toBe(hrWorkerId("pedro"))
    const grantedRoles = await testDb.select({ name: schema.roles.name }).from(schema.userRoles)
      .innerJoin(schema.roles, eq(schema.roles.id, schema.userRoles.roleId)).where(eq(schema.userRoles.userId, account!.id))
    expect(grantedRoles).toEqual([{ name: "trabajador" }])
    const assigned = await testDb.select({ worksiteId: schema.worksiteUsers.worksiteId }).from(schema.worksiteUsers)
      .where(eq(schema.worksiteUsers.userId, account!.id))
    expect(assigned).toEqual([{ worksiteId: HR_OPEN_WORKSITE }])
    const [invitation] = await invitationsFor(hrWorkerId("pedro"))
    expect(invitation).toMatchObject({ invitedByUserId: hrUserId("paula"), acceptedAt: expect.any(String) })
    expect(Math.round((Date.parse(invitation!.expiresAt) - Date.parse(invitation!.lastSentAt!)) / 86_400_000)).toBe(30)
  })

  it("si el correo no sale, la persona se puede volver a invitar", async () => {
    const { inviteWorkers, listInvitableWorkers } = await service()
    sendInvitationEmail.mockRejectedValueOnce(new Error("sin conexión"))
    const result = await inviteWorkers(hrActor("paula"), { worksiteId: HR_OPEN_WORKSITE, workerIds: [extraId("sincae")] })
    expect(result).toMatchObject({ invited: 0, skipped: [{ workerId: extraId("sincae") }] })
    const people = await listInvitableWorkers(hrActor("paula"), HR_OPEN_WORKSITE)
    expect(people.find((item) => item.workerId === extraId("sincae"))!.state).toBe("lista")
  })

  it("reenviar pide marcarla a propósito y deja viva sólo la última", async () => {
    expect((await invite("reenvio")).invited).toBe(1)
    expect(await stateOf("reenvio")).toMatchObject({ state: "ya_invitada", invitedAt: expect.any(String) })
    expect(await invite("reenvio")).toMatchObject({ invited: 0, skipped: [{ reason: "Ya tiene una invitación vigente." }] })
    expect((await invite("reenvio", true)).invited).toBe(1)
    const sent = await invitationsFor(extraId("reenvio"))
    expect(sent).toHaveLength(2)
    expect(sent.filter((row) => !row.replacedAt)).toEqual([expect.objectContaining({ sendCount: 2 })])
  })

  it("si un reenvío no sale, el enlace anterior sigue sirviendo", async () => {
    await invite("fallido")
    sendInvitationEmail.mockRejectedValueOnce(new Error("sin conexión"))
    expect((await invite("fallido", true)).invited).toBe(0)
    const [first, second] = (await invitationsFor(extraId("fallido"))).sort((a, b) => a.sendCount! - b.sendCount!)
    expect(first).toMatchObject({ replacedAt: null, replacedByInvitationId: null, cancelledAt: null })
    expect(second).toMatchObject({ cancelledByUserId: hrUserId("paula"), cancelReason: "El correo no salió" })
    expect((await stateOf("fallido")).state).toBe("ya_invitada")
    expect(await testDb.select().from(schema.auditLog)
      .where(and(eq(schema.auditLog.entityId, second!.id), eq(schema.auditLog.action, "cancel")))).toHaveLength(1)
  })

  it("un enlace que fue a otro correo deja de servir, y no vuelve a valer aunque el nuevo no salga", async () => {
    const { createUserInvitation } = await service()
    const [role] = await testDb.select({ id: schema.roles.id }).from(schema.roles).where(eq(schema.roles.name, "trabajador"))
    await createUserInvitation({
      email: "anterior@correo.test", name: "Persona cambio", workerId: extraId("cambio"), roleIds: [role!.id], worksiteAssignments: [],
      expiresInDays: 30, invitedBy: { id: hrUserId("paula") },
    })
    sendInvitationEmail.mockRejectedValueOnce(new Error("sin conexión"))
    expect((await invite("cambio", true)).invited).toBe(0)
    const before = (await invitationsFor(extraId("cambio"))).find((row) => row.email === "anterior@correo.test")
    expect(before).toMatchObject({ replacedAt: expect.any(String) })
    expect((await stateOf("cambio")).state).toBe("lista")
  })

  it("no reemplaza una invitación de Administración, que lleva otros permisos", async () => {
    const { createUserInvitation } = await service()
    await createUserInvitation({
      email: "deadmin@empresa.test", name: "Persona deadmin", workerId: extraId("deadmin"), roleIds: ["rol-admin"], worksiteAssignments: [],
      expiresInDays: 7, invitedBy: { id: hrUserId("admin") },
    })
    expect((await stateOf("deadmin")).state).toBe("invitada_por_admin")
    expect((await invite("deadmin", true)).invited).toBe(0)
  })

  it("avisa si ya hay una cuenta sin ficha con su nombre, para no crearle otra", async () => {
    await testDb.insert(schema.users).values({ id: "u-suelta", name: "Camila Nuñez", email: "cnunez@empresa.test", hashedPassword: "hash" })
    expect(await stateOf("parecida")).toMatchObject({ state: "posible_cuenta", similarAccount: "Camila Nuñez (cnunez@empresa.test)" })
    expect((await invite("parecida")).invited).toBe(0)
    // Un homónimo existe: con el aviso a la vista, se puede invitar igual.
    expect((await invite("parecida", true)).invited).toBe(1)
  })

  it("al corregir el correo en la ficha, el enlace que salió al anterior deja de servir", async () => {
    await invite("corrige")
    const { updatePerson } = await import("./hr/people")
    await updatePerson(hrActor("paula"), {
      workerId: extraId("corrige"), expectedVersion: 1, personalEmail: "corrige@correo.test", mobile: null, phone: null, address: null,
      commune: null, birthDate: null, nationality: null, seniorityOn: null, priorYears: null, manager: null,
    })
    expect(await invitationsFor(extraId("corrige"))).toEqual([expect.objectContaining({
      email: "corige@correo.test", cancelledAt: expect.any(String), cancelledByUserId: hrUserId("paula"),
    })])
    expect(await stateOf("corrige")).toMatchObject({ state: "lista", email: "corrige@correo.test" })
  })
})
