import { afterEach, describe, expect, it, vi } from "vitest"
import type { QueueHolder } from "@/lib/mantencion/queue-owners"

const holders = vi.hoisted(() => [] as QueueHolder[])
/** Titulares por permiso, cuando una prueba necesita que dos permisos los tengan personas distintas. */
const byPermission = vi.hoisted(() => ({ current: null as Record<string, QueueHolder[]> | null }))
vi.mock("@/lib/services/mantencion/queue-holders", () => ({
  loadQueueHolders: vi.fn(async (names: string[]) => new Map(names.map((n) => [n, byPermission.current?.[n] ?? holders]))),
}))

const { resolveWorksiteOwners, NOTICE_OWNER_RULES } = await import("@/lib/services/notification-owners")
const h = (userId: string, o: Partial<QueueHolder> = {}): QueueHolder => ({ userId, responsible: true, isGlobal: false, worksiteIds: [], ...o })

describe("resolveWorksiteOwners", () => {
  it("local primero y el actor se excluye después de resolver", async () => {
    holders.splice(0, holders.length, h("loc", { worksiteIds: ["A"] }), h("glob", { isGlobal: true }))
    expect(await resolveWorksiteOwners("ot_manage", "A")).toEqual(["loc"])
    expect(await resolveWorksiteOwners("ot_manage", "A", { exclude: ["loc"] })).toEqual([])
  })
  it("excludeBeforeLevel saca al solicitante ANTES de elegir nivel: si era el único local, sube al global", async () => {
    holders.splice(0, holders.length, h("sol", { worksiteIds: ["A"] }), h("glob", { isGlobal: true }))
    expect(await resolveWorksiteOwners("permit_approve", "A")).toEqual(["sol"])
    expect(await resolveWorksiteOwners("permit_approve", "A", { exclude: ["sol"] })).toEqual([])
    expect(await resolveWorksiteOwners("permit_approve", "A", { excludeBeforeLevel: ["sol", null] })).toEqual(["glob"])
    holders.splice(0, holders.length, h("sol", { worksiteIds: ["A"] }), h("otro", { worksiteIds: ["A"] }), h("glob", { isGlobal: true }))
    expect(await resolveWorksiteOwners("permit_approve", "A", { excludeBeforeLevel: ["sol"] })).toEqual(["otro"])
    // Sin ningún titular que pueda actuar, cae al administrador, como cualquier faena sin dueño.
    holders.splice(0, holders.length, h("sol", { worksiteIds: ["A"] }), h("adm", { responsible: false, isGlobal: true }))
    expect(await resolveWorksiteOwners("permit_approve", "A", { excludeBeforeLevel: ["sol"] })).toEqual(["adm"])
  })
  it("nominal manda solo al responsable; sin él, cae a la regla", async () => {
    holders.splice(0, holders.length, h("loc", { worksiteIds: ["A"] }))
    expect(await resolveWorksiteOwners("capa_close", "A", { mode: "nominal", nominalUserIds: ["x", null] })).toEqual(["x"])
    expect(await resolveWorksiteOwners("capa_close", "A", { mode: "nominal", nominalUserIds: [null] })).toEqual(["loc"])
  })
  it("las notas de pedido van a quien administra la faena; sin nadie ahí, al global", async () => {
    holders.splice(0, holders.length, h("loc", { worksiteIds: ["A"] }), h("glob", { isGlobal: true }))
    expect(NOTICE_OWNER_RULES.np_manage.direction).toBe("local_first")
    expect(await resolveWorksiteOwners("np_manage", "A")).toEqual(["loc"])
    expect(await resolveWorksiteOwners("np_manage", "B")).toEqual(["glob"])
  })

  // F90: declaraciones, entrevista y DIAT se abren tras el velo de datos reservados: el aviso es de quien tiene el permiso de
  // la tarea Y `view_sensitive`, con el mismo reparto local → global.
  describe("una regla que exige dos permisos (F90)", () => {
    const INVESTIGATE = "prevention:incidents:investigate"
    const SENSITIVE = "prevention:incidents:view_sensitive"
    const split = (investigate: QueueHolder[], sensitive: QueueHolder[]) => { byPermission.current = { [INVESTIGATE]: investigate, [SENSITIVE]: sensitive } }
    afterEach(() => { byPermission.current = null })

    it("las reglas piden los dos permisos", () => {
      expect(NOTICE_OWNER_RULES.incidents_investigate_sensitive).toMatchObject({ permission: INVESTIGATE, requires: [SENSITIVE], direction: "local_first" })
      expect(NOTICE_OWNER_RULES.incidents_notify_sensitive).toMatchObject({ permission: "prevention:incidents:notify", requires: [SENSITIVE], direction: "local_first" })
    })

    it("quien investiga pero no abre datos reservados no recibe el aviso; quien tiene los dos, sí", async () => {
      const prevencionista = h("prev", { worksiteIds: ["A"] })
      const supervisor = h("sup", { worksiteIds: ["A"] })
      split([prevencionista, supervisor], [prevencionista])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A")).toEqual(["prev"])
      // La regla de siempre sigue llegando a los dos: sólo las tareas tras el velo piden ambos permisos.
      expect(await resolveWorksiteOwners("incidents_investigate", "A")).toEqual(["prev", "sup"])
    })

    it("sin nadie con los dos en la faena, escala al global que los tiene", async () => {
      const local = h("loc", { worksiteIds: ["A"] })
      const jefa = h("jefa", { isGlobal: true })
      split([local, jefa], [jefa])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A")).toEqual(["jefa"])
      // Y el local con los dos gana al global, como en cualquier regla «local primero».
      split([local, jefa], [local, jefa])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A")).toEqual(["loc"])
    })

    it("sin nadie más que el administrador, cae a él; el que sólo es administrador por uno de los dos permisos cuenta como tal", async () => {
      const admin = h("adm", { responsible: false, isGlobal: true })
      const investigador = h("inv", { worksiteIds: ["A"] })
      split([admin, investigador], [admin])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A")).toEqual(["adm"])
      // Tiene `investigate` por su rol y `view_sensitive` sólo por «administrador»: no es responsable de la tarea.
      const mixto = h("mix", { worksiteIds: ["A"] })
      split([mixto], [{ ...mixto, responsible: false }])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A")).toEqual(["mix"])
      split([mixto, h("otro", { worksiteIds: ["A"] })], [{ ...mixto, responsible: false }, h("otro", { worksiteIds: ["A"] })])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A")).toEqual(["otro"])
    })

    it("el responsable nombrado que no abre datos reservados no recibe el aviso: va a quien sí puede", async () => {
      const prevencionista = h("prev", { worksiteIds: ["A"] })
      const nombrado = h("nom", { worksiteIds: ["A"] })
      split([prevencionista, nombrado], [prevencionista])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A", { mode: "nominal", nominalUserIds: ["nom"] })).toEqual(["prev"])
      // El nombrado que sí puede recibe él solo.
      split([prevencionista, nombrado], [prevencionista, nombrado])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A", { mode: "nominal", nominalUserIds: ["nom"] })).toEqual(["nom"])
      // También su alcance: tiene los dos permisos pero no trabaja en esa faena.
      const deOtraFaena = h("nom", { worksiteIds: ["B"] })
      split([prevencionista, deOtraFaena], [prevencionista, deOtraFaena])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A", { mode: "nominal", nominalUserIds: ["nom"] })).toEqual(["prev"])
    })

    it("el actor se saca después de resolver: si era el único con los dos, el aviso no sube al global", async () => {
      const actor = h("actor", { worksiteIds: ["A"] })
      split([actor, h("glob", { isGlobal: true })], [actor, h("glob", { isGlobal: true })])
      expect(await resolveWorksiteOwners("incidents_investigate_sensitive", "A", { exclude: ["actor"] })).toEqual([])
    })
  })
})
