import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"

const { requirePermission, listIntakePages, listWorksites, getReview, kickReads, reader } = vi.hoisted(() => ({
  requirePermission: vi.fn(), listIntakePages: vi.fn(), listWorksites: vi.fn(), getReview: vi.fn(), kickReads: vi.fn(),
  reader: { status: vi.fn(), settings: vi.fn(), commandCodeKey: vi.fn(), catalog: vi.fn() },
}))

vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`REDIRIGE ${url}`) },
  notFound: () => { throw new Error("NOT_FOUND") },
}))
vi.mock("@/lib/auth/can", () => ({
  requirePermission,
  can: (session: Session | null, permission: string) => Boolean((session?.user as { permissions?: string[] } | undefined)?.permissions?.includes(permission)),
}))
vi.mock("@/lib/services/inspection-forms/paper-reader-settings", () => ({
  readPaperReaderAdminStatus: reader.status,
  loadPaperReaderSettings: reader.settings,
  loadCommandCodeApiKey: reader.commandCodeKey,
  localReaderUrl: () => "http://lector-manuscrito:8080",
}))
vi.mock("@/lib/services/inspection-forms/paper-reader-client", () => ({ listCommandCodeModels: reader.catalog }))
vi.mock("@/lib/auth/scope", () => ({ resolveWorksiteScope: () => ({ mode: "all" }) }))
vi.mock("@/lib/services/prevention-inspections", () => ({ listInspectionWorksites: listWorksites }))
vi.mock("@/lib/services/prevention-inspections-access", () => ({ NOT_FOUND: "Inspección no encontrada o fuera de alcance." }))
vi.mock("@/lib/services/prevention-inspections/paper-header-reads", () => ({ kickPaperHeaderReads: kickReads }))
vi.mock("@/lib/services/prevention-inspections/paper-intake", () => ({
  listIntakePages, getIntakePageForReview: getReview,
}))
vi.mock("./_components/queue-screen", () => ({ QueueScreen: () => null }))
vi.mock("./_components/review-screen", () => ({ ReviewScreen: () => null }))
vi.mock("@/components/ui/page-header", () => ({ PageHeader: () => null, Breadcrumbs: () => null }))

import ReportesTurnoPage from "./page"
import ReviewIntakePage from "./[pageId]/page"
import { reviewOf, summaryOf } from "./_lib/test-fixtures"

const SESSION = { user: { id: "u-1", permissions: ["prevention:inspections:ingest"] } } as unknown as Session

type Element = { props: Record<string, unknown> }

beforeEach(() => {
  requirePermission.mockReset().mockResolvedValue(SESSION)
  listIntakePages.mockReset()
  listWorksites.mockReset().mockResolvedValue([{ id: "ws-1", name: "Santa Fe" }])
  getReview.mockReset()
  kickReads.mockReset()
  for (const mock of Object.values(reader)) mock.mockReset()
  reader.settings.mockResolvedValue({ provider: "local", enabled: false, model: "", effort: "", autoRegister: true, config: null })
})

describe("/mantencion/reportes-turno", () => {
  it("sin el permiso de carga manda a /forbidden y no lee la cola", async () => {
    requirePermission.mockRejectedValue(new Error("Forbidden"))
    await expect(ReportesTurnoPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRIGE /forbidden")
    expect(requirePermission).toHaveBeenCalledWith("prevention:inspections:ingest")
    expect(listIntakePages).not.toHaveBeenCalled()
  })

  it("abre en Pendientes y cuenta las tres pestañas con una sola lectura", async () => {
    listIntakePages.mockResolvedValue([
      summaryOf({ id: "a" }), summaryOf({ id: "b" }), summaryOf({ id: "c", status: "registered" }), summaryOf({ id: "d", status: "discarded" }),
    ])
    const element = await ReportesTurnoPage({ searchParams: Promise.resolve({}) }) as unknown as Element
    expect(listIntakePages).toHaveBeenCalledTimes(1)
    expect((element.props.pages as { id: string }[]).map((page) => page.id)).toEqual(["a", "b"])
    expect(element.props.counts).toEqual({ pending: 2, registered: 1, discarded: 1 })
    expect(element.props.worksites).toEqual([{ id: "ws-1", name: "Santa Fe" }])
  })

  it("quien sólo sube papeles no ve ni lee la configuración del lector", async () => {
    listIntakePages.mockResolvedValue([])
    const element = await ReportesTurnoPage({ searchParams: Promise.resolve({}) }) as unknown as Element
    expect(element.props.readerSettings).toBeNull()
    expect(reader.status).not.toHaveBeenCalled()
    expect(reader.commandCodeKey).not.toHaveBeenCalled()
  })

  it("con admin:config recibe la configuración y el catálogo de Command Code, sin ninguna llave", async () => {
    requirePermission.mockResolvedValue({ user: { id: "u-1", permissions: ["prevention:inspections:ingest", "admin:config"] } })
    listIntakePages.mockResolvedValue([])
    const status = { fields: {}, hasStoredSettings: true, canStoreSecrets: true }
    reader.status.mockResolvedValue(status)
    reader.settings.mockResolvedValue({
      provider: "commandcode", enabled: true, model: "claude-sonnet-5-5", effort: "low", autoRegister: false,
      config: { provider: "commandcode", apiKey: "cc-secreta", model: "claude-sonnet-5-5", effort: "low" },
    })
    reader.commandCodeKey.mockResolvedValue("cc-secreta")
    reader.catalog.mockResolvedValue([
      { id: "a/vision", label: "Vision", endpoints: [], vision: true },
      { id: "b/texto", label: "Texto", endpoints: [], vision: false },
    ])

    const element = await ReportesTurnoPage({ searchParams: Promise.resolve({}) }) as unknown as Element

    expect(reader.catalog).toHaveBeenCalledWith("cc-secreta")
    expect(element.props.readerSettings).toEqual({
      status, provider: "commandcode", enabled: true, model: "claude-sonnet-5-5", effort: "low", autoRegister: false,
      localUrl: "http://lector-manuscrito:8080",
      commandCodeModels: [{ id: "a/vision", label: "Vision" }],
    })
    expect(JSON.stringify(element.props.readerSettings)).not.toContain("cc-secreta")
  })

  it("dispara la lectura de la letra si el encabezado o el detalle de una página pendiente todavía pueden leerse", async () => {
    const kicked = async (pages: ReturnType<typeof summaryOf>[]) => {
      kickReads.mockReset()
      listIntakePages.mockResolvedValue(pages)
      await ReportesTurnoPage({ searchParams: Promise.resolve({}) })
      return kickReads.mock.calls.length
    }
    // Todo leído (o fallido sin remedio): no hay nada que disparar.
    expect(await kicked([summaryOf({ headerRead: "done", detailRead: "done" }), summaryOf({ headerRead: "failed", detailRead: "failed" })])).toBe(0)
    // El encabezado ya se leyó pero el detalle espera turno o no se leyó: se dispara.
    expect(await kicked([summaryOf({ headerRead: "done", detailRead: "pending" })])).toBe(1)
    expect(await kicked([summaryOf({ headerRead: "done", detailRead: "off" })])).toBe(1)
    // Y al revés.
    expect(await kicked([summaryOf({ headerRead: "pending", detailRead: "done" })])).toBe(1)
    expect(await kicked([summaryOf({ headerRead: "off", detailRead: "done" })])).toBe(1)
    // Una página ya registrada no se lee más.
    expect(await kicked([summaryOf({ status: "registered", headerRead: "off", detailRead: "pending" })])).toBe(0)
    // Ya leída y sin decidir si se registra sola (el registro recién encendido, por ejemplo): se dispara.
    expect(await kicked([summaryOf({ headerRead: "done", detailRead: "done", autoRegister: { state: "waiting" } })])).toBe(1)
    expect(await kicked([summaryOf({ headerRead: "done", detailRead: "done", autoRegister: { state: "skipped", reasons: ["Motivo"] } })])).toBe(0)
  })

  it("?estado=registrados muestra las registradas", async () => {
    listIntakePages.mockResolvedValue([summaryOf({ id: "a" }), summaryOf({ id: "c", status: "registered" })])
    const element = await ReportesTurnoPage({ searchParams: Promise.resolve({ estado: "registrados" }) }) as unknown as Element
    expect((element.props.pages as { id: string }[]).map((page) => page.id)).toEqual(["c"])
  })
})

describe("/mantencion/reportes-turno/[pageId]", () => {
  it("sin el permiso manda a /forbidden", async () => {
    requirePermission.mockRejectedValue(new Error("Forbidden"))
    await expect(ReviewIntakePage({ params: Promise.resolve({ pageId: "inspg-1" }), searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRIGE /forbidden")
    expect(getReview).not.toHaveBeenCalled()
  })

  it("una página inexistente o fuera de alcance responde 404", async () => {
    getReview.mockRejectedValue(new Error("Inspección no encontrada o fuera de alcance."))
    await expect(ReviewIntakePage({ params: Promise.resolve({ pageId: "x" }), searchParams: Promise.resolve({}) })).rejects.toThrow("NOT_FOUND")
  })

  it("pasa ?fecha= al servicio sólo si es una fecha válida, y la usa como día de la revisión", async () => {
    getReview.mockResolvedValue(reviewOf())
    await ReviewIntakePage({ params: Promise.resolve({ pageId: "inspg-1" }), searchParams: Promise.resolve({ fecha: "2026-11-20" }) })
    expect(getReview).toHaveBeenLastCalledWith("inspg-1", expect.anything(), { date: "2026-11-20" })
    await ReviewIntakePage({ params: Promise.resolve({ pageId: "inspg-1" }), searchParams: Promise.resolve({ fecha: "mañana" }) })
    expect(getReview).toHaveBeenLastCalledWith("inspg-1", expect.anything(), { date: undefined })
  })
})
