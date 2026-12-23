// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { Blob as NodeBlob } from "node:buffer"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { CorrectionSeed, MantCatalog } from "@/lib/mantencion/contracts"
import { STORE, idbGetAll } from "@/lib/mantencion/client/db"
import { ENTRY, UUID, workOrder } from "@/lib/mantencion/client/__tests__/fixtures"
import { loadDraft, saveDraft } from "@/lib/mantencion/client/drafts"
import { newDraft } from "@/lib/mantencion/client/flow-types"
import type { QueueRecordItem } from "@/lib/mantencion/client/types"
import { CATALOG, calls, click, definePin, installServer, openAndDefinePin, setupMantAppSuite } from "./mant-app-support"

/*
 * «Crear registro corregido» (MEC-COR-3, D28): el registro nuevo que corrige a uno anulado parte con los datos del anulado (que bajan con el
 * catálogo, `correctionSeeds`), parado en Revisar, sin fotos. Se llega desde el inicio («Registro anulado») o desde el aviso de la anulación
 * (`?corregir=<registro>&ot=<OT>`), que se abre apenas se anula: el teléfono todavía puede no saberlo, y espera el catálogo nuevo.
 */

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
const commitGate = vi.hoisted(() => ({ hold: null as Promise<void> | null }))

const VOIDED = UUID(40)
const OT = UUID(77)

const SEED: CorrectionSeed = {
  recordId: VOIDED, folio: "MP-BIO-0007", kind: "P", vehicleId: "veh-1", workOrderId: OT, voidedAt: "2026-12-13T13:00:00.000Z",
  voidReason: "Se marcó «realizado» un cambio de líquido que no se hizo", reading: 40_010, workDate: "2026-12-12",
  preventive: {
    scheduleId: "sch-km", scheduleVersion: 3, intervalValue: 40_000, suggestedIntervalValue: 40_000, manualScheduleReason: null,
    milestone: 40_000, dueMilestone: 40_000, features: null,
    items: [
      { itemKey: "m1", value: "R", reason: null }, { itemKey: "m2", value: "R", reason: null },
      { itemKey: "f1", value: "R", reason: null }, { itemKey: "f2", value: "NR", reason: "Sin el líquido en bodega" },
    ],
    notes: "Sin novedad",
  },
  corrective: null,
}

/** El catálogo de las pruebas con la OT del registro anulado (devuelta a taller) y, si se pide, los datos del anulado. */
const catalogWith = (seeds: CorrectionSeed[]): MantCatalog => ({
  ...CATALOG,
  workOrders: [workOrder({ id: OT, status: "en_ejecucion", entry: ENTRY })],
  ...(seeds.length > 0 ? { correctionSeeds: seeds } : {}),
})

describe("App del mecánico · «Crear registro corregido» con los datos del anulado", () => {
  setupMantAppSuite(commitGate)

  it("el inicio ofrece el registro anulado; «Crear registro corregido» abre Revisar con todo lo suyo y sin fotos, y se firma con las nuevas", async () => {
    installServer({ online: true, catalog: catalogWith([SEED]) })
    await openAndDefinePin()

    const section = await screen.findByRole("region", { name: "Registro anulado" })
    expect(within(section).getByText("KA-140 · SGCP-84 · Preventiva MP-BIO-0007")).toBeTruthy()
    expect(within(section).getByText(/Se anuló: Se marcó «realizado» un cambio de líquido que no se hizo/)).toBeTruthy()
    fireEvent.click(within(section).getByRole("button", { name: "Crear registro corregido de Preventiva MP-BIO-0007 de KA-140 · SGCP-84" }))

    // Parte en Revisar, con el aviso de cuál registro corrige y por qué se anuló, y los datos del anulado.
    expect(await screen.findByText(/Paso 4 de 4/)).toBeTruthy()
    expect(screen.getByText("Corriges el registro anulado MP-BIO-0007")).toBeTruthy()
    expect(screen.getByText(/Se anuló: Se marcó «realizado» un cambio de líquido que no se hizo/)).toBeTruthy()
    expect(screen.getByText("Sin novedad")).toBeTruthy()
    expect(screen.getByText("OT-BIO-0001")).toBeTruthy()
    expect(screen.getByText("3")).toBeTruthy() // realizados
    expect(screen.getByText(/Sin el líquido en bodega/)).toBeTruthy()
    // D28: sin fotos. Las del anulado no se reusan.
    expect(screen.getByText("0 de 2")).toBeTruthy()
    // SIM-APP-6: un solo «Cambiar» por grupo (lectura y fecha, fotos y notas), no uno por fila.
    expect(screen.getAllByRole("button", { name: /^Cambiar / }).map((button) => button.getAttribute("aria-label"))).toEqual(["Cambiar lectura y fecha", "Cambiar fotos y notas"])
    await waitFor(async () => expect((await loadDraft("u-1", "P"))?.correctsRecordId).toBe(VOIDED))
    expect((await loadDraft("u-1", "P"))?.photos).toEqual({ filtros: null, sticker: null, correctiva: [] })

    // Las fotos se sacan de nuevo y el registro viaja con el que corrige, la OT y lo declarado.
    click("Cambiar fotos y notas")
    expect(await screen.findByText(/Paso 3 de 4/)).toBeTruthy()
    for (const label of ["Filtros usados", "Sticker de mantención realizada"]) {
      fireEvent.change(screen.getByLabelText(`Tomar foto de ${label}`), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } })
      expect(await screen.findByRole("img", { name: `Foto: ${label}` })).toBeTruthy()
    }
    click("Volver a revisar")
    expect(await screen.findByText("2 de 2")).toBeTruthy()
    click("Firmar y guardar")
    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()

    const queued = await idbGetAll<QueueRecordItem>(STORE.queue)
    expect(queued).toHaveLength(1)
    expect(queued[0]?.payload).toMatchObject({
      kind: "P", correctsRecordId: VOIDED, workOrderId: OT, reading: 40_010, workDate: "2026-12-12", notes: "Sin novedad",
      items: [
        { itemKey: "m1", value: "R", reason: null }, { itemKey: "m2", value: "R", reason: null },
        { itemKey: "f1", value: "R", reason: null }, { itemKey: "f2", value: "NR", reason: "Sin el líquido en bodega" },
      ],
    })
    expect(queued[0]?.photoIds).toHaveLength(2)
    expect(queued[0]?.payload.id).not.toBe(VOIDED)

    // Ya corregido en este teléfono (aunque el servidor aún no lo refleje), el inicio deja de ofrecerlo.
    click("Volver al inicio")
    await screen.findByRole("region", { name: /^(Órdenes de trabajo|Nuevo registro)$/ })
    // Se espera: la app vuelve a leer la cola de IndexedDB después de firmar, y el inicio puede dibujarse antes de que termine.
    await waitFor(() => expect(screen.queryByRole("region", { name: /^Registros? anulados?$/ })).toBeNull())
  })

  it("con una corrección de ese registro a medias, «Crear registro corregido» la retoma: no pisa lo que ya cambió", async () => {
    installServer({ online: true, catalog: catalogWith([SEED]) })
    const saved = { ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1", workOrderId: OT }), correctsRecordId: VOIDED, readingText: "40050", notes: "Cambié esta nota" }
    await saveDraft(saved)
    await openAndDefinePin()

    fireEvent.click(within(await screen.findByRole("region", { name: "Registro anulado" })).getByRole("button", { name: /Crear registro corregido/ }))
    // Sigue en el paso donde quedó, con lo que tecleó, y sin el aviso «Ya tienes una preventiva sin terminar».
    expect(await screen.findByText(/Paso 1 de 4/)).toBeTruthy()
    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(screen.getByLabelText("Odómetro actual")).toHaveProperty("value", "40.050")
    const draft = await loadDraft("u-1", "P")
    expect(draft).toMatchObject({ id: saved.id, readingText: "40050", notes: "Cambié esta nota" })
  })

  it("?corregir= de un registro con sus datos en el catálogo abre la corrección precargada, sin preguntar qué tipo era", async () => {
    installServer({ online: true, catalog: catalogWith([SEED]) })
    window.history.replaceState(null, "", `/m/mantencion?corregir=${VOIDED}&ot=${OT}`)
    await definePin()

    expect(await screen.findByText(/Paso 4 de 4/)).toBeTruthy()
    expect(screen.getByText("Corriges el registro anulado MP-BIO-0007")).toBeTruthy()
    expect(screen.queryByRole("alertdialog", { name: "¿Qué vas a corregir?" })).toBeNull()
    await waitFor(async () => expect(await loadDraft("u-1", "P")).toMatchObject({ correctsRecordId: VOIDED, workOrderId: OT, readingText: "40010", notes: "Sin novedad" }))
  })

  it("?corregir= apenas se anula: si el teléfono aún no sabe de la anulación espera el catálogo nuevo y parte con sus datos, no de cero", async () => {
    // El primer catálogo no trae el registro; los siguientes sí (se anuló hace un momento).
    installServer({ online: true, catalogSeq: [catalogWith([]), catalogWith([SEED])] })
    // Del segundo catálogo en adelante se retiene la respuesta hasta `release()`: así se ve que mientras tanto no se abre nada.
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    let catalogGets = 0
    const server = globalThis.fetch
    vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = String(url)
      if (path.includes("/sync/catalogo") && !path.includes("alcance=todos") && (init?.method ?? "GET") === "GET" && ++catalogGets > 1) await held
      return server(url, init)
    }))
    window.history.replaceState(null, "", `/m/mantencion?corregir=${VOIDED}&ot=${OT}`)
    await definePin()

    // Con el primer catálogo (sin el anulado) no se abre nada todavía: se espera el catálogo nuevo.
    await screen.findByRole("region", { name: /^(Órdenes de trabajo|Nuevo registro)$/ })
    await waitFor(() => expect(catalogGets).toBeGreaterThanOrEqual(2))
    expect(screen.queryByText(/Paso \d de 5/)).toBeNull()
    expect(screen.queryByRole("alertdialog")).toBeNull()

    release()
    expect(await screen.findByText(/Paso 4 de 4/)).toBeTruthy()
    expect(screen.getByText("Corriges el registro anulado MP-BIO-0007")).toBeTruthy()
    await waitFor(async () => expect(await loadDraft("u-1", "P")).toMatchObject({ correctsRecordId: VOIDED, workOrderId: OT, notes: "Sin novedad" }))
    expect(calls.filter((call) => call.url.includes("/sync/catalogo")).length).toBeGreaterThanOrEqual(2)
  })

  it("?corregir= sin los datos del anulado (ya pasaron 14 días, o no es suyo) sigue abriendo la corrección en blanco, imputada a la OT", async () => {
    // El teléfono ya sabe que el registro está anulado: no espera nada y no hay datos que precargar.
    const known = catalogWith([])
    known.myRecords = [{
      id: VOIDED, kind: "P", folio: "MP-BIO-0007", status: "anulado", review: "pendiente", equipmentCode: "KA-140", equipmentPlate: "SGCP-84", unit: "km",
      intervalValue: 40_000, workDate: "2026-11-01", receivedAt: "2026-11-01T15:00:00.000Z", workOrderId: OT,
    }]
    installServer({ online: true, catalog: known })
    window.history.replaceState(null, "", `/m/mantencion?corregir=${VOIDED}&ot=${OT}`)
    await definePin()

    await waitFor(async () => expect(await loadDraft("u-1", "P")).toMatchObject({ correctsRecordId: VOIDED, workOrderId: OT, readingText: "", notes: "" }))
    expect(screen.queryByText("Corriges el registro anulado MP-BIO-0007")).toBeNull()
    expect(await screen.findByText(/Paso 1 de 4/)).toBeTruthy()
  })
})
