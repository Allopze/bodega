// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { Blob as NodeBlob } from "node:buffer"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ENTRY, UUID, catalog, equipment, workOrder } from "@/lib/mantencion/client/__tests__/fixtures"
import { loadDraft, saveDraft } from "@/lib/mantencion/client/drafts"
import { newDraft } from "@/lib/mantencion/client/flow-types"
import { definePin, installServer, openAndDefinePin, setupMantAppSuite, signPreventive, startRecordFromOt } from "./mant-app-support"

const MSG_SIN_OT = "Para registrar un trabajo necesitas una OT asignada. Pídela a tu jefatura."

// El Blob de Node no entra a un FormData de jsdom: la subida de la foto se hace con una petición simple (la forma real del multipart se prueba en catalog-api.test.ts).
vi.mock("@/lib/mantencion/client/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mantencion/client/api")>()),
  uploadPhoto: vi.fn(async (token: string, photo: { id: string }) => {
    await fetch(`/api/mantencion/sync/fotos/${photo.id}`, { method: "PUT", headers: { Authorization: `Bearer ${token}` } })
    return { kind: "ok" as const, value: null }
  }),
}))
vi.mock("next-auth/react", () => ({ signOut: vi.fn(), getSession: vi.fn(async () => null) }))
// Sin canvas en jsdom: la foto «sacada» es un Blob de Node (que IndexedDB sí sabe guardar).
vi.mock("@/lib/mantencion/client/photo-capture", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mantencion/client/photo-capture")>()),
  capturePhoto: vi.fn(async () => ({
    blob: new NodeBlob(["jpeg"], { type: "image/jpeg" }) as unknown as Blob,
    width: 1600, height: 1200, sha256: "b".repeat(64), stampedAt: new Date().toISOString(), takenAtExif: null, exif: null,
  })),
}))

// La firma puede retenerse justo antes de encolar (ver `holdCommit`): así una prueba toca «Salir» con el registro todavía fuera de la cola.
const commitGate = vi.hoisted(() => ({ hold: null as Promise<void> | null }))
vi.mock("@/lib/mantencion/client/queue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/mantencion/client/queue")>()
  return {
    ...actual,
    commitRecord: async (...args: Parameters<typeof actual.commitRecord>) => {
      if (commitGate.hold) await commitGate.hold
      return actual.commitRecord(...args)
    },
  }
})

describe("App del mecánico (arranque, PIN, preventiva completa y envío)", () => {
  setupMantAppSuite(commitGate)
  it("no pisa un borrador del mismo tipo: pregunta primero y «Seguir con esa» lo conserva", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", workOrderId: "ot-1" }), readingText: "40010" })

    // Aunque sea la misma pantalla la que arranca el registro, no se borra sin preguntar.
    startRecordFromOt("Preventiva")
    const dialog = await screen.findByRole("alertdialog", { name: "Ya tienes una preventiva sin terminar" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Seguir con esa" }))

    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    expect(screen.getByLabelText("Odómetro actual")).toHaveProperty("value", "40.010")
    expect((await loadDraft("u-1", "P"))?.readingText).toBe("40010")
  })

  it("«Empezar de cero» sí descarta el borrador anterior", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", workOrderId: "ot-1" }), readingText: "40010" })

    startRecordFromOt("Preventiva")
    const dialog = await screen.findByRole("alertdialog", { name: "Ya tienes una preventiva sin terminar" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Empezar de cero" }))

    // Con la OT el registro empieza en «Lectura» (el equipo ya viene fijo).
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    await waitFor(async () => expect(await loadDraft("u-1", "P")).toBeNull())
  })

  it("desde «Registro guardado» la guardia también pregunta antes de pisar un borrador", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    // Hay una correctiva a medias en el teléfono.
    await saveDraft(newDraft({ userId: "u-1", kind: "C", vehicleId: "veh-1", workOrderId: "ot-1" }))
    await signPreventive()

    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    // Con la OT el registro queda enlazado: «Registro guardado» no ofrece otro registro suelto (Trinorma 2026-12).
    expect(screen.queryByRole("button", { name: "Registrar correctiva en KA-140" })).toBeNull()
  })

  it("?corregir= pregunta si hay otro borrador del mismo tipo", async () => {
    const withOt = catalog("u-1", [equipment()])
    withOt.workOrders = [workOrder({ id: UUID(77), status: "en_ejecucion", entry: ENTRY })]
    installServer({ online: true, catalog: withOt })
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", workOrderId: UUID(77) }), readingText: "40010" })
    window.history.replaceState(null, "", `/m/mantencion?corregir=${UUID(9)}&tipo=P&equipo=veh-1&ot=${UUID(77)}`)
    await definePin()

    expect(await screen.findByRole("alertdialog", { name: "Ya tienes una preventiva sin terminar" })).toBeTruthy()
  })

  it("?corregir= del mismo registro que el borrador sí lo reemplaza, sin preguntar", async () => {
    const withOt = catalog("u-1", [equipment()])
    withOt.workOrders = [workOrder({ id: UUID(77), status: "en_ejecucion", entry: ENTRY })]
    installServer({ online: true, catalog: withOt })
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", workOrderId: UUID(77) }), correctsRecordId: UUID(9) })
    window.history.replaceState(null, "", `/m/mantencion?corregir=${UUID(9)}&tipo=P&equipo=veh-1&ot=${UUID(77)}`)
    await definePin()

    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    expect(screen.queryByRole("alertdialog")).toBeNull()
    await waitFor(async () => expect((await loadDraft("u-1", "P"))?.correctsRecordId).toBe(UUID(9)))
  })

  it("?corregir= con ot= y sin equipo: el equipo sale de la OT del catálogo y la corrección nace imputada a ella", async () => {
    const withOt = catalog("u-1", [equipment()])
    withOt.workOrders = [workOrder({ id: UUID(77), status: "en_ejecucion", entry: ENTRY })]
    installServer({ online: true, catalog: withOt })
    window.history.replaceState(null, "", `/m/mantencion?corregir=${UUID(9)}&tipo=C&ot=${UUID(77)}`)
    await definePin()

    await waitFor(async () => expect((await loadDraft("u-1", "C"))?.workOrderId).toBe(UUID(77)))
    const draft = await loadDraft("u-1", "C")
    expect(draft?.vehicleId).toBe("veh-1")
    expect(draft?.correctsRecordId).toBe(UUID(9))
  })

  it("?corregir= sin OT asignada no abre la corrección: avisa cómo conseguir una OT (Trinorma 2026-12)", async () => {
    const withoutOt = catalog("u-1", [equipment()])
    withoutOt.workOrders = []
    installServer({ online: true, catalog: withoutOt })
    window.history.replaceState(null, "", `/m/mantencion?corregir=${UUID(9)}&tipo=C&ot=${UUID(77)}`)
    await definePin()

    expect(await within(await screen.findByRole("status")).findByText(MSG_SIN_OT)).toBeTruthy()
    expect(screen.queryByText("Nueva correctiva")).toBeNull()
    expect(await loadDraft("u-1", "C")).toBeNull()
  })
})
