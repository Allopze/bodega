import "fake-indexeddb/auto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { STORE, idbGetAll, idbPut } from "../db"
import { createDraftSaver, discardDraft, loadDraft, releaseDeferredPhotos, releasePhoto, resetDraftWritesForTests, saveDraft, waitForDraftWrites } from "../drafts"
import { draftPhotoIds, newDraft, type FlowDraft } from "../flow-types"
import { getPhoto, putPhoto } from "../photo-store"
import { commitRecord } from "../queue"
import { UUID, freshDb, photo, recordItem } from "./fixtures"

/** Borrador de preventiva con las fotos dadas (filtros, sticker y las de la correctiva). */
function draftWith(photos: { filtros?: string | null; sticker?: string | null; correctiva?: string[] }): FlowDraft {
  return {
    ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }),
    photos: { filtros: photos.filtros ?? null, sticker: photos.sticker ?? null, correctiva: photos.correctiva ?? [] },
  }
}

/**
 * Anota en orden lo que IndexedDB hace con borradores y fotos: cada guardado de borrador (con las fotos que
 * contiene) y cada baja de un blob. Así el orden se prueba sin depender de los tiempos del guardado automático.
 */
function recordStorageOrder(): string[] {
  const log: string[] = []
  const put = IDBObjectStore.prototype.put
  const remove = IDBObjectStore.prototype.delete
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: [unknown, IDBValidKey?]) {
    if (this.name === STORE.drafts) {
      const { draft } = args[0] as { draft: FlowDraft }
      log.push(`borrador:${draftPhotoIds(draft).join("+") || "sin-fotos"}`)
    }
    return put.apply(this, args)
  })
  vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore, ...args: [IDBValidKey | IDBKeyRange]) {
    if (this.name === STORE.photos) log.push(`blob-borrado:${String(args[0])}`)
    return remove.apply(this, args)
  })
  return log
}

describe("fotos de un borrador: el blob se borra sólo cuando el borrador ya no la referencia", () => {
  beforeEach(async () => {
    await freshDb()
    resetDraftWritesForTests()
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("quitar una foto: el borrador guardado deja de referenciarla antes de que su blob se borre", async () => {
    await putPhoto(photo(UUID(11)))
    await putPhoto(photo(UUID(12)))
    await saveDraft(draftWith({ filtros: UUID(11), sticker: UUID(12) }))
    const log = recordStorageOrder()

    // El mecánico quita la de los filtros: todavía no se guarda el borrador sin ella.
    await releasePhoto(UUID(11))
    expect(await getPhoto(UUID(11))).not.toBeNull()

    await saveDraft(draftWith({ sticker: UUID(12) }))
    expect(await getPhoto(UUID(11))).toBeNull()
    expect(await getPhoto(UUID(12))).not.toBeNull()
    const saved = log.indexOf(`borrador:${UUID(12)}`)
    expect(saved).toBeGreaterThanOrEqual(0)
    expect(log.indexOf(`blob-borrado:${UUID(11)}`)).toBeGreaterThan(saved)
  })

  it("repetir una foto con el guardado automático: la vieja se borra sólo cuando el borrador ya apunta a la nueva", async () => {
    await putPhoto(photo(UUID(21)))
    await saveDraft(draftWith({ filtros: UUID(21) }))
    const log = recordStorageOrder()
    const saver = createDraftSaver({ delayMs: 60_000, onError: vi.fn() })

    // Como en el paso «Fotos»: llega la nueva, el cambio se programa y la vieja se suelta.
    await putPhoto(photo(UUID(22)))
    saver.schedule(draftWith({ filtros: UUID(22) }))
    await releasePhoto(UUID(21))
    expect(await getPhoto(UUID(21))).not.toBeNull()

    await saver.flush()
    expect(await getPhoto(UUID(21))).toBeNull()
    expect(await getPhoto(UUID(22))).not.toBeNull()
    expect(log.indexOf(`blob-borrado:${UUID(21)}`)).toBeGreaterThan(log.indexOf(`borrador:${UUID(22)}`))
  })

  it("un guardado programado que todavía tiene la foto la protege hasta que se escribe el cambio", async () => {
    await putPhoto(photo(UUID(31)))
    const saver = createDraftSaver({ delayMs: 60_000, onError: vi.fn() })
    // Ni guardado ni escrito: sólo está programado con la foto dentro.
    saver.schedule(draftWith({ filtros: UUID(31) }))
    await releasePhoto(UUID(31))
    expect(await getPhoto(UUID(31))).not.toBeNull()

    saver.schedule(draftWith({}))
    await saver.flush()
    expect(await getPhoto(UUID(31))).toBeNull()
  })

  it("un flush que todavía no ve el cambio no basta: la foto se suelta sólo cuando el borrador sin ella se guarda", async () => {
    await putPhoto(photo(UUID(41)))
    const saver = createDraftSaver({ delayMs: 60_000, onError: vi.fn() })
    saver.schedule(draftWith({ filtros: UUID(41) }))
    await saver.flush()
    // El estado sin la foto existe en memoria, pero todavía no se programó: el flush no tiene nada que escribir.
    await saver.flush()
    await releasePhoto(UUID(41))
    expect(await getPhoto(UUID(41))).not.toBeNull()

    saver.schedule(draftWith({}))
    await saver.flush()
    expect(await getPhoto(UUID(41))).toBeNull()
  })

  it("una foto que un rechazado todavía tiene en la cola se quita de la corrección, y se suelta al firmar la corrección que lo reemplaza", async () => {
    await putPhoto(photo(UUID(121)))
    await putPhoto(photo(UUID(122)))
    // El rechazado sigue en la cola con las dos fotos; la corrección las trae en su borrador.
    await commitRecord({ ...recordItem(UUID(1), "u-1", [UUID(121), UUID(122)]), status: "rejected" }, { draftKey: "otro" })
    await saveDraft({ ...draftWith({ filtros: UUID(121), sticker: UUID(122) }), replacesQueueId: UUID(1) })

    // El mecánico quita la 121 de la corrección. El rechazado todavía la retiene: no se borra.
    await releasePhoto(UUID(121))
    await saveDraft({ ...draftWith({ sticker: UUID(122) }), replacesQueueId: UUID(1) })
    expect(await getPhoto(UUID(121))).not.toBeNull()

    // Al firmar la corrección, el rechazado sale de la cola y la foto quitada ya no la usa nadie.
    await waitForDraftWrites()
    await commitRecord(recordItem(UUID(2), "u-1", [UUID(122), UUID(124)]), { draftKey: "u-1:P", replaceQueueId: UUID(1) })
    await releaseDeferredPhotos()
    expect(await getPhoto(UUID(121))).toBeNull()
    expect(await getPhoto(UUID(122))).not.toBeNull()
  })

  it("un borrador guardado de un formato muy anterior, sin fotos, no impide soltar una foto", async () => {
    await putPhoto(photo(UUID(111)))
    await idbPut(STORE.drafts, { key: "u-1:P", userId: "u-1", kind: "P", updatedAt: "2026-01-01T00:00:00.000Z", draft: { id: UUID(5) } })
    await releasePhoto(UUID(111))
    expect(await getPhoto(UUID(111))).toBeNull()
  })

  it("una foto que ningún borrador ni envío usa se borra al momento", async () => {
    await putPhoto(photo(UUID(51)))
    await releasePhoto(UUID(51))
    expect(await getPhoto(UUID(51))).toBeNull()
  })

  it("una foto que un envío todavía necesita no se borra al quitarla de un borrador, ni queda pendiente", async () => {
    await putPhoto(photo(UUID(61)))
    await putPhoto(photo(UUID(62)))
    await commitRecord(recordItem(UUID(1), "u-1", [UUID(61), UUID(62)]), { draftKey: "otro" })
    await saveDraft(draftWith({ filtros: UUID(61) }))
    await releasePhoto(UUID(61))
    await saveDraft(draftWith({}))
    expect(await getPhoto(UUID(61))).not.toBeNull()
    expect(await getPhoto(UUID(62))).not.toBeNull()
  })

  it("un guardado que falla deja la foto quitada hasta el siguiente guardado que sí se escribe", async () => {
    await putPhoto(photo(UUID(71)))
    await putPhoto(photo(UUID(72)))
    await saveDraft(draftWith({ filtros: UUID(71) }))
    await releasePhoto(UUID(71))

    const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(() => { throw new DOMException("sin espacio", "QuotaExceededError") })
    await expect(saveDraft(draftWith({ filtros: UUID(72) }))).rejects.toThrow()
    spy.mockRestore()
    // El borrador guardado sigue apuntando a la 71: su blob no se toca.
    expect(await getPhoto(UUID(71))).not.toBeNull()

    await saveDraft(draftWith({ filtros: UUID(72) }))
    expect(await getPhoto(UUID(71))).toBeNull()
    expect(await getPhoto(UUID(72))).not.toBeNull()
  })

  it("descartar el borrador suelta también las fotos que ya se habían quitado", async () => {
    await putPhoto(photo(UUID(81)))
    await putPhoto(photo(UUID(82)))
    await saveDraft(draftWith({ filtros: UUID(81), sticker: UUID(82) }))
    await releasePhoto(UUID(81))
    await discardDraft(draftWith({ sticker: UUID(82) }))
    expect(await getPhoto(UUID(81))).toBeNull()
    expect(await getPhoto(UUID(82))).toBeNull()
    expect(await idbGetAll(STORE.drafts)).toHaveLength(0)
  })

  it("firmar: el registro sale del borrador y las fotos quitadas antes se sueltan; las del registro quedan", async () => {
    await putPhoto(photo(UUID(91)))
    await putPhoto(photo(UUID(92)))
    await saveDraft(draftWith({ filtros: UUID(91), sticker: UUID(92) }))
    await releasePhoto(UUID(91))

    await waitForDraftWrites()
    await commitRecord(recordItem(UUID(2), "u-1", [UUID(92), UUID(94)]), { draftKey: "u-1:P" })
    await releaseDeferredPhotos()
    expect(await loadDraft("u-1", "P")).toBeNull()
    expect(await getPhoto(UUID(91))).toBeNull()
    expect(await getPhoto(UUID(92))).not.toBeNull()
  })

  it("firmar con un guardado en curso no resucita el borrador: la firma espera a las escrituras pedidas", async () => {
    await putPhoto(photo(UUID(103)))
    // Una liberación en curso (varias lecturas) y, detrás, un guardado: la firma no debe adelantarse a los dos.
    void releasePhoto(UUID(103))
    const pending = saveDraft(draftWith({ filtros: UUID(101) }))
    await waitForDraftWrites()
    await commitRecord(recordItem(UUID(3), "u-1", [UUID(101), UUID(102)]), { draftKey: "u-1:P" })
    await pending
    expect(await loadDraft("u-1", "P")).toBeNull()
  })
})
