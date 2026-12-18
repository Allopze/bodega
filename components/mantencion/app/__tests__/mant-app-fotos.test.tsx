// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { Blob as NodeBlob } from "node:buffer"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { UUID } from "@/lib/mantencion/client/__tests__/fixtures"
import { STORE, idbGetAll } from "@/lib/mantencion/client/db"
import { loadDraft, saveDraft } from "@/lib/mantencion/client/drafts"
import { newDraft } from "@/lib/mantencion/client/flow-types"
import { getPhoto, putPhoto } from "@/lib/mantencion/client/photo-store"
import { click, installServer, openAndDefinePin, recordStorageOrder, setupMantAppSuite, startRecordFromOt, storedPhoto } from "./mant-app-support"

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
  it("retomar un borrador cuya foto ya no está en el teléfono: el paso la muestra como «Falta» y el borrador la suelta", async () => {
    installServer({ online: true })
    // El borrador apunta a una foto cuyo blob ya no existe en el teléfono.
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), step: 3, photos: { filtros: UUID(31), sticker: null, correctiva: [] } })
    await openAndDefinePin()
    fireEvent.click(within(await screen.findByRole("region", { name: "Registros sin terminar" })).getByRole("button", { name: /^Seguir Preventiva sin terminar/ }))

    expect(await screen.findByText(/Paso 4 de 5/)).toBeTruthy()
    expect(screen.getByLabelText("Tomar foto de Filtros usados")).toBeTruthy()
    expect(screen.queryByRole("img", { name: "Foto: Filtros usados" })).toBeNull()
    await waitFor(async () => expect((await loadDraft("u-1", "P"))?.photos.filtros).toBeNull())
    expect(await idbGetAll(STORE.queue)).toHaveLength(0)
  })

  it("«Seguir con esa» también retoma sin la foto que el teléfono ya no tiene", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", workOrderId: "ot-1" }), step: 3, photos: { filtros: UUID(32), sticker: null, correctiva: [] } })

    startRecordFromOt("Preventiva")
    const dialog = await screen.findByRole("alertdialog", { name: "Ya tienes una preventiva sin terminar" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Seguir con esa" }))

    expect(await screen.findByText(/Paso 3 de 4/)).toBeTruthy()
    expect(screen.getByLabelText("Tomar foto de Filtros usados")).toBeTruthy()
    expect(screen.queryByRole("img", { name: "Foto: Filtros usados" })).toBeNull()
  })

  it("quitar una foto: el borrador guardado deja de referenciarla antes de que su blob se borre", async () => {
    installServer({ online: true })
    await putPhoto(storedPhoto(UUID(41), "filtros"))
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), step: 3, photos: { filtros: UUID(41), sticker: null, correctiva: [] } })
    await openAndDefinePin()
    fireEvent.click(within(await screen.findByRole("region", { name: "Registros sin terminar" })).getByRole("button", { name: /^Seguir Preventiva sin terminar/ }))
    const preview = await screen.findByRole("img", { name: "Foto: Filtros usados" })
    // La miniatura espera su carga y entonces se funde (`.ph.wait` → `.ph`); si la carga falla se revela igual.
    expect(preview.classList.contains("wait")).toBe(true)
    fireEvent.load(preview)
    expect(preview.classList.contains("wait")).toBe(false)

    const recording = recordStorageOrder()
    try {
      click("Quitar foto de Filtros usados")
      // «Quitar» tiene 5 s de «Deshacer» (UI-APP-31): la foto sigue en el teléfono hasta que vence la ventana.
      expect(await screen.findByText("Foto quitada.")).toBeTruthy()
      expect(await getPhoto(UUID(41))).not.toBeNull()
      await waitFor(async () => expect(await getPhoto(UUID(41))).toBeNull(), { timeout: 8_000 })
    } finally {
      recording.stop()
    }
    const dropped = recording.log.indexOf("borrador:sin-fotos")
    expect(dropped).toBeGreaterThanOrEqual(0)
    expect(recording.log.indexOf(`blob-borrado:${UUID(41)}`)).toBeGreaterThan(dropped)
  }, 15_000)

  it("quitar una foto del trabajo (correctiva): mismo orden, el borrador la suelta antes de que se borre el blob", async () => {
    installServer({ online: true })
    await putPhoto(storedPhoto(UUID(51), "correctiva"))
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "C", vehicleId: "veh-1" }), step: 3, photos: { filtros: null, sticker: null, correctiva: [UUID(51)] } })
    await openAndDefinePin()
    fireEvent.click(within(await screen.findByRole("region", { name: "Registros sin terminar" })).getByRole("button", { name: /^Seguir Correctiva sin terminar/ }))
    expect(await screen.findByRole("img", { name: "Foto 1 del trabajo" })).toBeTruthy()

    const recording = recordStorageOrder()
    try {
      click("Quitar foto 1")
      // La miniatura también tiene «Deshacer» (UIUX-107): la foto sigue en el teléfono hasta que vence la ventana.
      expect(await screen.findByText("Foto quitada.")).toBeTruthy()
      expect(await getPhoto(UUID(51))).not.toBeNull()
      await waitFor(async () => expect(await getPhoto(UUID(51))).toBeNull(), { timeout: 8_000 })
    } finally {
      recording.stop()
    }
    const dropped = recording.log.indexOf("borrador:sin-fotos")
    expect(dropped).toBeGreaterThanOrEqual(0)
    expect(recording.log.indexOf(`blob-borrado:${UUID(51)}`)).toBeGreaterThan(dropped)
  }, 15_000)

  it("si leer las fotos del borrador falla, «Seguir» lo retoma tal cual en vez de dejar la pantalla sin abrir", async () => {
    installServer({ online: true })
    await putPhoto(storedPhoto(UUID(61), "filtros"))
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), step: 3, photos: { filtros: UUID(61), sticker: null, correctiva: [] } })
    await openAndDefinePin()

    const read = IDBObjectStore.prototype.get
    const broken = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, ...args: [IDBValidKey | IDBKeyRange]) {
      if (this.name === STORE.photos) throw new DOMException("sin acceso", "UnknownError")
      return read.apply(this, args)
    })
    try {
      fireEvent.click(within(await screen.findByRole("region", { name: "Registros sin terminar" })).getByRole("button", { name: /^Seguir Preventiva sin terminar/ }))
      expect(await screen.findByText(/Paso 4 de 5/)).toBeTruthy()
    } finally {
      broken.mockRestore()
    }
    expect(screen.getByRole("button", { name: "Quitar foto de Filtros usados" })).toBeTruthy()
  })
})
