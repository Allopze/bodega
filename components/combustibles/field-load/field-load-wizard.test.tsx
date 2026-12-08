// @vitest-environment jsdom
import * as React from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { FieldLoadConfig, FieldLoadDraft, FieldLoadSubmitter, SubmitOutcome } from "./types"

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => router }))
/** Lo que hay en IndexedDB al abrir el formulario: un borrador a medias y las identidades verificadas por rol. */
const device = vi.hoisted(() => ({
  draft: null as Record<string, unknown> | null,
  photos: {} as Record<string, { blob: Blob; fileName: string }>,
  identities: {} as Record<string, unknown>,
}))
vi.mock("@/lib/pwa/tae-offline-queue", () => ({
  getTaeDraft: vi.fn(async () => device.draft),
  saveTaeDraft: vi.fn().mockResolvedValue(undefined),
  clearTaeDraft: vi.fn().mockResolvedValue(undefined),
  getTaeDraftPhotos: vi.fn(async () => device.photos),
  saveTaeDraftPhotos: vi.fn().mockResolvedValue(undefined),
  getTaeIdentity: vi.fn(async (_scopeKey: string, role: string) => device.identities[role] ?? null),
  saveTaeIdentity: vi.fn().mockResolvedValue(undefined),
}))
vi.mock("@/lib/pwa/image-compress", () => ({ compressPhoto: vi.fn(async (file: File) => file) }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }))

const { FieldLoadWizard } = await import("./field-load-wizard")

/**
 * El formulario por pasos lo usan el QR público y el registro autenticado. Estas
 * pruebas fijan que, sin las propiedades opcionales del registro autenticado,
 * se comporta exactamente como antes: seis pasos, fotos exigidas, nada de fecha
 * propia en el envío y la pantalla final de siempre.
 */
const CONFIG: FieldLoadConfig = {
  worksite: { id: "ws-1", name: "Biodiversa" },
  loadingPoint: { id: "lp-1", name: "Surtidor principal", type: "tae" },
  vehicles: [{ id: "veh-1", code: "CA-14", plate: "KPRT14", type: "camion", meterType: "odometer", tankCapacityLiters: 400, products: [{ id: "prod-1", name: "Diésel", unit: "liter" }] }],
  supplyMedia: [{ id: "medium-1", name: "TAE" }],
}

const next = () => screen.getByRole("button", { name: "Siguiente" })
const byId = (id: string) => document.getElementById(id)!
const photo = () => new File([new Uint8Array([1, 2, 3])], "foto.jpg", { type: "image/jpeg" })

beforeEach(() => {
  vi.clearAllMocks()
  device.draft = null
  device.photos = {}
  device.identities = {}
})
afterEach(cleanup)

function renderWizard(submit: FieldLoadSubmitter = vi.fn(async () => ({ kind: "sent" as const }))) {
  render(<FieldLoadWizard config={CONFIG} scopeKey="public:ws-1:lp-1" submit={submit} identityTransport={null} />)
  return submit
}

describe("FieldLoadWizard sin las propiedades del registro autenticado", () => {
  it("son seis pasos, el primero es el equipo y no hay «Atrás» ni paso previo", () => {
    renderWizard()
    expect(screen.getByText("Paso 1 de 6")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Equipo" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Atrás" })).toBeNull()
    expect(screen.getByRole("textbox", { name: "Buscar equipo por código o patente" })).toBeInTheDocument()
  })

  it("la foto del tablero se exige y no se ofrece como opcional", () => {
    renderWizard()
    fireEvent.click(screen.getByRole("option", { name: /CA-14/ }))
    fireEvent.click(next())
    expect(screen.getByText("Paso 2 de 6")).toBeInTheDocument()
    expect(screen.queryByText(/\(opcional\)/)).toBeNull()
    fireEvent.change(byId("tae-meter-reading"), { target: { value: "182310" } })
    fireEvent.click(next())
    expect(screen.getByText("Falta la foto del tablero con la lectura.")).toBeInTheDocument()
    expect(screen.getByText("Paso 2 de 6")).toBeInTheDocument()
  })

  it("el envío no lleva fecha propia ni confirmación de duplicada, y la pantalla final es la de siempre", async () => {
    const submit = renderWizard()
    fireEvent.click(screen.getByRole("option", { name: /CA-14/ }))
    fireEvent.click(next())
    fireEvent.change(byId("tae-meter-reading"), { target: { value: "182310" } })
    fireEvent.change(byId("tae-evidence-odometer"), { target: { files: [photo()] } })
    await screen.findByText("Repetir foto")
    fireEvent.click(next())
    fireEvent.change(byId("tae-liters"), { target: { value: "185" } })
    fireEvent.change(byId("tae-evidence-liter_meter"), { target: { files: [photo()] } })
    await screen.findByText("Repetir foto")
    fireEvent.click(next())
    fireEvent.change(byId("tae-removed"), { target: { value: "S-1" } })
    fireEvent.change(byId("tae-evidence-removed_seal"), { target: { files: [photo()] } })
    fireEvent.change(byId("tae-installed"), { target: { value: "S-2" } })
    fireEvent.change(byId("tae-evidence-installed_seal"), { target: { files: [photo()] } })
    await screen.findAllByText("Repetir foto")
    fireEvent.click(next())
    fireEvent.change(byId("tae-driver"), { target: { value: "Juan Pérez" } })
    fireEvent.change(byId("tae-supervisor"), { target: { value: "Rodrigo Pino" } })
    fireEvent.click(next())
    expect(screen.getByText("Paso 6 de 6")).toBeInTheDocument()
    expect(screen.getByText("Al enviar, la plataforma registra la fecha y la hora. Sin conexión se usa la hora del teléfono.")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Enviar carga" }))
    expect(await screen.findByRole("heading", { name: "Carga registrada" })).toBeInTheDocument()
    expect(screen.getByText("Quedó guardada con la fecha y hora de la plataforma.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Registrar otra carga" })).toBeInTheDocument()

    const [payload, evidence] = vi.mocked(submit).mock.calls[0]!
    expect(Object.keys(payload)).not.toContain("pastLoad")
    expect(Object.keys(payload)).not.toContain("acknowledgeDuplicate")
    expect(payload).toMatchObject({ vehicleId: "veh-1", liters: 185, meterReading: 182310, worksiteId: "ws-1", loadingPointId: "lp-1" })
    expect(evidence.map((item) => item.kind).sort()).toEqual(["installed_seal", "liter_meter", "odometer", "removed_seal"])
  })

  it("litros sobre la capacidad del estanque se rechazan en el propio paso, sin enviar ni pedir confirmar nada", async () => {
    const submit = renderWizard()
    fireEvent.click(screen.getByRole("option", { name: /CA-14/ }))
    fireEvent.click(next())
    fireEvent.change(byId("tae-meter-reading"), { target: { value: "182310" } })
    fireEvent.change(byId("tae-evidence-odometer"), { target: { files: [photo()] } })
    await screen.findByText("Repetir foto")
    fireEvent.click(next())
    fireEvent.change(byId("tae-liters"), { target: { value: "500" } })
    fireEvent.change(byId("tae-evidence-liter_meter"), { target: { files: [photo()] } })
    await screen.findByText("Repetir foto")
    fireEvent.click(next())
    expect(screen.getByText(/superan la capacidad del estanque/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Registrar de todos modos" })).toBeNull()
    expect(submit).not.toHaveBeenCalled()
  })
})

/** Una carga completa, dejada a medias en el resumen final (paso 6). */
const COMPLETE_DRAFT: FieldLoadDraft = {
  vehicleId: "veh-1",
  productId: "prod-1",
  supplyMediumId: "medium-1",
  meterReading: "182310",
  liters: "185",
  removedSealNumber: "S-1",
  installedSealNumber: "S-2",
  noRemovedSeal: false,
  noInstalledSeal: false,
  noSealReason: "",
  driverName: "",
  supervisorName: "",
  notes: "",
}
const stored = (fileName: string) => ({ blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), fileName })
const STORED_PHOTOS = { odometer: stored("o.jpg"), liter_meter: stored("l.jpg"), removed_seal: stored("r.jpg"), installed_seal: stored("i.jpg") }
const TRANSPORT = { url: "/api/tae/identity", body: (rut: string) => ({ accessToken: "tok", rut }) }
const VERIFIED = {
  driver: { id: "w-1", name: "Juan Pérez", loadAlias: "alias-1" },
  supervisor: { id: "w-2", name: "Rodrigo Pino", loadAlias: "alias-1" },
}

async function untilRestored() {
  await screen.findByText(/Recuperamos la carga que dejaste a medias/)
  // La identidad recuperada se lee de IndexedDB después del borrador.
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
}

describe("FieldLoadWizard: la verificación por RUT sobrevive a una recarga (revisión 2026-12-08, M4)", () => {
  it("la carga recuperada sale con las personas verificadas, sin «manualIdentity»", async () => {
    device.draft = { draft: COMPLETE_DRAFT, step: "review", identity: { loadAlias: "alias-1", driverWorkerId: "w-1", supervisorWorkerId: "w-2" } }
    device.photos = STORED_PHOTOS
    device.identities = VERIFIED
    const submit = vi.fn<FieldLoadSubmitter>(async () => ({ kind: "sent" }))
    render(<FieldLoadWizard config={CONFIG} scopeKey="ws-1:lp-1" submit={submit} identityTransport={TRANSPORT} />)
    await untilRestored()
    expect(await screen.findByText("Juan Pérez")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Enviar carga" }))
    await screen.findByRole("heading", { name: "Carga registrada" })
    expect(submit.mock.calls[0]![0]).toMatchObject({
      driverWorkerId: "w-1",
      driverName: "Juan Pérez",
      supervisorWorkerId: "w-2",
      supervisorName: "Rodrigo Pino",
      manualIdentity: false,
    })
  })

  it.each([
    ["el borrador dice que nadie quedó verificado («Cambiar» antes de recargar)", { loadAlias: "alias-1", driverWorkerId: null, supervisorWorkerId: null }, VERIFIED],
    ["la verificación del caché es de otra carga", { loadAlias: "alias-1", driverWorkerId: "w-1", supervisorWorkerId: "w-2" }, {
      driver: { ...VERIFIED.driver, loadAlias: "alias-anterior" },
      supervisor: { ...VERIFIED.supervisor, loadAlias: "alias-anterior" },
    }],
    ["el borrador es de antes de guardar la identidad", undefined, VERIFIED],
  ])("no da por verificado a nadie si %s", async (_case, identity, identities) => {
    device.draft = { draft: COMPLETE_DRAFT, step: "review", ...(identity ? { identity } : {}) }
    device.photos = STORED_PHOTOS
    device.identities = identities
    const submit = vi.fn<FieldLoadSubmitter>(async () => ({ kind: "sent" }))
    render(<FieldLoadWizard config={CONFIG} scopeKey="ws-1:lp-1" submit={submit} identityTransport={TRANSPORT} />)
    await untilRestored()

    fireEvent.click(screen.getByRole("button", { name: "Enviar carga" }))
    expect(await screen.findByText("Verifica el RUT del conductor o escribe su nombre.")).toBeInTheDocument()
    expect(submit).not.toHaveBeenCalled()
  })

  it("«Corregir y reenviar» otra carga no hereda la persona verificada de la que estaba en pantalla", async () => {
    device.draft = { draft: COMPLETE_DRAFT, step: "review", identity: { loadAlias: "alias-1", driverWorkerId: "w-1", supervisorWorkerId: "w-2" } }
    device.photos = STORED_PHOTOS
    device.identities = VERIFIED
    const submit = vi.fn<FieldLoadSubmitter>(async () => ({ kind: "sent" }))
    const props = { config: CONFIG, scopeKey: "ws-1:lp-1", submit, identityTransport: TRANSPORT }
    const { rerender } = render(<FieldLoadWizard {...props} />)
    await untilRestored()
    expect(await screen.findByText("Juan Pérez")).toBeInTheDocument()

    const evidence = (["odometer", "liter_meter", "removed_seal", "installed_seal"] as const).map((kind) => ({ kind, ...stored(`${kind}.jpg`) }))
    const payload = { vehicleId: "veh-1", productId: "prod-1", supplyMediumId: "medium-1", meterReading: 182400, liters: 120, removedSealNumber: "S-7", installedSealNumber: "S-8", driverName: "Pedro Soto", supervisorName: "Ana Ruiz" }
    rerender(<FieldLoadWizard {...props} resume={{ nonce: "q-1:1", payload, evidence, message: "Revisa la carga." }} />)
    await act(async () => { await Promise.resolve() })

    fireEvent.click(screen.getByRole("button", { name: "Enviar carga" }))
    await screen.findByRole("heading", { name: "Carga registrada" })
    expect(submit.mock.calls[0]![0]).toMatchObject({ driverWorkerId: "", driverName: "Pedro Soto", supervisorWorkerId: "", supervisorName: "Ana Ruiz", manualIdentity: true })
  })
})

describe("FieldLoadWizard: un envío en vuelo no manda sobre la carga siguiente (revisión 2026-12-08, M6)", () => {
  it.each<[string, SubmitOutcome]>([
    ["un rechazo del servidor", { kind: "rejected", message: "Los litros no cuadran.", field: "liters" }],
    ["el envío exitoso", { kind: "sent", href: "/tae/resultado/tok-1" }],
    ["el envío exitoso sin pantalla propia", { kind: "sent" }],
    ["el corte de red que encola", { kind: "queued" }],
  ])("tras «Guardar y enviar después», %s de la carga guardada no toca el formulario nuevo", async (_case, late) => {
    device.draft = { draft: { ...COMPLETE_DRAFT, driverName: "Juan Pérez", supervisorName: "Rodrigo Pino" }, step: "review" }
    device.photos = STORED_PHOTOS
    let finish!: (outcome: SubmitOutcome) => void
    const submit = vi.fn<FieldLoadSubmitter>(() => new Promise((resolve) => { finish = resolve }))
    const enqueue = vi.fn<FieldLoadSubmitter>(async () => ({ kind: "queued" }))
    const onOutcome = vi.fn()
    render(<FieldLoadWizard config={CONFIG} scopeKey="ws-1:lp-1" submit={submit} enqueue={enqueue} identityTransport={null} onOutcome={onOutcome} />)
    await untilRestored()

    fireEvent.click(screen.getByRole("button", { name: "Enviar carga" }))
    expect(await screen.findByRole("button", { name: /Enviando/ })).toBeDisabled()
    fireEvent.click(screen.getByRole("button", { name: "Guardar y enviar después" }))
    expect(await screen.findByText("Paso 1 de 6")).toBeInTheDocument()
    // El formulario nuevo no queda «ocupado» esperando el envío de la carga guardada.
    expect(document.querySelector("[aria-busy='true']")).toBeNull()

    // El operador ya empezó la carga siguiente.
    fireEvent.click(screen.getByRole("option", { name: /CA-14/ }))
    fireEvent.click(next())
    expect(screen.getByText("Paso 2 de 6")).toBeInTheDocument()

    await act(async () => { finish(late); await Promise.resolve() })

    expect(screen.getByText("Paso 2 de 6")).toBeInTheDocument()
    expect(screen.queryByText("No se pudo enviar la carga.")).toBeNull()
    expect(screen.queryByRole("heading", { name: "Carga registrada" })).toBeNull()
    expect(router.push).not.toHaveBeenCalled()
    expect(onOutcome).toHaveBeenCalledTimes(1)
    expect(onOutcome).toHaveBeenCalledWith({ kind: "queued" }, false)
    // Ambos caminos llevan la misma clave: la cola y el envío directo son la misma carga para el servidor.
    expect(enqueue.mock.calls[0]![0].clientSubmissionId).toBe(submit.mock.calls[0]![0].clientSubmissionId)
  })

  it("sin guardar para después, el resultado del envío sí se aplica a su formulario", async () => {
    device.draft = { draft: { ...COMPLETE_DRAFT, driverName: "Juan Pérez", supervisorName: "Rodrigo Pino" }, step: "review" }
    device.photos = STORED_PHOTOS
    let finish!: (outcome: SubmitOutcome) => void
    const submit = vi.fn<FieldLoadSubmitter>(() => new Promise((resolve) => { finish = resolve }))
    render(<FieldLoadWizard config={CONFIG} scopeKey="ws-1:lp-1" submit={submit} enqueue={vi.fn()} identityTransport={null} />)
    await untilRestored()

    fireEvent.click(screen.getByRole("button", { name: "Enviar carga" }))
    await act(async () => { finish({ kind: "rejected", message: "Los litros no cuadran.", field: "liters" }); await Promise.resolve() })

    expect(screen.getByText("Paso 3 de 6")).toBeInTheDocument()
    expect(screen.getByText("No se pudo enviar la carga.")).toBeInTheDocument()
  })
})
