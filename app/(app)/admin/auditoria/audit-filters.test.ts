/**
 * M24 (revisión UI/UX 2026-12-08): `desde`/`hasta` se comparaban como literal
 * sin zona contra `audit_log.created_at` (`timestamptz`), así que el día era el
 * UTC, y una fecha que no existía llegaba a Postgres y daba un 500.
 */
import { describe, expect, it } from "vitest"
import { auditEntityTypeOptions, parseAuditDateRange } from "./audit-filters"

describe("parseAuditDateRange: el día chileno completo", () => {
  it("en horario de verano (UTC−3) el día va de 03:00Z a 03:00Z del siguiente", () => {
    expect(parseAuditDateRange("2026-12-08", "2026-12-08")).toEqual({
      desde: "2026-12-08",
      hasta: "2026-12-08",
      invalid: [],
      fromInstant: "2026-12-08T03:00:00.000Z",
      toInstantExclusive: "2026-12-09T03:00:00.000Z",
    })
  })

  it("en invierno (UTC−4) el corte se corre una hora", () => {
    const range = parseAuditDateRange("2026-07-01", "2026-07-31")
    expect(range.fromInstant).toBe("2026-07-01T04:00:00.000Z")
    expect(range.toInstantExclusive).toBe("2026-08-01T04:00:00.000Z")
  })

  it("un evento a las 22:00 chilenas del 8 cae en el 8, no en el 9 (antes caía en el 9 UTC)", () => {
    const range = parseAuditDateRange("2026-12-08", "2026-12-08")
    const evento = "2026-12-09T01:00:00.000Z" // 22:00 del 8 en Chile
    expect(evento >= range.fromInstant! && evento < range.toInstantExclusive!).toBe(true)
  })

  it.each(["2026-02-31", "2026-13-01", "abc", "2026-1-5", "'; drop"])("ignora y avisa una fecha inválida (%s) en vez de llevarla a la consulta", (value) => {
    const range = parseAuditDateRange(value, value)
    expect(range.invalid).toEqual(["desde", "hasta"])
    expect(range.fromInstant).toBeUndefined()
    expect(range.toInstantExclusive).toBeUndefined()
    expect(range.desde).toBe("")
    expect(range.hasta).toBe("")
  })

  it("sin fechas no filtra ni avisa", () => {
    expect(parseAuditDateRange("", "")).toEqual({ desde: "", hasta: "", invalid: [] })
  })
})

describe("auditEntityTypeOptions: el selector habla en español", () => {
  it("etiqueta, ordena por etiqueta y distingue claves con la misma etiqueta", () => {
    expect(auditEntityTypeOptions(["purchase_order", "worksite", "template", "email_template", "worksite"])).toEqual([
      { value: "purchase_order", label: "Orden de compra" },
      { value: "worksite", label: "Faena" },
      { value: "email_template", label: "Plantilla de correo (email_template)" },
      { value: "template", label: "Plantilla de correo (template)" },
    ].sort((a, b) => a.label.localeCompare(b.label, "es")))
  })
})
