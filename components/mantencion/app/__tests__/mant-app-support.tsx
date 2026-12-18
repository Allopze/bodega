import { webcrypto } from "node:crypto"
import { Blob as NodeBlob } from "node:buffer"
import { cleanup, configure, fireEvent, getConfig, render, screen, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from "vitest"
import { ENTRY, UUID, catalog, equipment, freshDb, workOrder } from "@/lib/mantencion/client/__tests__/fixtures"
import type { MantCatalog } from "@/lib/mantencion/contracts"
import { refreshCatalog } from "@/lib/mantencion/client/catalog-sync"
import { STORE, idbGetAll } from "@/lib/mantencion/client/db"
import { loadDraft } from "@/lib/mantencion/client/drafts"
import { draftPhotoIds, type FlowDraft } from "@/lib/mantencion/client/flow-types"
import { getPhoto } from "@/lib/mantencion/client/photo-store"
import type { QueueRecordItem, StoredPhoto } from "@/lib/mantencion/client/types"
import { MantApp, resetBootForTests } from "../mant-app"

/*
 * Helpers comunes de los tests de la app del mecánico (`mant-app-*.test.tsx`). Los
 * `vi.mock` NO viven aquí: cada archivo de test los declara (se izan por archivo).
 */

export const USER = { id: "u-1", name: "Javier Roa", email: "javier@e2e.chome.cl" }
/*
 * Desde 2026-12 el registro parte de una OT asignada (Trinorma): el equipo de la prueba tiene una OT en taller de este mecánico, y
 * sus registros se hacen desde ella («Registrar el trabajo» → «Registrar preventiva»).
 */
export const CATALOG = {
  ...catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })]),
  workOrders: [workOrder({ status: "en_ejecucion", entry: ENTRY })],
}
export const calls: Array<{ method: string; url: string; auth: string | null; body?: unknown }> = []

/** `recordsDown`: el servidor no recibe registros (503): el registro se queda en la cola, sin enviar, y sus fotos siguen en el teléfono. */
export function installServer(options: { online: boolean; catalog?: MantCatalog; recordsDown?: boolean; catalogSeq?: MantCatalog[] }) {
  let mainGets = 0
  Object.defineProperty(navigator, "onLine", { value: options.online, configurable: true })
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url)
    const method = init?.method ?? "GET"
    // La consulta de frescura del arranque (HEAD, sin cuenta ni cuerpo): sólo necesita la cabecera Date del servidor.
    if (method === "HEAD") {
      if (!navigator.onLine) throw new TypeError("Failed to fetch")
      return new Response(null, { status: 204, headers: { date: new Date().toUTCString() } })
    }
    calls.push({ method, url: path, auth: (init?.headers as Record<string, string> | undefined)?.Authorization ?? null, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined })
    if (!navigator.onLine) throw new TypeError("Failed to fetch")
    const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })
    if (path.endsWith("/api/mantencion/dispositivo")) return json({ token: "token-u-1", expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), user: USER })
    if (path.includes("/sync/catalogo")) return path.includes("alcance=todos") ? json({ version: "o1", equipment: [] }, 200, { etag: '"o1"' }) : json(options.catalogSeq ? options.catalogSeq[Math.min(mainGets, options.catalogSeq.length - 1)] : options.catalog ?? CATALOG, 200, { etag: `"v${++mainGets}"` })
    if (method === "PUT") return new Response(null, { status: 200 })
    if (method === "POST" && path.endsWith("/sync/ot")) {
      const body = JSON.parse(String(init?.body)) as { id: string; workOrderId: string }
      return json({ ok: true, id: body.id, workOrderId: body.workOrderId, status: "trabajo_terminado", receivedAt: new Date().toISOString(), duplicate: false, warnings: [] })
    }
    if (method === "POST" && path.endsWith("/sync/registros")) {
      if (options.recordsDown) return json({}, 503)
      const body = JSON.parse(String(init?.body)) as { id: string }
      return json({ ok: true, id: body.id, folio: "MP-BIO-0042", receivedAt: new Date().toISOString(), duplicate: false, warnings: [] })
    }
    return json({}, 404)
  }))
}

export const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
export const typePin = (pin: string) => { for (const digit of pin) fireEvent.click(within(screen.getByRole("group", { name: "Teclado numérico" })).getByRole("button", { name: digit })) }

export async function definePin() {
  render(<MantApp sessionUser={USER} appVersion="test" renderedAt={new Date().toISOString()} />)
  await screen.findByRole("heading", { name: "Define tu PIN" })
  typePin("1234")
  await screen.findByRole("heading", { name: "Repite tu PIN" })
  typePin("1234")
}

export async function openAndDefinePin() {
  await definePin()
  // El saludo también está en la pantalla del PIN: la de inicio se reconoce por sus OT (o por el aviso sin OT) y por traer el catálogo.
  await screen.findByRole("region", { name: /^(Órdenes de trabajo|Nuevo registro)$/ })
  await screen.findByRole("region", { name: "Le toca mantención" })
}

/** Desde la OT del equipo («OT-BIO-0001» por defecto): «Registrar el trabajo» y el tipo de registro. Parte en «Lectura». */
export function startRecordFromOt(kind: "Preventiva" | "Correctiva", order: RegExp = /OT-BIO-0001/) {
  const section = screen.getByRole("region", { name: "Órdenes de trabajo" })
  fireEvent.click(within(section).getByRole("button", { name: order }))
  click("Registrar el trabajo")
  click(`Registrar ${kind.toLowerCase()}`)
}

/** Una foto guardada en el teléfono (Blob de Node, que IndexedDB también guarda en esta prueba). */
export function storedPhoto(id: string, kind: StoredPhoto["kind"]): StoredPhoto {
  return {
    id, authorUserId: "u-1", kind, blob: new NodeBlob(["jpeg"], { type: "image/jpeg" }) as unknown as Blob, sha256: "c".repeat(64),
    width: 1600, height: 1200, stampedAt: "2026-10-28T15:00:00.000Z", takenAtExif: null, exif: null, deviceId: UUID(900),
    uploaded: false, createdAt: "2026-10-28T15:00:00.000Z",
  }
}

/**
 * Anota en orden las escrituras de borradores y las bajas de blobs en IndexedDB (la misma idea que en
 * `fotos-borrador-integridad.test.ts`): así se prueba que el borrador deja la foto antes de que su blob se borre.
 */
export function recordStorageOrder(): { log: string[]; stop: () => void } {
  const log: string[] = []
  const put = IDBObjectStore.prototype.put
  const remove = IDBObjectStore.prototype.delete
  const putSpy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args: [unknown, IDBValidKey?]) {
    if (this.name === STORE.drafts) log.push(`borrador:${draftPhotoIds((args[0] as { draft: FlowDraft }).draft).join("+") || "sin-fotos"}`)
    return put.apply(this, args)
  })
  const deleteSpy = vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function (this: IDBObjectStore, ...args: [IDBValidKey | IDBKeyRange]) {
    if (this.name === STORE.photos) log.push(`blob-borrado:${String(args[0])}`)
    return remove.apply(this, args)
  })
  return { log, stop: () => { putSpy.mockRestore(); deleteSpy.mockRestore() } }
}

/** Retiene la firma justo antes de encolar hasta que se llame a `release()`. `gate` es el `commitGate` del archivo, el que mira su mock de la cola. */
export function holdCommit(gate: { hold: Promise<void> | null }): { release: () => void } {
  let open: () => void = () => {}
  gate.hold = new Promise<void>((resolve) => { open = resolve })
  return {
    release: () => {
      gate.hold = null
      open()
    },
  }
}

/** Tras firmar, con la cola ya escrita: el borrador no reaparece, el registro está en la cola y sus fotos siguen en el teléfono. */
export async function expectSignedWithPhotos() {
  // Deja vencer cualquier guardado diferido del borrador (el automático tarda 400 ms): si alguno recreara el borrador, aquí se vería.
  await new Promise((resolve) => setTimeout(resolve, 500))
  expect(await loadDraft("u-1", "P")).toBeNull()
  const queued = await idbGetAll<QueueRecordItem>(STORE.queue)
  expect(queued).toHaveLength(1)
  // El registro sigue en la cola sin enviar: sus fotos no se sueltan por el envío (eso ocurre al confirmarlo el servidor).
  expect(queued[0]?.status).not.toBe("sent")
  expect(queued[0]?.photoIds).toHaveLength(2)
  for (const id of queued[0]?.photoIds ?? []) expect(await getPhoto(id)).not.toBeNull()
}

/**
 * Preventiva completa desde la OT del equipo hasta «Firmar y guardar». `beforeSign` corre justo antes del último
 * toque (sirve para simular que una foto se pierde con la pantalla ya lista para firmar).
 */
export async function signPreventive(options: { beforeSign?: () => Promise<void> } = {}) {
  startRecordFromOt("Preventiva")
  expect(await screen.findByText(/Paso 1 de 4/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "40010" } })
  // UI-PAN-6: la pendiente se hace siempre. Lo último cubierto fue el 30.000, así que toca el 40.000, y el mecánico no elige otro.
  // En la app es una sola línea (crítica 2026-12-01, R3): lo que toca y cuántos ítems; el atraso va tras «Ver detalle».
  expect(await screen.findByText("Toca la de 40.000 km · 4 ítems")).toBeTruthy()
  expect(screen.queryByText(/Intervalo/)).toBeNull()
  expect(screen.queryByRole("button", { name: "Elegir otra" })).toBeNull()
  expect(screen.getByLabelText("Odómetro actual")).toHaveProperty("value", "40.010")
  click("Ver pauta")

  // «Continuar» no se bloquea: valida al tocarlo, dice cuántos ítems faltan y se queda en la pauta.
  expect(screen.getByRole("button", { name: "Continuar a fotos" })).toHaveProperty("disabled", false)
  click("Continuar a fotos")
  expect(await screen.findByText("Faltan 4 ítems por marcar.")).toBeTruthy()
  expect(screen.getByText(/Paso 2 de 4/)).toBeTruthy()
  expect(screen.getByText("Confirmar con pauta del fabricante")).toBeTruthy()
  // SIM-APP-1: «Todo realizado» marca el sistema y abre el siguiente; no hay un segundo «Listo».
  click(/^Todo realizado en Motor/)
  click(/^Todo realizado en Frenos/)
  expect(screen.queryByRole("button", { name: /^Listo · / })).toBeNull()
  expect(screen.getByText("Pauta completa.")).toBeTruthy()
  click("Continuar a fotos")

  for (const [label, name] of [["Filtros usados", "Filtros usados"], ["Sticker de mantención realizada", "Sticker de mantención realizada"]] as const) {
    fireEvent.change(screen.getByLabelText(`Tomar foto de ${label}`), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } })
    expect(await screen.findByRole("img", { name: `Foto: ${name}` })).toBeTruthy()
  }
  // «Revisar registro» queda habilitado: sin notas valida al tocarlo y dice qué falta.
  click("Revisar registro")
  expect(await screen.findByText("Escribe tus notas, o toca «Sin novedad» si no hay nada que anotar.")).toBeTruthy()
  expect(screen.getByText(/Paso 3 de 4/)).toBeTruthy()
  // El atajo llena el campo de un toque y sigue siendo editable.
  click("Sin novedad")
  expect(screen.getByLabelText(/^Notas/)).toHaveProperty("value", "Sin novedad")
  click("Revisar registro")
  expect(screen.getByText("Firmas como Javier Roa. Después de guardar no se puede editar.")).toBeTruthy()

  // «Cambiar» vuelve directo a Revisar.
  click("Cambiar fotos y notas")
  expect(await screen.findByText(/Paso 3 de 4/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText(/^Notas/), { target: { value: "Sin novedad. Sticker nuevo." } })
  click("Volver a revisar")
  expect(await screen.findByText("Sin novedad. Sticker nuevo.")).toBeTruthy()
  await options.beforeSign?.()
  click("Firmar y guardar")
}

/**
 * Deja terminado lo que la app del mecánico alcanzó a dejar en vuelo. Al abrir, la app
 * refresca el catálogo en segundo plano (varias lecturas y escrituras en IndexedDB,
 * deduplicadas por cuenta en el módulo). Si la prueba termina antes de que acabe, ese
 * refresco sigue corriendo ya con la prueba siguiente en marcha: su escritura de
 * «catálogo + otros equipos» cae en la base NUEVA y la pantalla muestra el catálogo
 * de la prueba anterior (con la carga de la máquina la ventana se alarga y la prueba
 * de «Abrir la OT» hacía clic sobre la OT de otra prueba). Se desmonta primero, para
 * que nada nuevo arranque, y se espera ese refresco con la API pública: si hay uno en
 * vuelo, `refreshCatalog` devuelve el mismo; si no, hace uno rápido contra el mismo servidor simulado.
 */
export async function settleBackgroundWork() {
  cleanup()
  await refreshCatalog(USER.id)
}

/** Hooks de la suite: IndexedDB limpio, servidor simulado y el trabajo de fondo asentado al terminar cada prueba. */
export function setupMantAppSuite(commitGate: { hold: Promise<void> | null }) {
  // Cada paso espera a IndexedDB y a un servidor simulado: con la máquina cargada el
  // 1 s por defecto de `findBy*`/`waitFor` no alcanza aunque la app funcione bien.
  // Es sólo paciencia: ninguna aserción cambia.
  const defaultAsyncTimeout = getConfig().asyncUtilTimeout
  beforeAll(() => { configure({ asyncUtilTimeout: 5_000 }) })
  afterAll(() => { configure({ asyncUtilTimeout: defaultAsyncTimeout }) })

  beforeEach(async () => {
    await freshDb()
    resetBootForTests()
    calls.length = 0
    vi.stubGlobal("crypto", webcrypto)
    Element.prototype.scrollTo = vi.fn()
    Element.prototype.scrollIntoView = vi.fn()
    URL.createObjectURL = vi.fn(() => "blob:foto")
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(async () => {
    commitGate.hold = null
    await settleBackgroundWork()
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true })
    window.history.replaceState(null, "", "/")
    vi.unstubAllGlobals()
  })
}
