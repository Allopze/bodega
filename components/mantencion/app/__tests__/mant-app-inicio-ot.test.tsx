// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { Blob as NodeBlob } from "node:buffer"
import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ENTRY, catalog, equipment, workOrder } from "@/lib/mantencion/client/__tests__/fixtures"
import { calls, click, installServer, openAndDefinePin, setupMantAppSuite } from "./mant-app-support"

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
  it("con OT abiertas: las OT primero, las observaciones en una línea bajo ellas y «Nuevo registro» fijo al pie", async () => {
    const full = catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })])
    full.workOrders = [workOrder({ status: "en_ejecucion", entry: ENTRY })]
    full.observations = [
      { id: "ob-1", recordId: "r-1", folio: "MP-BIO-0001", equipmentCode: "KA-140", text: "Falta la foto del sticker", by: "Alexis", createdAt: "2026-10-27T12:00:00.000Z", response: null },
      { id: "ob-2", recordId: "r-1", folio: "MP-BIO-0001", equipmentCode: "KA-140", text: "Falta el filtro", by: "Alexis", createdAt: "2026-10-27T12:05:00.000Z", response: null },
    ]
    installServer({ online: true, catalog: full })
    await openAndDefinePin()

    // Crítica 2026-12-01: lo primero no es un reproche (R2) y empezar un registro no pide desplazarse (R1).
    const aviso = screen.getByRole("button", { name: /^2 observaciones por responder/ })
    expect(screen.queryByText(/registros? observados?/)).toBeNull()
    const nuevo = screen.getByRole("region", { name: "Nuevo registro" })
    const toca = screen.getByRole("region", { name: "Le toca mantención" })
    const ordenes = screen.getByRole("region", { name: "Órdenes de trabajo" })
    const ultimos = screen.getByRole("region", { name: "Mis últimos registros" })
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(before(screen.getByRole("heading", { level: 1 }), ordenes)).toBe(true)
    expect(before(ordenes, aviso)).toBe(true)
    expect(before(aviso, toca)).toBe(true)
    expect(before(toca, ultimos)).toBe(true)
    // El pie va fuera de la lista que desplaza y al final del documento (orden de lectura = orden en pantalla).
    expect(nuevo.classList.contains("foot")).toBe(true)
    expect(before(ultimos, nuevo)).toBe(true)
    expect(nuevo.closest(".body")).toBeNull()
    // Un solo par de botones: los grandes de arriba no se duplican.
    expect(screen.getAllByRole("button", { name: /^Mantención preventiva/ })).toHaveLength(1)
    expect(within(nuevo).getByRole("button", { name: /^Mantención preventiva/ })).toBeTruthy()
    expect(within(nuevo).getByRole("button", { name: /^Mantención correctiva/ })).toBeTruthy()

    // La línea abre la misma hoja de antes.
    fireEvent.click(aviso)
    expect(await screen.findByText("Falta el filtro")).toBeTruthy()
  })

  it("sin OT abiertas: «Nuevo registro» arriba con los botones grandes y las observaciones en una línea antes", async () => {
    const full = catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })])
    full.observations = [
      { id: "ob-1", recordId: "r-1", folio: "MP-BIO-0001", equipmentCode: "KA-140", text: "Falta la foto del sticker", by: "Alexis", createdAt: "2026-10-27T12:00:00.000Z", response: null },
    ]
    installServer({ online: true, catalog: full })
    await openAndDefinePin()

    const aviso = screen.getByRole("button", { name: /^1 observación por responder/ })
    const nuevo = screen.getByRole("region", { name: "Nuevo registro" })
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(before(aviso, nuevo)).toBe(true)
    expect(before(nuevo, screen.getByRole("region", { name: "Le toca mantención" }))).toBe(true)
    expect(nuevo.classList.contains("foot")).toBe(false)
    expect(nuevo.closest(".body")).not.toBeNull()
  })

  it("con varias faenas el encabezado dice «3 faenas» y ofrece verlas; con una dice su nombre", async () => {
    const several = catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })])
    several.worksites = [{ id: "ws-bio", name: "Biodiversa" }, { id: "ws-min", name: "Mininco" }, { id: "ws-ara", name: "Arauco" }]
    several.user = { ...several.user, worksiteIds: ["ws-bio", "ws-min", "ws-ara"] }
    installServer({ online: true, catalog: several })
    await openAndDefinePin()
    const toggle = screen.getByRole("button", { name: "3 faenas" })
    expect(toggle.getAttribute("aria-expanded")).toBe("false")
    expect(screen.queryByRole("list")).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute("aria-expanded")).toBe("true")
    expect(within(screen.getByRole("list")).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Biodiversa", "Mininco", "Arauco"])

    // El chip del paso «Equipo» también se resume: «Mis 3 faenas», no los tres nombres en tres líneas.
    click(/^Mantención correctiva/)
    expect(await screen.findByRole("button", { name: "Mis 3 faenas" })).toBeTruthy()
  })

  it("desde una OT en taller: el equipo queda fijo, no pregunta por el taller, el registro viaja enlazado y «Registrar salida de taller» se guarda después", async () => {
    const withOt = catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })])
    withOt.workOrders = [workOrder({ status: "en_ejecucion", entry: ENTRY, items: workOrder().items.map((item) => ({ ...item, done: "si" as const })) })]
    installServer({ online: true, catalog: withOt })
    await openAndDefinePin()

    const section = screen.getByRole("region", { name: "Órdenes de trabajo" })
    fireEvent.click(within(section).getByRole("button", { name: /OT-BIO-0001/ }))
    // La OT pide reparación y mantención y el equipo tiene pauta: la acción de la etapa pregunta cuál, en un paso.
    click("Registrar el trabajo")
    click("Registrar correctiva")

    // Equipo fijo: parte en «Lectura», sin «Cambiar equipo», y «Volver» sale del registro.
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Cambiar equipo" })).toBeNull()
    fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "40100" } })
    click("Continuar")

    // Trabajo: un chip con la OT reemplaza al Nº de papel y a «¿queda en taller?».
    expect(await screen.findByText(/Paso 3 de 5/)).toBeTruthy()
    expect(screen.getByText("OT-BIO-0001")).toBeTruthy()
    expect(screen.queryByText("¿El equipo sigue en taller?")).toBeNull()
    expect(screen.queryByLabelText(/Nº de OT en papel/)).toBeNull()
    fireEvent.click(within(screen.getByRole("group", { name: "Agregar trabajo" })).getAllByRole("button")[0]!)
    click("No se cambió aceite")
    fireEvent.change(screen.getByLabelText("Trabajo realizado"), { target: { value: "Cambio de manguera" } })
    fireEvent.click(screen.getByRole("checkbox", { name: "No se usaron repuestos" }))
    fireEvent.change(screen.getByLabelText(/Conductores de las últimas 24 h/), { target: { value: "a" } })
    fireEvent.click(within(await screen.findByRole("group", { name: "Conductores encontrados" })).getAllByRole("button")[0]!)
    click("Continuar a fotos")
    expect(await screen.findByText(/Paso 4 de 5/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Agregar foto del trabajo"), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } })
    expect(await screen.findByRole("img", { name: "Foto 1 del trabajo" })).toBeTruthy()
    click("Revisar registro")
    expect(await screen.findByText(/Paso 5 de 5/)).toBeTruthy()
    expect(screen.getByText("Orden de trabajo")).toBeTruthy()
    click("Firmar y guardar")

    // Sin «Registrar otra»: lo enlazado vuelve al inicio y la OT.
    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Registrar preventiva en/ })).toBeNull()
    await waitFor(() => expect(calls.filter((call) => call.method === "POST" && call.url.endsWith("/sync/registros"))).toHaveLength(1), { timeout: 5_000 })
    expect(calls.find((call) => call.method === "POST" && call.url.endsWith("/sync/registros"))?.body).toMatchObject({ kind: "C", workOrderId: "ot-1", inWorkshop: false, workshopReason: null, workOrder: null })

    // Con el registro del teléfono ya cuenta como trabajo registrado: la salida se puede guardar.
    click("Volver al inicio")
    fireEvent.click(within(await screen.findByRole("region", { name: "Órdenes de trabajo" })).getByRole("button", { name: /OT-BIO-0001/ }))
    click("Registrar salida de taller")
    expect(screen.getByText("Todo listo: ítems marcados y trabajo registrado.")).toBeTruthy()
    click("Registrar salida y avisar")
    await waitFor(() => expect(calls.filter((call) => call.method === "POST" && call.url.endsWith("/sync/ot"))).toHaveLength(1), { timeout: 5_000 })
    expect(calls.find((call) => call.url.endsWith("/sync/ot"))?.body).toMatchObject({ action: "finish", workOrderId: "ot-1" })
  })

  it("desde «Equipos en taller» se abre la OT del equipo detenido, con las acciones que ya tiene", async () => {
    const withOt = catalog("u-1", [equipment({
      workshop: { recordId: "ot-1", workOrderId: "ot-1", folio: "OT-BIO-0001", entryDate: "2026-10-27", lastActivityDate: "2026-10-28", stale: false, daysStopped: 1 },
    })])
    withOt.workOrders = [workOrder({ status: "en_ejecucion", entry: ENTRY })]
    installServer({ online: true, catalog: withOt })
    await openAndDefinePin()

    const section = screen.getByRole("region", { name: "Equipo en taller" })
    expect(within(section).getByText(/OT-BIO-0001/)).toBeTruthy()
    // La OT se abre desde la tarjeta; «Actualizar estado» (que apunta a un registro) no se ofrece.
    expect(within(section).queryByRole("button", { name: "Actualizar estado de KA-140" })).toBeNull()
    fireEvent.click(within(section).getByRole("button", { name: "Abrir la OT de KA-140" }))

    expect(await screen.findByRole("heading", { name: "OT-BIO-0001" })).toBeTruthy()
    // El mismo OtSheet de siempre: ingreso/ítems/entrega/trabajo/salida, sin acciones nuevas. Sin trabajo enlazado, la
    // acción de la etapa es registrarlo (la OT pide las dos cosas: se elige en un paso).
    expect(screen.getByRole("button", { name: "Registrar el trabajo" })).toBeTruthy()
    expect(screen.getByRole("button", { name: /Marcar ítems Sí \/ No/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Registrar salida de taller" })).toBeTruthy()
  })

  it("si la OT del equipo no está entre las del mecánico, no se abre y se avisa", async () => {
    const withOt = catalog("u-1", [equipment({
      workshop: { recordId: "ot-9", workOrderId: "ot-9", folio: "OT-BIO-0009", entryDate: "2026-10-27", lastActivityDate: "2026-10-28", stale: false, daysStopped: 1 },
    })])
    withOt.workOrders = []
    installServer({ online: true, catalog: withOt })
    await openAndDefinePin()
    // «Le toca mantención» sale con el catálogo de cualquier prueba (KA-140 trae el mismo estado en todas):
    // el folio es de ESTA, y es lo que asegura que el clic cae sobre su catálogo y no sobre uno ajeno.
    await screen.findByText(/OT-BIO-0009/)

    fireEvent.click(within(screen.getByRole("region", { name: "Equipo en taller" })).getByRole("button", { name: "Abrir la OT de KA-140" }))
    expect(await screen.findByText("Esa OT está asignada a otro mecánico.")).toBeTruthy()
    expect(screen.queryByRole("heading", { name: "OT-BIO-0009" })).toBeNull()
  })
})
