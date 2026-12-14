// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest"
import {
  LOCAL_FORM_DRAFT_MAX_AGE_MS,
  clearAllLocalFormDrafts,
  clearLocalFormDraft,
  readLocalFormDraft,
  sanitizeDraftValues,
  writeLocalFormDraft,
} from "./local-form-draft"

const me = { userId: "u-1" }

describe("local-form-draft", () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear() })

  it("guarda y lee el borrador de su dueño, con el id de envío", () => {
    expect(writeLocalFormDraft("sol", me, { nombre: "Pala", cantidad: 3 }, "abcdefghij1234567890")).toBe(true)
    const draft = readLocalFormDraft("sol", me)
    expect(draft?.values).toEqual({ nombre: "Pala", cantidad: 3 })
    expect(draft?.submissionId).toBe("abcdefghij1234567890")
  })

  it("borra al leer lo de otra persona y lo vencido", () => {
    writeLocalFormDraft("sol", me, { a: "x" })
    expect(readLocalFormDraft("sol", { userId: "u-2" })).toBeNull()
    expect(localStorage.getItem("chome:draft:sol")).toBeNull()

    const now = Date.now()
    writeLocalFormDraft("sol", me, { a: "x" }, null, now)
    expect(readLocalFormDraft("sol", me, now + LOCAL_FORM_DRAFT_MAX_AGE_MS + 1)).toBeNull()
    expect(localStorage.getItem("chome:draft:sol")).toBeNull()
  })

  it("descarta lo ilegible", () => {
    localStorage.setItem("chome:draft:sol", "{no json")
    expect(readLocalFormDraft("sol", me)).toBeNull()
    expect(localStorage.getItem("chome:draft:sol")).toBeNull()
  })

  it("nunca guarda archivos, firmas ni tokens", () => {
    const values = sanitizeDraftValues({
      nota: "ok", archivo: new File(["x"], "a.txt"), signatureData: "data:...", firmaRecibe: "x", accessToken: "t", clientSubmissionId: "id", pass: false,
    })
    expect(values).toEqual({ nota: "ok", pass: false })
  })

  it("conserva campos de negocio que solo se parecen a un secreto (secretario del comité)", () => {
    expect(sanitizeDraftValues({ secretarioId: "w-1", secretaria: "Ana", clientSecret: "x", secret_key: "y" }))
      .toEqual({ secretarioId: "w-1", secretaria: "Ana" })
  })

  it("modo session usa sessionStorage y no deja nada en localStorage", () => {
    writeLocalFormDraft("pub", { mode: "session", userId: null }, { a: "x" })
    expect(localStorage.length).toBe(0)
    expect(readLocalFormDraft("pub", { mode: "session", userId: null })?.values).toEqual({ a: "x" })
  })

  it("clear y clearAll sólo tocan chome:draft:*", () => {
    writeLocalFormDraft("a", me, { x: "1" })
    writeLocalFormDraft("b", me, { x: "1" })
    writeLocalFormDraft("c", { mode: "session", userId: null }, { x: "1" })
    localStorage.setItem("chome:otra", "queda")
    clearLocalFormDraft("a")
    expect(localStorage.getItem("chome:draft:a")).toBeNull()
    clearAllLocalFormDrafts()
    expect(localStorage.getItem("chome:draft:b")).toBeNull()
    expect(sessionStorage.getItem("chome:draft:c")).toBeNull()
    expect(localStorage.getItem("chome:otra")).toBe("queda")
  })

  it("respeta una vigencia propia (PPA: 8 h) en vez de los 7 días", () => {
    const t0 = Date.parse("2026-12-14T10:00:00Z")
    writeLocalFormDraft("ppa", { mode: "session", userId: null }, { a: "x" }, null, t0)
    const scope = { mode: "session" as const, userId: null, maxAgeMs: 8 * 3_600_000 }
    expect(readLocalFormDraft("ppa", scope, t0 + 7 * 3_600_000)?.values).toEqual({ a: "x" })
    expect(readLocalFormDraft("ppa", scope, t0 + 9 * 3_600_000)).toBeNull()
  })
})
