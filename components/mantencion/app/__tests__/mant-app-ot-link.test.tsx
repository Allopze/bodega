// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ENTRY, UUID, catalog, equipment, workOrder } from "@/lib/mantencion/client/__tests__/fixtures"
import { readOtLink } from "../use-ot-link"
import { installServer, openAndDefinePin, setupMantAppSuite } from "./mant-app-support"

vi.mock("next-auth/react", () => ({ signOut: vi.fn(), getSession: vi.fn(async () => null) }))

const OT = UUID(77)
const withOt = () => {
  const full = catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })])
  full.workOrders = [workOrder({ id: OT, status: "en_ejecucion", entry: ENTRY })]
  return full
}

describe("enlace profundo a la OT (?ot=)", () => {
  setupMantAppSuite({ hold: null })

  it("readOtLink: sólo con forma de id de OT; con ?corregir= no es una apertura de OT", () => {
    expect(readOtLink(`?ot=${OT}`)).toBe(OT)
    expect(readOtLink("?ot=V1StGXR8_Z5jdHi6B-myT")).toBe("V1StGXR8_Z5jdHi6B-myT") // nanoid: así nacen las OT
    expect(readOtLink("?ot=cualquier%20cosa")).toBeNull()
    expect(readOtLink("?ot=%3Cscript%3E")).toBeNull()
    expect(readOtLink("")).toBeNull()
    expect(readOtLink(`?corregir=${UUID(9)}&ot=${OT}`)).toBeNull()
  })

  it("abre la OT del enlace y deja el resto de la URL", async () => {
    window.history.replaceState(null, "", `/m/mantencion?x=1&ot=${OT}`)
    installServer({ online: true, catalog: withOt() })
    await openAndDefinePin()
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("OT-BIO-0001")
    expect(window.location.search).toBe("?x=1")
  })

  it("una OT que no está en el teléfono ni tras refrescar: avisa y limpia el enlace", async () => {
    window.history.replaceState(null, "", `/m/mantencion?ot=${UUID(78)}`)
    installServer({ online: true, catalog: withOt() })
    await openAndDefinePin()
    expect(await screen.findByText(/Esa OT no está en tu lista/)).toBeTruthy()
    expect(screen.queryByRole("dialog")).toBeNull()
    await waitFor(() => expect(window.location.search).toBe(""))
  })

  it("la OT aparece sólo tras el refresco (aviso con catálogo viejo): abre el diálogo sin toast", async () => {
    window.history.replaceState(null, "", `/m/mantencion?ot=${OT}`)
    const old = withOt()
    old.workOrders = []
    installServer({ online: true, catalogSeq: [old, withOt()] })
    await openAndDefinePin()
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("OT-BIO-0001")
    expect(screen.queryByText(/Esa OT no está en tu lista/)).toBeNull()
  })
})
