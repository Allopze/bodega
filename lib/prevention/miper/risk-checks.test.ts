import { describe, expect, it } from "vitest"
import { EPP_ADMINISTRATIVE_WARNING, isModerateHighConsequence, MODERATE_HIGH_CONSEQUENCE_WARNING, riskChecks, riskWarnings } from "./risk-checks"
import type { MiperEntrySnapshot } from "./snapshot"

const entry = { id: "e", classification: "intolerable" } as MiperEntrySnapshot
const issue = (field: string) => ({ scope: "entry" as const, entryId: "e", field, message: `falta ${field}`, severity: "error" as const })

describe("riskChecks", () => {
  it("un ítem por bloque, con los mensajes del validador y el paso al que lleva", () => {
    const checks = riskChecks(entry, [issue("hazard"), issue("dueDate"), issue("programLink")])
    expect(checks.map((check) => [check.key, check.ok])).toEqual([["identificacion", false], ["evaluacion", true], ["controlado", true], ["medidas", false], ["residual", true], ["programa", false]])
    expect(checks[0]!.messages).toEqual(["falta hazard"])
    expect(checks[3]!.step).toBe("medidas")
  })
  it("el vínculo al programa se chequea en un Intolerable y en un Importante no controlado (RIE-03)", () => {
    expect(riskChecks({ ...entry, classification: "important", controlledStatus: "no" }, []).map((check) => check.key)).toContain("programa")
    expect(riskChecks({ ...entry, classification: "intolerable", controlledStatus: "yes" }, []).map((check) => check.key)).toContain("programa")
    expect(riskChecks({ ...entry, classification: "important", controlledStatus: "yes" }, []).map((check) => check.key)).not.toContain("programa")
  })
  it("el vínculo al programa no se chequea en los demás niveles", () => {
    expect(riskChecks({ ...entry, classification: "moderate" }, []).map((check) => check.key)).not.toContain("programa")
  })
})

describe("riskChecks: residual y personas sensibles", () => {
  it("el residual se chequea sólo en Importante e Intolerable; la medida diferenciada, sólo con grupos marcados", () => {
    expect(riskChecks(entry, []).map((check) => check.key)).toContain("residual")
    expect(riskChecks({ ...entry, classification: "moderate" }, []).map((check) => check.key)).not.toContain("residual")
    expect(riskChecks(entry, []).map((check) => check.key)).not.toContain("sensibles")
    expect(riskChecks({ ...entry, sensitiveGroups: ["menores_18"] }, [issue("differentiatedMeasure")]).find((check) => check.key === "sensibles")).toMatchObject({ ok: false, step: "medidas" })
    expect(riskChecks(entry, [issue("residual")]).find((check) => check.key === "residual")).toMatchObject({ ok: false, messages: ["falta residual"] })
  })
})

const control = (hierarchy: "elimination" | "substitution" | "engineering" | "administrative" | "ppe", status = "proposed") => ({ id: hierarchy, hierarchy, description: "x", responsibleUserId: null, responsibleName: null, dueDate: null, status })

describe("riskWarnings", () => {
  it("RIE-04: un Importante o Intolerable controlado sólo con EPP o administrativas avisa", () => {
    const base = { classification: "important" as const, consequence: 4 }
    expect(riskWarnings({ ...base, controls: [control("ppe"), control("administrative")] })).toEqual([{ key: "epp_administrativas", message: EPP_ADMINISTRATIVE_WARNING }])
    expect(riskWarnings({ ...base, classification: "intolerable", controls: [control("ppe")] }).map((w) => w.key)).toEqual(["epp_administrativas"])
  })
  it("una medida de eliminación, sustitución o ingeniería lo quita; una retirada no cuenta; sin medidas no hay aviso de jerarquía", () => {
    const base = { classification: "important" as const, consequence: 4 }
    expect(riskWarnings({ ...base, controls: [control("ppe"), control("engineering")] })).toEqual([])
    expect(riskWarnings({ ...base, controls: [control("ppe"), control("elimination", "retired")] }).map((w) => w.key)).toEqual(["epp_administrativas"])
    expect(riskWarnings({ ...base, controls: [] })).toEqual([])
    expect(riskWarnings({ classification: "moderate", consequence: 2, controls: [control("ppe")] })).toEqual([])
  })
  it("RIE-21: Moderado con consecuencia Alta pide seguimiento; con otra consecuencia, no", () => {
    expect(riskWarnings({ classification: "moderate", consequence: 4, controls: [] })).toEqual([{ key: "moderado_consecuencia_alta", message: MODERATE_HIGH_CONSEQUENCE_WARNING }])
    expect(riskWarnings({ classification: "moderate", consequence: 2, controls: [] })).toEqual([])
    expect(isModerateHighConsequence({ classification: "moderate", consequence: 4 })).toBe(true)
    expect(isModerateHighConsequence({ classification: "important", consequence: 4 })).toBe(false)
  })
})
