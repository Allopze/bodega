/**
 * PV-3 (F1): la cola de Mis pendientes trae los pasos pendientes del RE-20, una fila por paso (D7) y sólo para
 * quien puede darlo. La paridad con `re20ApplicableTaskIds` se prueba contra la misma función que usa el expediente.
 *
 * PGlite propio: los fixtures compartidos tienen asserts sobre totales globales de la cola.
 */
import { PGlite } from "@electric-sql/pglite"
import { drizzle } from "drizzle-orm/pglite"
import { migratePGlite } from "@/lib/testing/pglite-migrate"
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest"
import path from "node:path"
import { eq } from "drizzle-orm"
import type { Session } from "next-auth"
import * as schema from "@/db/schema"
import type { DB } from "@/db"
import { INCIDENT_EVENT_LABELS, re20ApplicableTaskIds } from "@/lib/prevention/incidents"

const pg = new PGlite()
const inMemoryDb = drizzle(pg, { schema }) as unknown as DB
const testGlobal = globalThis as typeof globalThis & { __db?: DB }
testGlobal.__db = inMemoryDb
vi.mock("@/db", () => ({ get db() { return testGlobal.__db } }))

const migrationsFolder = path.resolve(process.cwd(), "db/migrations")

import { getOperationalWorkQueue } from "@/lib/services/operational-work-queue"

const now = "2026-12-13T12:00:00.000Z"
const me = "user-inc-me"
const other = "user-inc-other"
const EVENT_TYPES = Object.keys(INCIDENT_EVENT_LABELS)
const ALL_TASKS = ["notify", "preliminary_report", "witness_statements", "injured_interview", "definitive_report", "quality_review", "diat",
  "diffusion", "post_accident_meeting", "accident_followup", "effectiveness_verification"]

const session = (permissions: string[], id = me, worksiteIds: string[] = [], roles: string[] = []) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id, name: "T", email: `${id}@chome.cl`, roles, permissions, worksiteIds, primaryWorksiteId: worksiteIds[0] ?? null, avatarColor: null, isActive: true },
}) as Session

const tasks = (pending: string[]) => ALL_TASKS.filter((id) => !pending.includes(id)).map((id) => ({
  id, sheet: "PASO A PASO", label: id, status: "completed", completedAt: now,
}))

let seq = 0
async function addIncident(opts: {
  worksiteId: string; eventType?: string; serious?: boolean; status?: string
  pendingTasks?: string[]; workspaceUpdatedBy?: string; team?: string[]
}) {
  const id = `inc-${++seq}`
  await inMemoryDb.insert(schema.preventionIncidents).values({
    id, code: `EV-${id}`, clientSubmissionId: `sub-${id}`, worksiteId: opts.worksiteId, companyName: "Chome",
    eventType: opts.eventType ?? "work_accident", status: opts.status ?? "under_investigation",
    occurredAt: now, knownAt: now, location: "Patio", initialNarrative: "Relato", reportedByUserId: me,
    isFatalOrSerious: opts.serious ?? false, createdAt: now, updatedAt: now,
  })
  if (opts.pendingTasks) {
    await inMemoryDb.insert(schema.preventionIncidentRe20Workspaces).values({
      id: `ws-${id}`, incidentId: id, data: { tasks: tasks(opts.pendingTasks), team: (opts.team ?? []).map((userId) => ({ userId })) },
      createdByUserId: me, updatedByUserId: opts.workspaceUpdatedBy ?? me, createdAt: now, updatedAt: now,
    })
  }
  return id
}

async function rows(s: Session, worksiteId?: string) {
  const result = await getOperationalWorkQueue(s, { module: "incidentes", view: "team", limit: 100, worksiteId })
  return result.items.map((i) => `${i.sourceType}:${i.sourceId}:${i.actionKey}`)
}

describe("cola operacional — fuente «incidentes» (PV-3)", () => {
  const worksiteIds = ["ws-inc-a", "ws-inc-b"]

  beforeAll(async () => {
    await migratePGlite(pg, migrationsFolder)
    await pg.exec("set time zone 'UTC'")
    await inMemoryDb.insert(schema.worksites).values([
      ...worksiteIds, ...ALL_TASKS.map((t) => `ws-task-${t}`),
    ].map((id) => ({ id, name: id, code: id.toUpperCase(), isActive: true, createdAt: now, updatedAt: now })))
    await inMemoryDb.insert(schema.users).values([me, other].map((id) => ({
      id, name: id, email: `${id}@chome.cl`, hashedPassword: "h", isActive: true, createdAt: now, updatedAt: now,
    })))
  })
  afterAll(async () => { await pg.close() })

  it("cada tarea pendiente genera su fila sólo en los tipos de evento donde aplica (paridad con re20ApplicableTaskIds)", async () => {
    const action: Record<string, string> = {
      notify: "preliminar", preliminary_report: "preliminar", witness_statements: "declaraciones", injured_interview: "declaraciones",
      definitive_report: "investigacion", accident_followup: "seguimiento", effectiveness_verification: "seguimiento",
      post_accident_meeting: "reunion",
    }
    const perms = ["prevention:incidents:investigate", "prevention:incidents:view_sensitive", "prevention:cphs:manage"]
    const all = ["ws-inc-a", ...ALL_TASKS.map((t) => `ws-task-${t}`)]
    for (const taskId of Object.keys(action)) {
      const wsId = `ws-task-${taskId}`
      const expected: string[] = []
      for (const eventType of EVENT_TYPES) for (const serious of [false, true]) {
        const id = await addIncident({ worksiteId: wsId, eventType, serious, pendingTasks: [taskId] })
        // «Aplica» manda; investigación y seguimiento esperan al informe previo, que aquí sí está completo
        // salvo cuando la tarea pendiente es el propio preliminar.
        if (re20ApplicableTaskIds(eventType, { isFatalOrSerious: serious }).includes(taskId)) expected.push(`incident:${id}:${action[taskId]}`)
      }
      expect((await rows(session(perms, me, all), wsId)).sort(), taskId).toEqual(expected.sort())
    }
  })

  it("una tarea sin expediente guardado cuenta como pendiente; la investigación espera al preliminar", async () => {
    const id = await addIncident({ worksiteId: "ws-inc-a", eventType: "material_damage" })
    const result = await rows(session(["prevention:incidents:investigate", "prevention:incidents:view_sensitive"], me, ["ws-inc-a"]), "ws-inc-a")
    expect(result).toContain(`incident:${id}:preliminar`)
    expect(result).toContain(`incident:${id}:declaraciones`)
    expect(result).not.toContain(`incident:${id}:investigacion`)
    expect(result).not.toContain(`incident:${id}:seguimiento`)
  })

  it("el triage es de quien clasifica, y un evento cerrado no deja nada", async () => {
    const nuevo = await addIncident({ worksiteId: "ws-inc-b", status: "reported" })
    const cerrado = await addIncident({ worksiteId: "ws-inc-b", status: "closed" })
    expect(await rows(session(["prevention:incidents:triage"], me, ["ws-inc-b"]), "ws-inc-b")).toEqual([`incident:${nuevo}:triage`])
    expect(await rows(session(["prevention:incidents:view"], me, ["ws-inc-b"]), "ws-inc-b")).toEqual([])
    expect((await rows(session(["prevention:incidents:investigate"], me, ["ws-inc-b"]), "ws-inc-b")).join()).not.toContain(cerrado)
  })

  it("el paso de otra faena no llega a quien no la tiene", async () => {
    const id = await addIncident({ worksiteId: "ws-inc-b", status: "reported" })
    expect(await rows(session(["prevention:incidents:triage"], me, ["ws-inc-a"]))).not.toContain(`incident:${id}:triage`)
  })

  it("calidad: sólo con el informe definitivo hecho y nunca a quien investigó o modificó el expediente", async () => {
    const id = await addIncident({ worksiteId: "ws-inc-a", pendingTasks: ["quality_review"], workspaceUpdatedBy: other, team: [other] })
    const reviewer = (userId: string) => session(["prevention:incidents:review_quality"], userId, ["ws-inc-a"])
    expect(await rows(reviewer(me), "ws-inc-a")).toContain(`incident:${id}:calidad`)
    expect(await rows(reviewer(other), "ws-inc-a")).not.toContain(`incident:${id}:calidad`)
    // Sin informe definitivo no hay nada que revisar.
    const temprano = await addIncident({ worksiteId: "ws-inc-a", pendingTasks: ["definitive_report", "quality_review"] })
    expect(await rows(reviewer(me), "ws-inc-a")).not.toContain(`incident:${temprano}:calidad`)
  })

  it("difusión: la marcada se confirma por OTRA persona; la preparación sólo sigue a una revisión aprobada", async () => {
    const id = await addIncident({ worksiteId: "ws-inc-a", pendingTasks: ["diffusion"] })
    await inMemoryDb.insert(schema.preventionIncidentShiftDiffusions).values({
      id: "dif-1", incidentId: id, kind: "shift", summary: "Charla", status: "pending_confirmation", markedByUserId: other, markedAt: now, createdAt: now,
    })
    const confirm = (userId: string) => session(["prevention:incidents:diffuse"], userId, ["ws-inc-a"])
    expect(await rows(confirm(me), "ws-inc-a")).toContain("incident_diffusion:dif-1:diffuse")
    expect(await rows(confirm(other), "ws-inc-a")).not.toContain("incident_diffusion:dif-1:diffuse")

    const aprobado = await addIncident({ worksiteId: "ws-inc-a", pendingTasks: ["diffusion"] })
    expect(await rows(session(["prevention:incidents:investigate"], me, ["ws-inc-a"]), "ws-inc-a")).not.toContain(`incident:${aprobado}:difusion`)
    await inMemoryDb.insert(schema.preventionIncidentRe20QualityReviews).values({
      id: "rev-1", incidentId: aprobado, workspaceVersion: 1, criteria: [], decision: "approved", reviewerUserId: other, reviewedAt: now,
    })
    expect(await rows(session(["prevention:incidents:investigate"], me, ["ws-inc-a"]), "ws-inc-a")).toContain(`incident:${aprobado}:difusion`)
  })

  it("D17: difusión y seguimiento se registran DESPUÉS del cierre: el incidente cerrado los sigue ofreciendo, y sin pendientes no aparece", async () => {
    const reviewApproved = (incidentId: string) => inMemoryDb.insert(schema.preventionIncidentRe20QualityReviews).values({
      id: `rev-${incidentId}`, incidentId, workspaceVersion: 1, criteria: [], decision: "approved", reviewerUserId: other, reviewedAt: now,
    })
    const cerradoConPendientes = await addIncident({ worksiteId: "ws-inc-a", status: "closed", pendingTasks: ["diffusion", "accident_followup", "post_accident_meeting"] })
    await reviewApproved(cerradoConPendientes)
    const cerradoMarcado = await addIncident({ worksiteId: "ws-inc-a", status: "closed", pendingTasks: ["diffusion"] })
    await inMemoryDb.insert(schema.preventionIncidentShiftDiffusions).values({
      id: "dif-cerrado", incidentId: cerradoMarcado, kind: "shift", summary: "Charla", status: "pending_confirmation", markedByUserId: other, markedAt: now, createdAt: now,
    })
    const cerradoLimpio = await addIncident({ worksiteId: "ws-inc-a", status: "closed", pendingTasks: [] })

    const worker = await rows(session(["prevention:incidents:investigate"], me, ["ws-inc-a"]), "ws-inc-a")
    expect(worker).toContain(`incident:${cerradoConPendientes}:difusion`)
    expect(worker).toContain(`incident:${cerradoConPendientes}:seguimiento`)
    // Las demás etapas siguen excluyendo al incidente cerrado.
    expect(worker).not.toContain(`incident:${cerradoConPendientes}:preliminar`)
    expect(worker.filter((r) => r.includes(cerradoLimpio))).toEqual([])
    const diffuser = await rows(session(["prevention:incidents:diffuse"], me, ["ws-inc-a"]), "ws-inc-a")
    expect(diffuser).toContain("incident_diffusion:dif-cerrado:diffuse")
    expect(diffuser.filter((r) => r.includes(cerradoLimpio))).toEqual([])
    const meeting = await rows(session(["prevention:cphs:manage"], me, ["ws-inc-a"]), "ws-inc-a")
    expect(meeting.filter((r) => r.includes(cerradoConPendientes))).toEqual([])
  })

  // F90: declaraciones, entrevista y DIAT/DIEP se abren tras el velo de datos reservados. Quien investiga o registra avisos
  // sin poder abrirlos no recibe la fila (abriría «Tu perfil no tiene acceso a datos reservados»); el resto de sus pasos, sí.
  const ownWorksite = (id: string) => inMemoryDb.insert(schema.worksites).values({ id, name: id, code: id.toUpperCase(), isActive: true, createdAt: now, updatedAt: now })

  // F106: el rol del comité trae `investigate` de fábrica; su parte es la reunión y el seguimiento (etapa 7), no el preliminar
  // ni la investigación. «Sólo del comité» sale de los permisos reales (`committeeOnlyUserSql`): quien además investiga por otro
  // rol (`jefe_terreno`, `supervisor_terreno`), por un permiso directo, o clasifica o revisa la calidad, conserva sus filas.
  describe("F106: quien es sólo del comité no recibe el preliminar ni la investigación", () => {
    const INVESTIGATE = "prevention:incidents:investigate"
    const GRANTS: Record<string, string[]> = {
      cphs: [INVESTIGATE, "prevention:cphs:manage"],
      supervisor_terreno: [INVESTIGATE],
      jefe_terreno: [INVESTIGATE],
      con_triage: ["prevention:incidents:triage"],
    }
    // usuario → roles en la base y permiso directo opcional
    const PEOPLE: Record<string, { roles: string[]; direct?: string }> = {
      "u-f106-solo": { roles: ["cphs"] },
      "u-f106-supervisor": { roles: ["cphs", "supervisor_terreno"] },
      "u-f106-jefe": { roles: ["cphs", "jefe_terreno"] },
      "u-f106-triage": { roles: ["cphs", "con_triage"] },
      "u-f106-directo": { roles: ["cphs"], direct: INVESTIGATE },
      "u-f106-calidad": { roles: ["cphs"], direct: "prevention:incidents:review_quality" },
    }

    async function seedPeople() {
      const permissionNames = [...new Set([...Object.values(GRANTS).flat(), ...Object.values(PEOPLE).flatMap((person) => person.direct ?? [])])]
      await inMemoryDb.insert(schema.permissions).values(permissionNames.map((name, index) => ({ id: `perm-f106-${index}`, name, module: "prevention" }))).onConflictDoNothing()
      const permissionId = new Map((await inMemoryDb.select({ id: schema.permissions.id, name: schema.permissions.name }).from(schema.permissions)).map((row) => [row.name, row.id]))
      await inMemoryDb.insert(schema.roles).values(Object.keys(GRANTS).map((name) => ({ id: `role-f106-${name}`, name, label: name }))).onConflictDoNothing()
      const roleId = new Map((await inMemoryDb.select({ id: schema.roles.id, name: schema.roles.name }).from(schema.roles)).map((row) => [row.name, row.id]))
      for (const name of Object.keys(GRANTS)) await inMemoryDb.delete(schema.rolePermissions).where(eq(schema.rolePermissions.roleId, roleId.get(name)!))
      await inMemoryDb.insert(schema.rolePermissions).values(Object.entries(GRANTS).flatMap(([name, grants]) => grants.map((permission) => ({ roleId: roleId.get(name)!, permissionId: permissionId.get(permission)! }))))
      await inMemoryDb.insert(schema.users).values(Object.keys(PEOPLE).map((id) => ({ id, name: id, email: `${id}@chome.cl`, hashedPassword: "h", isActive: true, createdAt: now, updatedAt: now })))
      await inMemoryDb.insert(schema.userRoles).values(Object.entries(PEOPLE).flatMap(([userId, person]) => person.roles.map((role) => ({ userId, roleId: roleId.get(role)! }))))
      await inMemoryDb.insert(schema.userPermissions).values(Object.entries(PEOPLE).flatMap(([userId, person]) => person.direct ? [{ userId, permissionId: permissionId.get(person.direct)! }] : []))
    }

    // La sesión es la que armaría el login con esos roles y permisos.
    const sessionOf = (userId: string) => {
      const person = PEOPLE[userId]!
      const permissions = new Set(person.roles.flatMap((role) => GRANTS[role] ?? []))
      if (person.direct) permissions.add(person.direct)
      return session([...permissions], userId, ["ws-f106"], person.roles)
    }

    it("sólo cphs no los recibe, pero sí su reunión y su seguimiento; con otro rol que investiga, un permiso directo, triage o calidad conserva todo", async () => {
      await ownWorksite("ws-f106")
      await seedPeople()
      const preliminar = await addIncident({ worksiteId: "ws-f106", pendingTasks: ["preliminary_report"] })
      const investigacion = await addIncident({ worksiteId: "ws-f106", pendingTasks: ["definitive_report"] })
      const delComite = await addIncident({ worksiteId: "ws-f106", pendingTasks: ["post_accident_meeting", "accident_followup"] })
      const rowsOf = (userId: string) => rows(sessionOf(userId), "ws-f106")

      const solo = await rowsOf("u-f106-solo")
      expect(solo).not.toContain(`incident:${preliminar}:preliminar`)
      expect(solo).not.toContain(`incident:${investigacion}:investigacion`)
      // Su parte sigue en la cola.
      expect(solo).toContain(`incident:${delComite}:reunion`)
      expect(solo).toContain(`incident:${delComite}:seguimiento`)

      for (const userId of ["u-f106-supervisor", "u-f106-jefe", "u-f106-directo", "u-f106-triage", "u-f106-calidad"]) {
        const equipo = await rowsOf(userId)
        expect(equipo, userId).toContain(`incident:${preliminar}:preliminar`)
        expect(equipo, userId).toContain(`incident:${investigacion}:investigacion`)
        expect(equipo, userId).toContain(`incident:${delComite}:seguimiento`)
      }
    })

    it("quien no es del comité, con los mismos permisos, conserva el preliminar y la investigación", async () => {
      await ownWorksite("ws-f106-equipo")
      const preliminar = await addIncident({ worksiteId: "ws-f106-equipo", pendingTasks: ["preliminary_report"] })
      const investigacion = await addIncident({ worksiteId: "ws-f106-equipo", pendingTasks: ["definitive_report"] })
      for (const roles of [[], ["prevencionista"]]) {
        const equipo = await rows(session([INVESTIGATE, "prevention:cphs:manage"], me, ["ws-f106-equipo"], roles), "ws-f106-equipo")
        expect(equipo, roles.join()).toContain(`incident:${preliminar}:preliminar`)
        expect(equipo, roles.join()).toContain(`incident:${investigacion}:investigacion`)
      }
    })
  })

  it("F90: las declaraciones y la entrevista sólo llegan a quien investiga Y abre datos reservados", async () => {
    await ownWorksite("ws-f90-decl")
    const id = await addIncident({ worksiteId: "ws-f90-decl", pendingTasks: ["witness_statements", "injured_interview", "preliminary_report"] })
    const investiga = session(["prevention:incidents:investigate"], me, ["ws-f90-decl"])
    const investigaYAbre = session(["prevention:incidents:investigate", "prevention:incidents:view_sensitive"], me, ["ws-f90-decl"])
    const soloAbre = session(["prevention:incidents:view_sensitive"], me, ["ws-f90-decl"])
    expect(await rows(investigaYAbre, "ws-f90-decl")).toContain(`incident:${id}:declaraciones`)
    const sinReservados = await rows(investiga, "ws-f90-decl")
    expect(sinReservados).not.toContain(`incident:${id}:declaraciones`)
    // Lo que no está tras el velo sigue llegándole: el preliminar es suyo.
    expect(sinReservados).toContain(`incident:${id}:preliminar`)
    expect(await rows(soloAbre, "ws-f90-decl")).toEqual([])
  })

  it("F90: la DIAT y la DIEP sólo llegan a quien registra avisos Y abre datos reservados; DT y SEREMI, a quien registra avisos", async () => {
    await ownWorksite("ws-f90-lanes")
    const id = await addIncident({ worksiteId: "ws-f90-lanes", pendingTasks: [] })
    await inMemoryDb.insert(schema.preventionIncidentNotifications).values([
      { id: "lane90-diat", incidentId: id, notificationType: "diat", status: "pending", createdAt: now, updatedAt: now },
      { id: "lane90-diep", incidentId: id, notificationType: "diep", status: "overdue", createdAt: now, updatedAt: now },
      { id: "lane90-dt", incidentId: id, notificationType: "fatal_dt", status: "pending", createdAt: now, updatedAt: now },
      { id: "lane90-seremi", incidentId: id, notificationType: "fatal_seremi", status: "pending", createdAt: now, updatedAt: now },
    ])
    const lanes = async (permissions: string[]) => (await rows(session(permissions, me, ["ws-f90-lanes"]), "ws-f90-lanes"))
      .filter((row) => row.includes("lane90-")).sort()
    expect(await lanes(["prevention:incidents:notify"])).toEqual(["incident_notice:lane90-dt:notify", "incident_notice:lane90-seremi:notify"])
    expect(await lanes(["prevention:incidents:notify", "prevention:incidents:view_sensitive"])).toEqual([
      "incident_notice:lane90-diat:notify", "incident_notice:lane90-diep:notify", "incident_notice:lane90-dt:notify", "incident_notice:lane90-seremi:notify",
    ])
    expect(await lanes(["prevention:incidents:view_sensitive"])).toEqual([])
  })

  // F91: la fila lleva el vencimiento que muestra el expediente (`calculateRe20Deadlines`), en día de Chile.
  describe("F91: las filas llevan su fecha de vencimiento", () => {
    const AT_20_30_CHILE = "2026-12-13T23:30:00.000Z" // 20:30 en Chile (UTC-3): +3 h cruza la medianoche de UTC, no la de Chile
    const dueOf = async (s: Session, worksiteId: string, key: string) => {
      const result = await getOperationalWorkQueue(s, { module: "incidentes", view: "team", limit: 100, worksiteId })
      return result.items.find((item) => `${item.sourceType}:${item.sourceId}:${item.actionKey}` === key)?.sourceDueAt
    }
    const seed = async (suffix: string, tasksData: unknown[], opts: { occurredAt?: string; knownAt?: string; policy?: Record<string, number> } = {}) => {
      const worksiteId = `ws-due-${suffix}`
      await inMemoryDb.insert(schema.worksites).values({ id: worksiteId, name: worksiteId, code: worksiteId.toUpperCase(), isActive: true, createdAt: now, updatedAt: now })
      const id = `inc-due-${suffix}`
      await inMemoryDb.insert(schema.preventionIncidents).values({
        id, code: `EV-${id}`, clientSubmissionId: `sub-${id}`, worksiteId, companyName: "Chome", eventType: "work_accident", status: "under_investigation",
        occurredAt: opts.occurredAt ?? AT_20_30_CHILE, knownAt: opts.knownAt ?? opts.occurredAt ?? AT_20_30_CHILE, location: "Patio", initialNarrative: "Relato",
        reportedByUserId: me, isFatalOrSerious: false, createdAt: now, updatedAt: now,
      })
      await inMemoryDb.insert(schema.preventionIncidentRe20Workspaces).values({
        // Lo modificó otra persona: quien revisa la calidad no puede ser quien tocó el expediente.
        id: `ws-${id}`, incidentId: id, data: { tasks: tasksData }, createdByUserId: other, updatedByUserId: other, createdAt: now, updatedAt: now,
        ...(opts.policy ? { policySnapshot: opts.policy } : {}),
      })
      return { id, worksiteId }
    }
    const done = (id: string, completedAt: string) => ({ id, sheet: "PASO A PASO", label: id, status: "completed", completedAt })
    const full = ["prevention:incidents:investigate", "prevention:incidents:view_sensitive"]

    it("el informe preliminar vence 3 h después del evento: el día de Chile, no el de UTC", async () => {
      const { id, worksiteId } = await seed("pre", [])
      // 23:30 UTC + 3 h = 02:30 UTC del 14, que en Chile aún es el 13 (23:30).
      expect(await dueOf(session(full, me, [worksiteId]), worksiteId, `incident:${id}:preliminar`)).toBe("2026-12-13")
    })

    it("con la política con la que se abrió el expediente: 3 h cuentan distinto de 5", async () => {
      const { id, worksiteId } = await seed("pol", [], { policy: { preliminaryHours: 5, witnessStatementsHours: 5, injuredInterviewHours: 24, definitiveHours: 72, diffusionHours: 24, followupDays: 14 } })
      // 23:30 UTC + 5 h = 04:30 UTC del 14 = 01:30 del 14 en Chile.
      expect(await dueOf(session(full, me, [worksiteId]), worksiteId, `incident:${id}:preliminar`)).toBe("2026-12-14")
    })

    it("sin expediente guardado cuenta la política vigente (o la de fábrica si no hay)", async () => {
      const worksiteId = "ws-due-nows"
      await inMemoryDb.insert(schema.worksites).values({ id: worksiteId, name: worksiteId, code: "WSDUENOWS", isActive: true, createdAt: now, updatedAt: now })
      const id = await addIncident({ worksiteId })
      await inMemoryDb.update(schema.preventionIncidents).set({ occurredAt: AT_20_30_CHILE, knownAt: AT_20_30_CHILE }).where(eq(schema.preventionIncidents.id, id))
      const viewer = session(full, me, [worksiteId])
      // De fábrica: 3 h → 23:30 del 13 en Chile.
      expect(await dueOf(viewer, worksiteId, `incident:${id}:preliminar`)).toBe("2026-12-13")
      await inMemoryDb.insert(schema.preventionIncidentRe20Policy).values({ id: "default", version: 2, policy: { preliminaryHours: 6 }, updatedByUserId: me, updatedAt: now })
      try {
        // Vigente: 6 h → 02:30 del 14 en Chile; lo que la política no trae queda de fábrica.
        expect(await dueOf(viewer, worksiteId, `incident:${id}:preliminar`)).toBe("2026-12-14")
        expect(await dueOf(viewer, worksiteId, `incident:${id}:declaraciones`)).toBe("2026-12-14")
      } finally {
        await inMemoryDb.delete(schema.preventionIncidentRe20Policy)
      }
    })

    it("las declaraciones cuentan desde el evento (5 h) y, hechas las de testigos, la entrevista desde el preliminar (24 h)", async () => {
      const witnesses = await seed("decl-a", [])
      expect(await dueOf(session(full, me, [witnesses.worksiteId]), witnesses.worksiteId, `incident:${witnesses.id}:declaraciones`)).toBe("2026-12-14")
      const interview = await seed("decl-b", [done("preliminary_report", "2026-12-14T10:00:00.000Z"), done("witness_statements", "2026-12-14T11:00:00.000Z")])
      // preliminar 10:00 UTC del 14 + 24 h = 10:00 UTC del 15 = 07:00 del 15 en Chile.
      expect(await dueOf(session(full, me, [interview.worksiteId]), interview.worksiteId, `incident:${interview.id}:declaraciones`)).toBe("2026-12-15")
      // Con las de testigos hechas y sin preliminar no hay desde dónde contar: sin fecha, como el expediente.
      const sinPreliminar = await seed("decl-c", [done("witness_statements", "2026-12-14T11:00:00.000Z")])
      expect(await dueOf(session(full, me, [sinPreliminar.worksiteId]), sinPreliminar.worksiteId, `incident:${sinPreliminar.id}:declaraciones`)).toBeNull()
    })

    it("la investigación cuenta 72 h desde el preliminar y la difusión 24 h desde la última aprobación de calidad", async () => {
      const inv = await seed("inv", [done("preliminary_report", "2026-12-14T10:00:00.000Z")])
      expect(await dueOf(session(full, me, [inv.worksiteId]), inv.worksiteId, `incident:${inv.id}:investigacion`)).toBe("2026-12-17")
      const dif = await seed("dif", [done("preliminary_report", "2026-12-14T10:00:00.000Z"), done("definitive_report", "2026-12-14T12:00:00.000Z"), done("quality_review", "2026-12-14T13:00:00.000Z")])
      await inMemoryDb.insert(schema.preventionIncidentRe20QualityReviews).values([
        { id: "rev-due-1", incidentId: dif.id, workspaceVersion: 1, criteria: [], decision: "approved", reviewerUserId: other, reviewedAt: "2026-12-14T08:00:00.000Z" },
        { id: "rev-due-2", incidentId: dif.id, workspaceVersion: 2, criteria: [], decision: "approved_with_observations", reviewerUserId: other, reviewedAt: "2026-12-15T22:00:00.000Z" },
      ])
      // La última aprobación (22:00 UTC del 15 = 19:00 en Chile) + 24 h = día 16 en Chile.
      expect(await dueOf(session(full, me, [dif.worksiteId]), dif.worksiteId, `incident:${dif.id}:difusion`)).toBe("2026-12-16")
    })

    it("la DIAT y la DIEP llevan su plazo legal (el del carril) como día de Chile, y DT/SEREMI no tienen plazo", async () => {
      const { id, worksiteId } = await seed("lane", [])
      await inMemoryDb.insert(schema.preventionIncidentNotifications).values([
        // 21:30 en Chile del 14 = 00:30 UTC del 15: el día de UTC es el siguiente.
        { id: "lane-due-diat", incidentId: id, notificationType: "diat", status: "pending", deadlineAt: "2026-12-15T00:30:00.000Z", createdAt: now, updatedAt: now },
        { id: "lane-due-dt", incidentId: id, notificationType: "fatal_dt", status: "pending", deadlineAt: null, createdAt: now, updatedAt: now },
      ])
      const s = session([...full, "prevention:incidents:notify"], me, [worksiteId])
      expect(await dueOf(s, worksiteId, "incident_notice:lane-due-diat:notify")).toBe("2026-12-14")
      expect(await dueOf(s, worksiteId, "incident_notice:lane-due-dt:notify")).toBeNull()
    })

    it("la calidad y el seguimiento no tienen plazo de política: siguen sin fecha", async () => {
      const { id, worksiteId } = await seed("sin", [done("preliminary_report", "2026-12-14T10:00:00.000Z"), done("definitive_report", "2026-12-14T12:00:00.000Z")])
      const s = session(["prevention:incidents:investigate", "prevention:incidents:review_quality"], me, [worksiteId])
      expect(await dueOf(s, worksiteId, `incident:${id}:calidad`)).toBeNull()
      expect(await dueOf(s, worksiteId, `incident:${id}:seguimiento`)).toBeNull()
    })
  })

  it("los carriles legales pendientes llegan a quien registra avisos, salvo la autorización de reinicio", async () => {
    const id = await addIncident({ worksiteId: "ws-inc-b", pendingTasks: [] })
    await inMemoryDb.insert(schema.preventionIncidentNotifications).values([
      { id: "lane-diat", incidentId: id, notificationType: "diat", status: "pending", createdAt: now, updatedAt: now },
      { id: "lane-sent", incidentId: id, notificationType: "diep", status: "sent", createdAt: now, updatedAt: now },
      { id: "lane-restart", incidentId: id, notificationType: "restart_authorization", status: "pending", createdAt: now, updatedAt: now },
    ])
    // La DIAT se prepara tras el velo de datos reservados: además de registrar avisos, quien la recibe los abre (F90).
    const registra = ["prevention:incidents:notify", "prevention:incidents:view_sensitive"]
    expect(await rows(session(registra, me, ["ws-inc-b"]), "ws-inc-b")).toContain("incident_notice:lane-diat:notify")
    const result = await rows(session(registra, me, ["ws-inc-b"]), "ws-inc-b")
    expect(result.filter((r) => r.startsWith("incident_notice"))).toEqual(["incident_notice:lane-diat:notify"])
    expect(await rows(session(["prevention:incidents:view"], me, ["ws-inc-b"]), "ws-inc-b")).toEqual([])
  })
})
