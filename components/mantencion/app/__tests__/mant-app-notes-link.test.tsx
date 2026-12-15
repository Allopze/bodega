// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { catalog, equipment, ownNote } from "@/lib/mantencion/client/__tests__/fixtures"
import { readNotesLink } from "../use-notes-link"
import { installServer, openAndDefinePin, setupMantAppSuite } from "./mant-app-support"

vi.mock("next-auth/react", () => ({ signOut: vi.fn(), getSession: vi.fn(async () => null) }))

const withNotes = (notes: ReturnType<typeof ownNote>[]) => {
  const full = catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })])
  full.ownPartsNotes = notes
  return full
}

describe("enlace profundo a «Mis notas» (?notas=1, F3)", () => {
  setupMantAppSuite({ hold: null })

  it("readNotesLink: sólo con `notas=1`; con ?corregir= es de la corrección, no de las notas", () => {
    expect(readNotesLink("?notas=1")).toBe(true)
    expect(readNotesLink("?x=1&notas=1")).toBe(true)
    for (const bad of ["", "?notas=", "?notas=0", "?notas=true", "?nota=1", "?corregir=abc&notas=1"]) expect(readNotesLink(bad)).toBe(false)
  })

  it("abre «Mis notas» y deja el resto de la URL", async () => {
    window.history.replaceState(null, "", "/m/mantencion?x=1&notas=1")
    installServer({ online: true, catalog: withNotes([ownNote({ id: "n-1", code: "NP-2026-0101", status: "en_espera", statusReason: "Falta cotizar" })]) })
    await openAndDefinePin()
    const dialog = await screen.findByRole("dialog", { name: "Mis notas" })
    expect(dialog.textContent).toContain("NP-2026-0101")
    await waitFor(() => expect(window.location.search).toBe("?x=1"))
  })

  it("sin notas en el teléfono no abre una hoja vacía: sólo limpia el enlace", async () => {
    window.history.replaceState(null, "", "/m/mantencion?notas=1")
    installServer({ online: true, catalog: withNotes([]) })
    await openAndDefinePin()
    await waitFor(() => expect(window.location.search).toBe(""))
    expect(screen.queryByRole("dialog", { name: "Mis notas" })).toBeNull()
  })
})
