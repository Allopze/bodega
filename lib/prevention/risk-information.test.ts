import { describe, expect, it } from "vitest"
import {
  daysBetween,
  deliveryTiming,
  entryTriggerRef,
  miperTriggerRef,
  missingContentBlocks,
  pendingDueMessage,
  pendingStateOf,
  reasonForEntry,
  resolveWorkStart,
  signatureDueOn,
  statusFromSignatures,
} from "./risk-information"
import { actaRequiresWorkerSignature, cargoKeyForPosition, cargoLabel } from "@/lib/sst/cargos"
import { onboardingActivityNumbers } from "@/lib/services/pdtp-adapters/worker-onboarding-connector"

const sig = (role: string, method: string, voidedAt: string | null = null) => ({ role, method, voidedAt })

describe("resolveWorkStart", () => {
  it("prefiere el contrato de Talana (inicio, luego contratación), después el alta, y si no hay nada queda en blanco", () => {
    expect(resolveWorkStart({ talanaStartsOn: "2026-01-05", talanaHiredOn: "2026-01-02", altaOn: "2026-02-01" })).toEqual({ date: "2026-01-05", source: "talana" })
    expect(resolveWorkStart({ talanaStartsOn: null, talanaHiredOn: "2026-01-02", altaOn: "2026-02-01" })).toEqual({ date: "2026-01-02", source: "talana" })
    expect(resolveWorkStart({ altaOn: "2026-02-01" })).toEqual({ date: "2026-02-01", source: "alta" })
    expect(resolveWorkStart({})).toBeNull()
  })
})

describe("deliveryTiming", () => {
  it("el mismo día del inicio cuenta a tiempo; un día después, no; sin datos no se juzga", () => {
    expect(deliveryTiming("2026-12-09", "2026-12-09")).toBe("a_tiempo")
    expect(deliveryTiming("2026-12-08", "2026-12-09")).toBe("a_tiempo")
    expect(deliveryTiming("2026-12-10", "2026-12-09")).toBe("despues_inicio")
    expect(deliveryTiming(null, "2026-12-09")).toBe("sin_dato")
    expect(deliveryTiming("2026-12-09", null)).toBe("sin_dato")
  })
})

describe("estado y firmas", () => {
  it("firmado exige las dos firmas efectivas; «No pudo firmar» o una anulada dejan la firma pendiente", () => {
    expect(statusFromSignatures([sig("trabajador", "pantalla"), sig("informante", "papel")])).toBe("firmado")
    expect(statusFromSignatures([sig("trabajador", "no_pudo_firmar"), sig("informante", "pantalla")])).toBe("firma_pendiente")
    expect(statusFromSignatures([sig("trabajador", "pantalla", "2026-12-09T10:00:00Z"), sig("informante", "pantalla")])).toBe("firma_pendiente")
    expect(statusFromSignatures([sig("trabajador", "pantalla")])).toBe("firma_pendiente")
  })

  it("el plazo interno de la firma pendiente son 3 días desde que se informó", () => {
    expect(signatureDueOn("2026-12-09")).toBe("2026-12-12")
  })

  it("exige marcar los cuatro contenidos", () => {
    expect(missingContentBlocks({ lugar: true, riesgos: true, pts: true, sustancias: true })).toEqual([])
    expect(missingContentBlocks({ lugar: true, riesgos: false, pts: true, sustancias: false })).toEqual(["riesgos", "sustancias"])
  })
})

describe("mensajes y disparadores", () => {
  it("el pendiente dice que vence el día del ingreso, y avisa cuando ya venció", () => {
    expect(pendingDueMessage("2026-12-20", "2026-12-09")).toBe("Pendiente, vence el día del ingreso")
    expect(pendingDueMessage("2026-12-09", "2026-12-09")).toMatch(/vence hoy/)
    expect(pendingDueMessage("2026-12-01", "2026-12-09")).toBe("Vencida desde el 01-12-2026")
  })

  it("la clave de idempotencia distingue ingresos de traslados repetidos y versiones de la MIPER", () => {
    expect(entryTriggerRef("alta", "2026-12-09")).toBe("ingreso:alta")
    expect(entryTriggerRef("traslado", "2026-12-09")).not.toBe(entryTriggerRef("traslado", "2026-12-10"))
    expect(miperTriggerRef("mx-1")).toBe("miper:mx-1")
    expect(reasonForEntry("alta")).toBe("ingreso")
    expect(reasonForEntry("reactivacion")).toBe("reactivacion")
  })

  it("cuenta días corridos", () => {
    expect(daysBetween("2026-12-01", "2026-12-09")).toBe(8)
    expect(daysBetween("2026-12-09", "2026-12-01")).toBe(-8)
  })
})

describe("pendingStateOf (cola «Sin información de riesgos»)", () => {
  const record = (over: Partial<{ id: string; status: string; createdAt: string; voidedAt: string | null }>) => ({
    id: "r", status: "firmado", createdAt: "2026-12-01T10:00:00Z", voidedAt: null, dueOn: null, reason: "ingreso", ...over,
  })
  it("sin registros, o sólo anulados, figura sin registro", () => {
    expect(pendingStateOf([])).toEqual({ kind: "sin_registro" })
    expect(pendingStateOf([record({ status: "anulado", voidedAt: "2026-12-02T00:00:00Z" })])).toEqual({ kind: "sin_registro" })
  })
  it("un registro firmado deja al día; uno pendiente posterior lo reabre", () => {
    expect(pendingStateOf([record({})])).toBeNull()
    expect(pendingStateOf([record({}), record({ id: "r2", status: "pendiente", createdAt: "2026-12-05T10:00:00Z" })])).toMatchObject({ kind: "pendiente" })
    expect(pendingStateOf([record({}), record({ id: "r2", status: "pendiente", createdAt: "2026-11-20T10:00:00Z" })])).toBeNull()
  })
  it("firma pendiente sin ningún firmado figura con firma pendiente", () => {
    expect(pendingStateOf([record({ status: "firma_pendiente" })])).toMatchObject({ kind: "firma_pendiente" })
  })
})

describe("cargos del acta", () => {
  it("muestra el nombre y nunca la clave técnica, incluida la antigua", () => {
    expect(cargoLabel("conductor_ampliroll")).toBe("Conductor Ampliroll")
    expect(cargoLabel("operador_maquinaria")).toBe("Operador Maquinaria Pesada")
    expect(cargoLabel("grua_horquilla")).toBe("Grua horquilla")
  })
  it("propone el cargo del acta a partir del cargo de la persona", () => {
    expect(cargoKeyForPosition("Conductor Camión Ampliroll")).toBe("conductor_ampliroll")
    expect(cargoKeyForPosition("Operador de Maquinaria Pesada")).toBe("operador_maquinaria_pesada")
    expect(cargoKeyForPosition("Mecánico")).toBeNull()
    expect(cargoKeyForPosition(null)).toBeNull()
  })
  it("sólo el acta de trabajador nuevo desde la versión 02, y no la del conductor líder, lleva la firma de la persona", () => {
    expect(actaRequiresWorkerSignature({ definicionCode: "trabajador_nuevo", definicionVersion: "02" })).toBe(true)
    expect(actaRequiresWorkerSignature({ definicionCode: "trabajador_nuevo", definicionVersion: "01" })).toBe(false)
    expect(actaRequiresWorkerSignature({ definicionCode: "trabajador_nuevo", definicionVersion: "1.0" })).toBe(false)
    expect(actaRequiresWorkerSignature({ definicionCode: "trabajador_nuevo", definicionVersion: "02", evaluatorRole: "conductor_lider" })).toBe(false)
    expect(actaRequiresWorkerSignature({ definicionCode: "trabajador_antiguo", definicionVersion: "02" })).toBe(false)
  })
})

describe("el acta ya no acredita la N°15 desde la versión 02", () => {
  const responses = [{ seccionId: "induccion_capacitacion", itemId: "induccion_irl", estado: "cumple" }]
  it("por defecto el ítem «Inducción IRL» conforme sigue acreditando la N°15 (actas anteriores)", () => {
    expect(onboardingActivityNumbers({ responses, resultadoFinal: null })).toEqual([15])
  })
  it("con la versión 02 la N°15 la acredita el registro firmado del art. 15, no el ítem", () => {
    expect(onboardingActivityNumbers({ responses, resultadoFinal: null, inductionItemAccredits: false })).toEqual([])
  })
})
