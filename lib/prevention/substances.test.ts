import { describe, expect, it } from "vitest"
import {
  SLUDGE_AUTHORIZATION_WARNING_DAYS,
  describeSubstance,
  hazardClassLabel,
  normalizeHazardClasses,
  normalizeUnNumber,
  sdsState,
  substanceEvidenceUrl,
  substanceItemsOf,
  substancesNotesDraft,
  sludgeAuthorizationStatus,
} from "@/lib/prevention/substances"

describe("normalizeUnNumber", () => {
  it("acepta cuatro dígitos con o sin «UN» y lo deja como UN####", () => {
    expect(normalizeUnNumber("1993")).toBe("UN1993")
    expect(normalizeUnNumber(" un 1202 ")).toBe("UN1202")
    expect(normalizeUnNumber("UN2796")).toBe("UN2796")
  })
  it("vacío es null y lo que no son cuatro dígitos es inválido", () => {
    expect(normalizeUnNumber("")).toBeNull()
    expect(normalizeUnNumber(null)).toBeNull()
    expect(normalizeUnNumber("UN12")).toBeUndefined()
    expect(normalizeUnNumber("12345")).toBeUndefined()
    expect(normalizeUnNumber("abc")).toBeUndefined()
  })
})

describe("clases de peligro", () => {
  it("etiqueta en español y deja pasar lo desconocido tal cual", () => {
    expect(hazardClassLabel("inflamable")).toBe("Inflamable")
    expect(hazardClassLabel("otra")).toBe("otra")
  })
  it("normaliza sin repetir, en el orden del catálogo y descartando lo ajeno", () => {
    expect(normalizeHazardClasses(["toxico_agudo", "inflamable", "inflamable", "xx"])).toEqual(["inflamable", "toxico_agudo"])
  })
})

describe("estado de la HDS", () => {
  it("sólo distingue con o sin archivo: no inventa un plazo de antigüedad", () => {
    expect(sdsState({ sdsPath: "storage/substances-evidence/a.pdf" })).toBe("con_hds")
    expect(sdsState({ sdsPath: null })).toBe("sin_hds")
  })
})

describe("autorización sanitaria del generador de lodos", () => {
  const TODAY = "2026-12-09"
  it("sin número ni vencimiento es «sin autorización»", () => {
    expect(sludgeAuthorizationStatus({ authorizationNumber: null, authorizationExpiresOn: null }, TODAY).state).toBe("sin_autorizacion")
  })
  it("vencida si la fecha es anterior a hoy; hoy todavía sirve", () => {
    expect(sludgeAuthorizationStatus({ authorizationNumber: "RS-1", authorizationExpiresOn: "2026-12-08" }, TODAY).state).toBe("vencido")
    expect(sludgeAuthorizationStatus({ authorizationNumber: "RS-1", authorizationExpiresOn: TODAY }, TODAY).state).toBe("por_vencer")
  })
  it("por vencer dentro de 30 días y vigente después", () => {
    expect(SLUDGE_AUTHORIZATION_WARNING_DAYS).toBe(30)
    expect(sludgeAuthorizationStatus({ authorizationNumber: "RS-1", authorizationExpiresOn: "2027-01-08" }, TODAY).state).toBe("por_vencer")
    expect(sludgeAuthorizationStatus({ authorizationNumber: "RS-1", authorizationExpiresOn: "2027-01-09" }, TODAY).state).toBe("vigente")
  })
})

describe("bloque N°4 del art. 15", () => {
  const item = { id: "s1", name: "Diésel", sdsPath: "storage/substances-evidence/x.pdf", sdsIssuedOn: "2025-03-01", sdsVersion: "v2", hazardClasses: ["inflamable", "toxico_agudo"], unNumber: "UN1202" }
  it("describe la sustancia en una línea y marca la que no tiene HDS", () => {
    expect(describeSubstance(item)).toBe("Diésel · UN1202 · Inflamable; Tóxico agudo · HDS v2")
    expect(describeSubstance({ ...item, sdsPath: null, unNumber: null, hazardClasses: [] })).toBe("Diésel · sin HDS")
  })
  it("precarga una línea por sustancia", () => {
    expect(substancesNotesDraft([item, { ...item, id: "s2", name: "Thinner" }]).split("\n")).toHaveLength(2)
  })
  it("lee las sustancias de un registro que no las traía", () => {
    expect(substanceItemsOf({ delivered: true, notes: "x" })).toEqual([])
    expect(substanceItemsOf({ items: [item] })).toEqual([item])
    expect(substanceItemsOf(undefined)).toEqual([])
  })
  it("arma el enlace de descarga con el nombre del archivo", () => {
    expect(substanceEvidenceUrl("storage/substances-evidence/x.pdf")).toBe("/api/prevencion/sustancias/evidence/x.pdf")
    expect(substanceEvidenceUrl(null)).toBeNull()
  })
})
