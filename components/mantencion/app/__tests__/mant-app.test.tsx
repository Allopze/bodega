// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { webcrypto } from "node:crypto"
import { Blob as NodeBlob } from "node:buffer"
import { act, cleanup, configure, fireEvent, getConfig, render, screen, waitFor, within } from "@testing-library/react"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { ENTRY, UUID, catalog, equipment, freshDb, workOrder } from "@/lib/mantencion/client/__tests__/fixtures"
import { refreshCatalog } from "@/lib/mantencion/client/catalog-sync"
import { STORE, idbGetAll } from "@/lib/mantencion/client/db"
import { loadDraft, saveDraft } from "@/lib/mantencion/client/drafts"
import { draftPhotoIds, newDraft, type FlowDraft } from "@/lib/mantencion/client/flow-types"
import { deletePhotos, getPhoto, putPhoto } from "@/lib/mantencion/client/photo-store"
import type { QueueRecordItem, StoredPhoto } from "@/lib/mantencion/client/types"
import { MantApp, resetBootForTests } from "../mant-app"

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

const USER = { id: "u-1", name: "Javier Roa", email: "javier@e2e.chome.cl" }
const CATALOG = catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })])
const calls: Array<{ method: string; url: string; auth: string | null; body?: unknown }> = []

/** `recordsDown`: el servidor no recibe registros (503): el registro se queda en la cola, sin enviar, y sus fotos siguen en el teléfono. */
function installServer(options: { online: boolean; catalog?: typeof CATALOG; recordsDown?: boolean }) {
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
    if (path.includes("/sync/catalogo")) return path.includes("alcance=todos") ? json({ version: "o1", equipment: [] }, 200, { etag: '"o1"' }) : json(options.catalog ?? CATALOG, 200, { etag: '"v1"' })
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

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }))
const typePin = (pin: string) => { for (const digit of pin) fireEvent.click(within(screen.getByRole("group", { name: "Teclado numérico" })).getByRole("button", { name: digit })) }

async function definePin() {
  render(<MantApp sessionUser={USER} appVersion="test" renderedAt={new Date().toISOString()} />)
  await screen.findByRole("heading", { name: "Define tu PIN" })
  typePin("1234")
  await screen.findByRole("heading", { name: "Repite tu PIN" })
  typePin("1234")
}

async function openAndDefinePin() {
  await definePin()
  // El saludo también está en la pantalla del PIN: la de inicio se reconoce por «Nuevo registro» y por traer el catálogo.
  await screen.findByRole("region", { name: "Nuevo registro" })
  await screen.findByRole("region", { name: "Le toca mantención" })
}

/** Una foto guardada en el teléfono (Blob de Node, que IndexedDB también guarda en esta prueba). */
function storedPhoto(id: string, kind: StoredPhoto["kind"]): StoredPhoto {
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
function recordStorageOrder(): { log: string[]; stop: () => void } {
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

/** Retiene la firma justo antes de encolar hasta que se llame a `release()`. */
function holdCommit(): { release: () => void } {
  let open: () => void = () => {}
  commitGate.hold = new Promise<void>((resolve) => { open = resolve })
  return {
    release: () => {
      commitGate.hold = null
      open()
    },
  }
}

/** Tras firmar, con la cola ya escrita: el borrador no reaparece, el registro está en la cola y sus fotos siguen en el teléfono. */
async function expectSignedWithPhotos() {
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
 * Preventiva completa desde «Le toca mantención» hasta «Firmar y guardar». `beforeSign` corre justo antes del último
 * toque (sirve para simular que una foto se pierde con la pantalla ya lista para firmar).
 */
async function signPreventive(options: { beforeSign?: () => Promise<void> } = {}) {
  const due = screen.getByRole("region", { name: "Le toca mantención" })
  fireEvent.click(within(due).getByRole("button", { name: /KA-140/ }))
  expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "40010" } })
  expect(await screen.findByText(/toca la de/)).toBeTruthy()
  expect(screen.getByText(/^Intervalo que toca/)).toBeTruthy()
  expect(screen.getByRole("button", { name: "Elegir otro intervalo" })).toBeTruthy()
  expect(screen.getByLabelText("Odómetro actual")).toHaveProperty("value", "40.010")
  click("Ver pauta")

  // «Continuar» no se bloquea: valida al tocarlo, dice cuántos ítems faltan y se queda en la pauta.
  expect(screen.getByRole("button", { name: "Continuar a fotos" })).toHaveProperty("disabled", false)
  click("Continuar a fotos")
  expect(await screen.findByText("Faltan 4 ítems por marcar.")).toBeTruthy()
  expect(screen.getByText(/Paso 3 de 5/)).toBeTruthy()
  expect(screen.getByText("Confirmar con pauta del fabricante")).toBeTruthy()
  click(/^Todo realizado en Motor/)
  click(/^Listo · seguir con Frenos/)
  click(/^Todo realizado en Frenos/)
  click(/^Listo · cerrar Frenos/)
  expect(screen.getByText("Pauta completa.")).toBeTruthy()
  click("Continuar a fotos")

  for (const [label, name] of [["Filtros usados", "Filtros usados"], ["Sticker de mantención realizada", "Sticker de mantención realizada"]] as const) {
    fireEvent.change(screen.getByLabelText(`Tomar foto de ${label}`), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } })
    expect(await screen.findByRole("img", { name: `Foto: ${name}` })).toBeTruthy()
  }
  // «Revisar registro» queda habilitado: sin notas valida al tocarlo y dice qué falta.
  click("Revisar registro")
  expect(await screen.findByText("Escribe tus notas, o toca «Sin novedad» si no hay nada que anotar.")).toBeTruthy()
  expect(screen.getByText(/Paso 4 de 5/)).toBeTruthy()
  // El atajo llena el campo de un toque y sigue siendo editable.
  click("Sin novedad")
  expect(screen.getByLabelText(/^Notas/)).toHaveProperty("value", "Sin novedad")
  click("Revisar registro")
  expect(screen.getByText("Firmas como Javier Roa. Después de guardar no se puede editar.")).toBeTruthy()

  // «Cambiar» vuelve directo a Revisar.
  click("Cambiar notas")
  expect(await screen.findByText(/Paso 4 de 5/)).toBeTruthy()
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
async function settleBackgroundWork() {
  cleanup()
  await refreshCatalog(USER.id)
}

describe("App del mecánico (arranque, PIN, preventiva completa y envío)", () => {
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

  it("con señal: pide la credencial, define el PIN, hace la preventiva, la firma y llega con folio", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    expect(screen.getByText("Con señal")).toBeTruthy()
    expect(screen.getByText("Faena Biodiversa")).toBeTruthy()
    await signPreventive()

    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    expect(await screen.findByText("Ya llegó a la plataforma.", {}, { timeout: 5_000 })).toBeTruthy()
    expect(screen.getByText("MP-BIO-0042 · KA-140")).toBeTruthy()

    const sent = calls.filter((call) => call.url.includes("/sync/") && call.method !== "GET")
    expect(sent.filter((call) => call.method === "PUT")).toHaveLength(2)
    expect(sent.filter((call) => call.method === "POST")).toHaveLength(1)
    expect(new Set(sent.map((call) => call.auth))).toEqual(new Set(["Bearer token-u-1"]))
    // La credencial se pidió con la sesión (sin Bearer) y el catálogo con la credencial (nunca con la cookie).
    expect(calls.find((call) => call.url.endsWith("/api/mantencion/dispositivo"))?.auth).toBeNull()
    expect(calls.find((call) => call.url.endsWith("/sync/catalogo"))?.auth).toBe("Bearer token-u-1")

    click("Volver al inicio")
    expect(within(await screen.findByRole("region", { name: "Mis últimos registros" })).getByText("MP-BIO-0042")).toBeTruthy()
  })

  it("sin señal: se guarda en el teléfono con «Folio pendiente» y se envía solo cuando vuelve", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    // Se corta la señal con la app abierta (el catálogo ya está en el teléfono).
    await act(async () => {
      Object.defineProperty(navigator, "onLine", { value: false, configurable: true })
      window.dispatchEvent(new Event("offline"))
    })
    expect(await screen.findByText(/Sin señal · puedes registrar igual/)).toBeTruthy()
    await signPreventive()

    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    expect(await screen.findByText("Folio pendiente · KA-140")).toBeTruthy()
    expect(await screen.findByText(/Está guardado en el teléfono\. Se enviará solo/)).toBeTruthy()
    expect(calls.filter((call) => call.method === "POST" && call.url.endsWith("/sync/registros"))).toHaveLength(0)

    // Vuelve la señal: la cola se envía sola y la pantalla lo muestra.
    await act(async () => {
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true })
      window.dispatchEvent(new Event("online"))
    })
    expect(await screen.findByText("Ya llegó a la plataforma.", {}, { timeout: 5_000 })).toBeTruthy()
    expect(screen.getByText("MP-BIO-0042 · KA-140")).toBeTruthy()
    await waitFor(() => expect(calls.filter((call) => call.method === "POST" && call.url.endsWith("/sync/registros"))).toHaveLength(1))
  })

  it("salir a medias guarda el avance y el inicio lo ofrece para seguir; descartar es una acción aparte", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención correctiva/)
    fireEvent.click(within(await screen.findByRole("group", { name: "Equipos" })).getByRole("button", { name: /KA-140/ }))
    click("Continuar con KA-140")
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()

    // «Salir» está en la barra de arriba en cada paso (no sólo retrocediendo hasta el primero).
    click("Salir del registro")
    const dialog = await screen.findByRole("alertdialog", { name: "¿Salir del registro?" })
    expect(within(dialog).getByText(/Tu avance queda guardado en este teléfono/)).toBeTruthy()
    // Lo principal conserva el trabajo y es donde parte el foco; descartar es otra cosa, aparte.
    const save = within(dialog).getByRole("button", { name: "Guardar y salir" })
    expect(document.activeElement).toBe(save)
    expect(save.className).toContain("pri")
    expect(within(dialog).getByRole("button", { name: "Descartar registro" }).className).toContain("quiet-danger")
    fireEvent.click(within(dialog).getByRole("button", { name: "Seguir registrando" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(screen.getByText(/Paso 2 de 5/)).toBeTruthy()

    click("Salir del registro")
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Guardar y salir" }))
    const drafts = await screen.findByRole("region", { name: "Registros sin terminar" })
    expect(within(drafts).getByText("Correctiva sin terminar · KA-140 · SGCP-84")).toBeTruthy()
    expect(within(drafts).getByText("Tu avance está guardado en este teléfono.")).toBeTruthy()

    // «Seguir» abre el borrador en el mismo paso.
    fireEvent.click(within(drafts).getByRole("button", { name: /^Seguir Correctiva sin terminar/ }))
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()

    // Descartar sí lo borra, y sólo por elección explícita.
    click("Salir del registro")
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Descartar registro" }))
    expect(await screen.findByRole("region", { name: "Nuevo registro" })).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole("region", { name: "Registros sin terminar" })).toBeNull())
  })

  it("sin equipo elegido no hay nada que guardar: salir no pregunta", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención correctiva/)
    expect(await screen.findByRole("heading", { name: "¿Qué equipo vas a mantener?" })).toBeTruthy()
    click("Salir del registro")
    expect(await screen.findByRole("region", { name: "Nuevo registro" })).toBeTruthy()
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })

  it("«Continuar» sin elegir equipo no se bloquea: avisa y deja el aviso arriba", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención preventiva/)
    expect(await screen.findByRole("heading", { name: "¿Qué equipo vas a mantener?" })).toBeTruthy()
    click("Continuar")
    expect(await screen.findByText("Elige un equipo.")).toBeTruthy()
    expect(screen.getByText(/Paso 1 de 5/)).toBeTruthy()
  })

  it("correctiva: las fotos tienen su propio paso, se exigen ahí y «Cambiar» vuelve a Revisar", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    click(/^Mantención correctiva/)
    fireEvent.click(within(await screen.findByRole("group", { name: "Equipos" })).getByRole("button", { name: /KA-140/ }))
    click("Continuar con KA-140")
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "40100" } })
    click("Continuar")

    // Paso 3 · Trabajo: sin el bloque de fotos.
    expect(await screen.findByText(/Paso 3 de 5/)).toBeTruthy()
    expect(screen.queryByLabelText("Agregar foto del trabajo")).toBeNull()
    fireEvent.click(within(screen.getByRole("group", { name: "Agregar trabajo" })).getAllByRole("button")[0]!)
    click("No se cambió aceite")
    fireEvent.change(screen.getByLabelText("Trabajo realizado"), { target: { value: "Cambio de manguera" } })
    fireEvent.click(screen.getByRole("checkbox", { name: "No se usaron repuestos" }))
    fireEvent.change(screen.getByLabelText(/Conductores de las últimas 24 h/), { target: { value: "a" } })
    fireEvent.click(within(await screen.findByRole("group", { name: "Conductores encontrados" })).getAllByRole("button")[0]!)
    click("No, ya salió")
    click("Continuar a fotos")

    // Paso 4 · Fotos: se exige al menos una, con el aviso en el paso.
    expect(await screen.findByText(/Paso 4 de 5/)).toBeTruthy()
    click("Revisar registro")
    expect(await screen.findByText("Falta al menos una foto.")).toBeTruthy()
    expect(screen.getByText(/Paso 4 de 5/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Agregar foto del trabajo"), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } })
    expect(await screen.findByRole("img", { name: "Foto 1 del trabajo" })).toBeTruthy()
    click("Revisar registro")

    // Paso 5 · Revisar: «Cambiar» en Fotos lleva al paso 4 y vuelve directo a Revisar.
    expect(await screen.findByText(/Paso 5 de 5/)).toBeTruthy()
    click("Cambiar fotos")
    expect(await screen.findByText(/Paso 4 de 5/)).toBeTruthy()
    click("Volver a revisar")
    expect(await screen.findByRole("button", { name: "Firmar y guardar" })).toBeTruthy()
  })

  it("el inicio pone «Nuevo registro» tras el aviso de observaciones y antes de las listas", async () => {
    const full = catalog("u-1", [equipment({ readings: [{ value: 39_900, date: "2026-10-01", source: "MP-BIO-0001" }], state: "proxima", remaining: 100, nextReading: 40_000 })])
    full.workOrders = [workOrder({ status: "en_ejecucion", entry: ENTRY })]
    full.observations = [
      { id: "ob-1", recordId: "r-1", folio: "MP-BIO-0001", equipmentCode: "KA-140", text: "Falta la foto del sticker", by: "Alexis", createdAt: "2026-10-27T12:00:00.000Z", response: null },
      { id: "ob-2", recordId: "r-1", folio: "MP-BIO-0001", equipmentCode: "KA-140", text: "Falta el filtro", by: "Alexis", createdAt: "2026-10-27T12:05:00.000Z", response: null },
    ]
    installServer({ online: true, catalog: full })
    await openAndDefinePin()

    const aviso = screen.getByText("1 registro observado")
    expect(screen.getByText("Tu supervisor dejó observaciones. Respóndelas para cerrarlas.")).toBeTruthy()
    const nuevo = screen.getByRole("region", { name: "Nuevo registro" })
    const toca = screen.getByRole("region", { name: "Le toca mantención" })
    const ordenes = screen.getByRole("region", { name: "Órdenes de trabajo" })
    const ultimos = screen.getByRole("region", { name: "Mis últimos registros" })
    const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    // Cabecera y aviso primero; después lo que más se usa; las listas al final.
    expect(before(screen.getByRole("heading", { level: 1 }), aviso)).toBe(true)
    expect(before(aviso, nuevo)).toBe(true)
    expect(before(nuevo, toca)).toBe(true)
    expect(before(toca, ordenes)).toBe(true)
    expect(before(ordenes, ultimos)).toBe(true)
    // El botón de cada tipo sigue dentro de la región.
    expect(within(nuevo).getByRole("button", { name: /^Mantención preventiva/ })).toBeTruthy()
    expect(within(nuevo).getByRole("button", { name: /^Mantención correctiva/ })).toBeTruthy()
  })

  it("en la lectura, otro intervalo se elige con ese nombre y pide su motivo", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    fireEvent.click(within(screen.getByRole("region", { name: "Le toca mantención" })).getByRole("button", { name: /KA-140/ }))
    expect(await screen.findByText(/Paso 2 de 5/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText("Odómetro actual"), { target: { value: "40010" } })
    expect(await screen.findByText(/toca la de/)).toBeTruthy()

    click("Elegir otro intervalo")
    const chips = within(screen.getByRole("group", { name: "Intervalo a usar" })).getAllByRole("button")
    fireEvent.click(chips.find((chip) => chip.getAttribute("aria-pressed") === "false")!)
    expect(await screen.findByLabelText("¿Por qué usas otro intervalo?")).toBeTruthy()
    expect(screen.getByText(/Lo elegiste a mano\./)).toBeTruthy()
    click("Ver pauta")
    expect(await screen.findByText("Explica por qué usas otro intervalo.")).toBeTruthy()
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
    // El mismo OtSheet de siempre: ingreso/ítems/entrega/trabajo/salida, sin acciones nuevas.
    expect(screen.getByRole("button", { name: "Registrar correctiva" })).toBeTruthy()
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
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), step: 3, photos: { filtros: UUID(32), sticker: null, correctiva: [] } })

    fireEvent.click(screen.getByRole("button", { name: /^Mantención preventiva/ }))
    const dialog = await screen.findByRole("alertdialog", { name: "Ya tienes una preventiva sin terminar" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Seguir con esa" }))

    expect(await screen.findByText(/Paso 4 de 5/)).toBeTruthy()
    expect(screen.getByLabelText("Tomar foto de Filtros usados")).toBeTruthy()
    expect(screen.queryByRole("img", { name: "Foto: Filtros usados" })).toBeNull()
  })

  it("quitar una foto: el borrador guardado deja de referenciarla antes de que su blob se borre", async () => {
    installServer({ online: true })
    await putPhoto(storedPhoto(UUID(41), "filtros"))
    await saveDraft({ ...newDraft({ userId: "u-1", kind: "P", vehicleId: "veh-1" }), step: 3, photos: { filtros: UUID(41), sticker: null, correctiva: [] } })
    await openAndDefinePin()
    fireEvent.click(within(await screen.findByRole("region", { name: "Registros sin terminar" })).getByRole("button", { name: /^Seguir Preventiva sin terminar/ }))
    expect(await screen.findByRole("img", { name: "Foto: Filtros usados" })).toBeTruthy()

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
      await waitFor(async () => expect(await getPhoto(UUID(51))).toBeNull())
    } finally {
      recording.stop()
    }
    const dropped = recording.log.indexOf("borrador:sin-fotos")
    expect(dropped).toBeGreaterThanOrEqual(0)
    expect(recording.log.indexOf(`blob-borrado:${UUID(51)}`)).toBeGreaterThan(dropped)
  })

  it("firmar con una foto que ya no está en el teléfono vuelve a «Fotos», dice cuál falta y no encola el registro", async () => {
    installServer({ online: true })
    await openAndDefinePin()
    await signPreventive({
      // La foto de los filtros se pierde justo antes del último toque.
      beforeSign: async () => {
        for (const stored of await idbGetAll<StoredPhoto>(STORE.photos)) if (stored.kind === "filtros") await deletePhotos([stored.id])
      },
    })

    expect(await screen.findByText("Falta la foto de los filtros usados.")).toBeTruthy()
    expect(screen.getByText(/Paso 4 de 5/)).toBeTruthy()
    expect(await idbGetAll(STORE.queue)).toHaveLength(0)
    expect(calls.some((call) => call.url.endsWith("/sync/registros"))).toBe(false)
    // El borrador ya no apunta a la foto perdida: se vuelve a sacar y el registro sí se firma.
    await waitFor(async () => expect((await loadDraft("u-1", "P"))?.photos.filtros).toBeNull())
    fireEvent.change(screen.getByLabelText("Tomar foto de Filtros usados"), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } })
    expect(await screen.findByRole("img", { name: "Foto: Filtros usados" })).toBeTruthy()
    click("Volver a revisar")
    click("Firmar y guardar")
    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
  })

  it("«Salir» durante la firma no responde: el botón está apagado, el borrador no reaparece y las fotos del registro siguen", async () => {
    installServer({ online: true, recordsDown: true })
    await openAndDefinePin()
    const commit = holdCommit()
    await signPreventive()

    // La firma ya empezó y el registro todavía no entra a la cola: «Salir» no abre nada.
    expect(screen.getByRole("button", { name: "Salir del registro" })).toHaveProperty("disabled", true)
    fireEvent.click(screen.getByRole("button", { name: "Salir del registro" }))
    expect(screen.queryByRole("alertdialog", { name: "¿Salir del registro?" })).toBeNull()

    commit.release()
    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    await expectSignedWithPhotos()
  })

  it("con el diálogo de salir ya abierto, «Guardar y salir» y «Descartar registro» durante la firma tampoco hacen nada", async () => {
    installServer({ online: true, recordsDown: true })
    await openAndDefinePin()
    const commit = holdCommit()
    // En el navegador el diálogo deja inerte lo de atrás, así que no se puede firmar con él abierto: este caso lo cubre la guarda.
    await signPreventive({
      beforeSign: async () => {
        click("Salir del registro")
        await screen.findByRole("alertdialog", { name: "¿Salir del registro?" })
      },
    })

    const dialog = screen.getByRole("alertdialog", { name: "¿Salir del registro?" })
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar y salir" }))
    fireEvent.click(within(dialog).getByRole("button", { name: "Descartar registro" }))
    commit.release()

    expect(await screen.findByRole("heading", { name: "Registro guardado" })).toBeTruthy()
    // Si «Guardar y salir» hubiera corrido, la app mostraría el aviso de avance guardado y volvería al inicio.
    expect(screen.queryByText("Avance guardado en este teléfono.")).toBeNull()
    await expectSignedWithPhotos()
  })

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
