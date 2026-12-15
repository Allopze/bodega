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

const session = (permissions: string[], id = me, worksiteIds: string[] = []) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id, name: "T", email: `${id}@chome.cl`, roles: [], permissions, worksiteIds, primaryWorksiteId: worksiteIds[0] ?? null, avatarColor: null, isActive: true },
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
