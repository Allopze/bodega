import { describe, expect, it } from "vitest"
import { buildOtTabs, otWorkTabs, queueDifferenceNotice } from "./ot-filters"
import type { WorkOrderTab } from "@/lib/services/mantencion/work-orders/query"

const counts: Record<WorkOrderTab, number> = { abiertas: 9, solicitada: 4, asignada: 1, en_ejecucion: 2, trabajo_terminado: 4, recepcionada: 3, cerrada: 30, anulada: 0 }

const signalTabs = (tabs: ReturnType<typeof buildOtTabs>) => tabs.filter((tab) => tab.countTone === "signal").map((tab) => tab.value)

/** SIM-OT-1: el naranja va en las pestañas donde le toca actuar a quien mira, no fijo en «Por asignar». */
describe("pestañas de trabajo por permiso", () => {
  it("cada permiso de OT trae su etapa: asignar, ingresar y trabajar, recibir, conformidad", () => {
    expect(otWorkTabs(["mant:ot:manage"])).toEqual(["solicitada"])
    expect(otWorkTabs(["mant:ot:execute"])).toEqual(["asignada", "en_ejecucion"])
    expect(otWorkTabs(["mant:ot:receive", "mant:ot:conform"])).toEqual(["trabajo_terminado", "recepcionada"])
  })

  it("un rol de sólo lectura no tiene pestañas de trabajo y no ve naranja", () => {
    const work = otWorkTabs(["mant:ot:view_all", "mant:ot:view_worksite", "mant:export"])
    expect(work).toEqual([])
    expect(signalTabs(buildOtTabs(counts, { work }))).toEqual([])
  })

  it("el naranja va sólo en las pestañas de trabajo: la administradora de contrato lo ve en «Por recibir» y «Por conformidad», no en «Por asignar»", () => {
    const work = otWorkTabs(["mant:ot:view_all", "mant:ot:receive", "mant:ot:conform"])
    expect(signalTabs(buildOtTabs(counts, { work }))).toEqual(["trabajo_terminado", "recepcionada"])
  })

  it("el mecánico lo ve en «Asignadas» y «En taller»", () => {
    expect(signalTabs(buildOtTabs(counts, { hide: ["solicitada"], work: otWorkTabs(["mant:ot:execute"]) }))).toEqual(["asignada", "en_ejecucion"])
  })

  it("la jefatura o el supervisor que también ejecutan no ven naranja en «Asignadas» ni «En taller»: ahí cuentan las OT de cada mecánico", () => {
    expect(otWorkTabs(["mant:ot:manage", "mant:ot:execute", "mant:ot:receive"])).toEqual(["solicitada", "trabajo_terminado"])
    expect(otWorkTabs(["mant:ot:view_worksite", "mant:ot:execute"])).toEqual([])
    expect(otWorkTabs(["mant:ot:view_all", "mant:ot:execute", "mant:ot:conform"])).toEqual(["recepcionada"])
  })

  it("sin `work` ninguna pestaña va en naranja", () => {
    expect(signalTabs(buildOtTabs(counts))).toEqual([])
  })
})

describe("queueDifferenceNotice", () => {
  it("dice cuántas le tocan de las que suman las pestañas, con el verbo concordado", () => {
    expect(queueDifferenceNotice(6, 11)).toBe("Te tocan 6 de 11: el resto es de faenas con su propio responsable.")
    expect(queueDifferenceNotice(1, 4)).toBe("Te toca 1 de 4: el resto es de faenas con su propio responsable.")
  })

  it("no dice nada si coinciden o no hay pestañas con filas", () => {
    expect(queueDifferenceNotice(5, 5)).toBeNull()
    expect(queueDifferenceNotice(0, 0)).toBeNull()
  })
})
