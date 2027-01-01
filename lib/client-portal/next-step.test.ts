import { describe, expect, it } from "vitest"
import { pendingPortalSteps, portalStepsFor, type PortalPermissions, type PortalReadiness } from "./next-step"

const person = (name: string, status: string) => ({ userId: `u-${name}`, name, status })
const READY: PortalReadiness = {
  isActive: true, contracts: [{ worksiteId: "ws-1" }], equipment: { todos: 3 }, people: [person("Ana", "activa")], lastReport: { title: "Informe" },
}
const NEW: PortalReadiness = { ...READY, equipment: { todos: 0 }, people: [], lastReport: null }
const kinds = (client: PortalReadiness) => pendingPortalSteps(client).map((step) => step.kind)

describe("lo que le falta a un mandante", () => {
  it("va de a uno mientras lo siguiente dependa de lo anterior", () => {
    expect(pendingPortalSteps(NEW)).toEqual([{ kind: "equipos", worksiteId: "ws-1" }])
    expect(kinds({ ...NEW, equipment: { todos: 3 } })).toEqual(["personas"])
    expect(kinds({ ...NEW, equipment: { todos: 3 }, people: [person("Ana", "activa")] })).toEqual(["informe"])
    expect(kinds(READY)).toEqual([])
  })

  it("una invitación vencida no esconde que falta el informe si alguien más entra", () => {
    const people = [person("Ana", "activa"), person("Beto", "vencida")]
    expect(pendingPortalSteps({ ...READY, people, lastReport: null })).toEqual([{ kind: "reenviar", userId: "u-Beto", name: "Beto" }, { kind: "informe" }])
    // Pero si nadie puede entrar, primero eso.
    expect(kinds({ ...READY, people: [person("Beto", "vencida")], lastReport: null })).toEqual(["reenviar"])
  })

  it("quien todavía está a tiempo de crear su contraseña no es un pendiente de Chome", () => {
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
  const NOBODY: PortalPermissions = { contracts: false, assign: false, invite: false, publish: false }
  const turns = (client: PortalReadiness, can: Partial<PortalPermissions>) => portalStepsFor(client, { ...NOBODY, ...can }).map((step) => `${step.kind}: ${step.turn}`)
  const BOTH: PortalReadiness = { ...READY, people: [person("Ana", "activa"), person("Beto", "vencida")], lastReport: null }

  it("cada permiso resuelve sólo lo suyo", () => {
    expect(turns({ ...NEW, contracts: [{ worksiteId: null }] }, { contracts: true })).toEqual(["faena: tuyo"])
    expect(turns(NEW, { contracts: true })).toEqual(["equipos: ajeno"])
    expect(turns(NEW, { assign: true })).toEqual(["equipos: tuyo"])
    expect(turns({ ...NEW, equipment: { todos: 1 } }, { invite: true })).toEqual(["personas: tuyo"])
    expect(turns({ ...NEW, equipment: { todos: 1 } }, { publish: true })).toEqual(["personas: ajeno"])
  })

  it("a lo más uno es de quien mira, aunque pueda con los dos", () => {
    expect(turns(BOTH, { invite: true, publish: true })).toEqual(["reenviar: tuyo", "informe: despues"])
    // El administrador de contrato no reenvía invitaciones, pero sí sube el informe.
    expect(turns(BOTH, { publish: true })).toEqual(["reenviar: ajeno", "informe: tuyo"])
    expect(turns(BOTH, {})).toEqual(["reenviar: ajeno", "informe: ajeno"])
  })
})
