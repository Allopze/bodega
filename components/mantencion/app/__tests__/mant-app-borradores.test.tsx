// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { Blob as NodeBlob } from "node:buffer"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ENTRY, UUID, catalog, equipment, workOrder } from "@/lib/mantencion/client/__tests__/fixtures"
import { loadDraft, saveDraft } from "@/lib/mantencion/client/drafts"
import { newDraft } from "@/lib/mantencion/client/flow-types"
import { definePin, installServer, openAndDefinePin, setupMantAppSuite, signPreventive } from "./mant-app-support"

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
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), readingText: "40010" })

    // Aunque sea la misma pantalla la que arranca el registro, no se borra sin preguntar.
    fireEvent.click(screen.getByRole("button", { name: /^Mantención preventiva/ }))
    const dialog = await screen.findByRole("alertdialog", { name: "Ya tienes una preventiva sin terminar" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Seguir con esa" }))

    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    expect(screen.getByLabelText("Odómetro actual")).toHaveProperty("value", "40.010")
    expect((await loadDraft("u-1", "P"))?.readingText).toBe("40010")
  })

  it("«Empezar de cero» sí descarta el borrador anterior", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), readingText: "40010" })

    fireEvent.click(screen.getByRole("button", { name: /^Mantención preventiva/ }))
    const dialog = await screen.findByRole("alertdialog", { name: "Ya tienes una preventiva sin terminar" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Empezar de cero" }))

    expect(await screen.findByText(/Paso 1 de 5/)).toBeTruthy()
    await waitFor(async () => expect(await loadDraft("u-1", "P")).toBeNull())
  })

  it("desde «Registro guardado» la guardia también pregunta antes de pisar un borrador", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    // Hay una correctiva a medias en el teléfono.
    await saveDraft(newDraft({ userId: "u-1", kind: "C", vehicleId: "veh-1" }))
    await signPreventive()

    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    // El botón depende de que la cola ya tenga el registro firmado: se espera, no se asume.
    fireEvent.click(await screen.findByRole("button", { name: "Registrar correctiva en KA-140" }))
    expect(await screen.findByRole("alertdialog", { name: "Ya tienes una correctiva sin terminar" })).toBeTruthy()
  })

  it("?corregir= pregunta si hay otro borrador del mismo tipo", async () => {
    installServer({ online: true })
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), readingText: "40010" })
    window.history.replaceState(null, "", `/m/mantencion?corregir=${UUID(9)}&tipo=P&equipo=veh-1`)
    await definePin()

    expect(await screen.findByRole("alertdialog", { name: "Ya tienes una preventiva sin terminar" })).toBeTruthy()
  })

  it("?corregir= del mismo registro que el borrador sí lo reemplaza, sin preguntar", async () => {
    installServer({ online: true })
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), correctsRecordId: UUID(9) })
    window.history.replaceState(null, "", `/m/mantencion?corregir=${UUID(9)}&tipo=P&equipo=veh-1`)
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

  it("?corregir= con ot= que no está en el catálogo: abre la corrección sin OT, como antes", async () => {
    const withoutOt = catalog("u-1", [equipment()])
    withoutOt.workOrders = []
    installServer({ online: true, catalog: withoutOt })
    window.history.replaceState(null, "", `/m/mantencion?corregir=${UUID(9)}&tipo=C&ot=${UUID(77)}`)
    await definePin()

    expect(await screen.findByText("Nueva correctiva")).toBeTruthy()
    expect(screen.getByText(/Paso 1 de 5/)).toBeTruthy()
    expect((await loadDraft("u-1", "C"))?.workOrderId ?? null).toBeNull()
  })
})
