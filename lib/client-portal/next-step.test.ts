import { describe, expect, it } from "vitest"
import { pendingPortalSteps, portalStepsFor, type PortalPermissions, type PortalReadiness } from "./next-step"

const person = (name: string, status: string) => ({ userId: `u-${name}`, name, status })
const READY: PortalReadiness = {
  isActive: true, contracts: [{ worksiteId: "ws-1" }], equipment: { todos: 3 }, people: [person("Ana", "activa")], blocks: ["equipos"],
}
const NEW: PortalReadiness = { ...READY, equipment: { todos: 0 }, people: [] }
const kinds = (client: PortalReadiness) => pendingPortalSteps(client).map((step) => step.kind)

describe("lo que le falta a un mandante", () => {
  it("va de a uno: qué ve, con qué equipos y quién entra", () => {
    expect(kinds({ ...NEW, blocks: [] })).toEqual(["definir"])
    expect(pendingPortalSteps(NEW)).toEqual([{ kind: "equipos", worksiteId: "ws-1" }])
    expect(kinds({ ...NEW, equipment: { todos: 3 } })).toEqual(["personas"])
    expect(kinds(READY)).toEqual([])
  })

  it("si lo elegido no sale de los equipos, no le faltan equipos", () => {
    expect(kinds({ ...NEW, blocks: ["accidentes", "dotacion"] })).toEqual(["personas"])
    expect(kinds({ ...NEW, blocks: ["uso"] })).toEqual(["equipos"])
  })

  it("una invitación vencida se reenvía; quien está a tiempo no es un pendiente de Chome", () => {
    expect(pendingPortalSteps({ ...READY, people: [person("Ana", "activa"), person("Beto", "vencida")] })).toEqual([{ kind: "reenviar", userId: "u-Beto", name: "Beto" }])
    expect(kinds({ ...READY, people: [person("Beto", "invitada")] })).toEqual([])
  })

  it("con el portal cerrado o los contratos terminados no hay nada que completar", () => {
    expect(kinds({ ...NEW, isActive: false })).toEqual([])
    expect(kinds({ ...NEW, contracts: [] })).toEqual([])
  })

  it("los equipos se asignan en la primera faena que tenga; sin faena, lo que falta es la faena", () => {
    expect(pendingPortalSteps({ ...NEW, contracts: [{ worksiteId: null }, { worksiteId: "ws-2" }] })).toEqual([{ kind: "equipos", worksiteId: "ws-2" }])
    expect(kinds({ ...NEW, contracts: [{ worksiteId: null }] })).toEqual(["faena"])
  })
})

describe("a quién le toca", () => {
  const NOBODY: PortalPermissions = { contracts: false, assign: false, invite: false, configure: false }
  const turns = (client: PortalReadiness, can: Partial<PortalPermissions>) => portalStepsFor(client, { ...NOBODY, ...can }).map((step) => `${step.kind}: ${step.turn}`)

  it("cada permiso resuelve sólo lo suyo", () => {
    expect(turns({ ...NEW, blocks: [] }, { configure: true })).toEqual(["definir: tuyo"])
    expect(turns({ ...NEW, blocks: [] }, { invite: true })).toEqual(["definir: ajeno"])
    expect(turns({ ...NEW, contracts: [{ worksiteId: null }] }, { contracts: true })).toEqual(["faena: tuyo"])
    expect(turns(NEW, { contracts: true })).toEqual(["equipos: ajeno"])
    expect(turns(NEW, { assign: true })).toEqual(["equipos: tuyo"])
    expect(turns({ ...NEW, equipment: { todos: 1 } }, { invite: true })).toEqual(["personas: tuyo"])
  })
})
