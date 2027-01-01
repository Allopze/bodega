// @vitest-environment jsdom
import type * as React from "react"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Ficha única del vehículo (crítica 2026-11-15, paso 4a): las puertas de cada pestaña, el
 * «Resumen» y las direcciones viejas. Qué áreas ve cada perfil lo fija
 * `lib/services/vehicle-ficha.test.ts`; aquí se simula ese contexto.
 */

const mocks = vi.hoisted(() => ({
  session: { user: { id: "u1", permissions: [], worksiteIds: [], isGlobal: true } } as unknown,
  requireAny: vi.fn(),
  can: vi.fn(),
  save: vi.fn(),
  ctx: vi.fn(),
  state: vi.fn(),
  maintenance: vi.fn(),
  fuel: vi.fn(),
  documents: vi.fn(),
  work: vi.fn(),
  position: vi.fn(),
  newOrder: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  createOrder: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  redirect: (href: string) => { throw new Error(`REDIRECT ${href}`) },
  permanentRedirect: (href: string) => { throw new Error(`REDIRECT ${href}`) },
  notFound: () => { throw new Error("NOT_FOUND") },
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh, replace: vi.fn() }),
}))
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))
vi.mock("@/components/fleet/lazy-position-map", () => ({
  LazyPositionMap: ({ label, ignition }: { label: string; ignition: boolean | null }) => (
    <div data-testid="mapa" data-ignition={ignition === null ? "null" : String(ignition)}>{label}</div>
  ),
}))
vi.mock("@/lib/auth/auth", () => ({ auth: async () => mocks.session }))
vi.mock("@/lib/auth/can", () => ({ can: mocks.can, requireAnyPermission: (...args: unknown[]) => mocks.requireAny(...args) }))
vi.mock("@/lib/services/vehicle-ficha", () => ({
  loadVehicleFichaContext: (...args: unknown[]) => mocks.ctx(...args),
  VEHICLE_FICHA_AREA_PERMISSIONS: { flota: ["flota:view"], mantencion: ["mant:records:view_worksite"], combustible: ["combustibles:view"] },
}))
vi.mock("@/lib/services/vehicle-ficha-summary", () => ({
  loadFichaState: (...args: unknown[]) => mocks.state(...args),
  loadFichaMaintenance: (...args: unknown[]) => mocks.maintenance(...args),
  loadFichaFuel: (...args: unknown[]) => mocks.fuel(...args),
  loadFichaDocuments: (...args: unknown[]) => mocks.documents(...args),
  loadFichaWork: (...args: unknown[]) => mocks.work(...args),
  loadFichaPosition: (...args: unknown[]) => mocks.position(...args),
}))
vi.mock("./_ficha/new-order", () => ({ loadNewOrderProps: (...args: unknown[]) => mocks.newOrder(...args) }))
vi.mock("@/app/(app)/mantencion/ot/actions", () => ({ createWorkOrderAction: (...args: unknown[]) => mocks.createOrder(...args) }))
vi.mock("@/lib/combustibles/period/server", () => ({ resolveFuelPeriodForPage: async () => ({ inLabel: "noviembre de 2026" }) }))
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }))
vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) => <header><h1>{title}</h1><p>{description}</p>{actions}</header>,
}))
// «Editar vehículo» pide el formulario al abrirse; su acción trae la base de datos consigo.
vi.mock("./_ficha/edit-vehicle-action", () => ({ loadVehicleEditAction: vi.fn(), loadVehicleOwnershipAction: vi.fn() }))
vi.mock("../actions", () => ({ saveVehicleOwnershipAction: mocks.save }))
vi.mock("@/lib/services/fleet-personal-use", () => ({ listPersonalUsePeriods: async () => [] }))
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("./_estado/vehicle-estado-control", () => ({ VehicleFichaEstado: () => null }))
vi.mock("./_ficha/equipment-hold-notice", () => ({ VehicleFichaEquipmentHold: () => null }))
vi.mock("@/components/ui/section-nav", () => ({
  SectionNav: ({ items, activeKey, ariaLabel }: { items: Array<{ key: string; href: string; label: string }>; activeKey: string; ariaLabel: string }) => (
    <nav aria-label={ariaLabel}>{items.map((item) => <a key={item.key} href={item.href} aria-current={item.key === activeKey ? "page" : undefined}>{item.label}</a>)}</nav>
  ),
}))

import { openVehicleFicha, openVehicleFichaArea } from "./_ficha/access"
import VehicleSummaryPage from "./page"
import { vehicleFichaDescription } from "./_ficha/ficha-chrome"
import type { NewOtSheetProps } from "@/components/mantencion/jefatura/ot/new-ot-sheet"
import type { EquipmentOpenOrder } from "@/lib/services/mantencion/equipment-open-orders"
import type { EquipmentNote } from "@/lib/services/mantencion/equipment-parts"

Element.prototype.scrollIntoView = function scrollIntoView() {}
Element.prototype.hasPointerCapture = () => false

type Area = "flota" | "mantencion" | "combustible"

function ctx(areas: Area[], permittedAreas: Area[] = areas, canEditVehicle = false) {
  return {
    vehicle: { id: "veh-1", code: "KA-115", plate: "RBYD-98", noPlate: false, typeName: "Camión", typeSlug: "camion", features: ["ampliroll"] as string[], brand: "Scania" as string | null, model: "P 410 B" as string | null, year: 2023 as number | null, worksiteId: "ws-1", worksiteName: "Santa Fe", operationalStatus: "operativo", isActive: true },
    label: "KA-115",
    hasMaintenanceProfile: true,
    permittedAreas,
    areas,
    tabs: areas.length >= 2 ? ["resumen", ...areas] : areas,
    showsPosition: areas.includes("flota"),
    canEditVehicle,
    canDecommission: false,
    canReactivate: false,
  }
}

const STOPPED: EquipmentOpenOrder = {
  id: "ot-6", folio: "OT-BIO-0006", status: "en_ejecucion", repair: true, problem: "Se cortó una manguera del turbo", systems: ["motor"], canKeepWorking: false,
  requestDate: "2026-11-10", inWorkshopSince: "2026-11-12", estimatedDelivery: "2099-01-05", mechanicName: "Pedro Soto",
}
const WORKING: EquipmentOpenOrder = {
  id: "ot-5", folio: "OT-BIO-0005", status: "asignada", repair: true, problem: "Balatas gastadas", systems: ["frenos"], canKeepWorking: true,
  requestDate: "2026-11-08", inWorkshopSince: null, estimatedDelivery: null, mechanicName: null,
}
const NOTE: EquipmentNote = {
  id: "np-5", code: "NP-2026-0005", status: "en_compra", createdAt: "2026-11-12T12:00:00.000Z", urgent: false, workOrderId: "ot-6", workOrderFolio: "OT-BIO-0006",
  lines: [{ id: "l-1", description: "Manguera de turbo", quantity: 1, unitOfMeasure: "unidad", resolution: "compra" as never }], otherChargeLines: 0,
}
const NEW_ORDER: NewOtSheetProps = {
  equipment: [{ id: "veh-1", code: "KA-115", plate: "RBYD-98", typeName: "Camión", worksiteId: "ws-1", worksiteName: "Santa Fe", unit: "km", drawingKey: null, tracked: false }],
  mechanics: null, today: "2026-11-15", defaultRequesterName: "Ana", defaultVehicleId: "veh-1",
}

const summaryPage = (sp: Record<string, string> = {}) => VehicleSummaryPage({ params: Promise.resolve({ id: "veh-1" }), searchParams: Promise.resolve(sp) })

beforeEach(() => {
  mocks.requireAny.mockResolvedValue(mocks.session)
  mocks.can.mockReturnValue(false)
  mocks.state.mockResolvedValue({ responsibleName: "Juan", status: "mantencion", since: "2026-11-02T12:00:00.000Z", reason: "Cambio de neumáticos" })
  mocks.maintenance.mockResolvedValue({
    inPlan: true,
    status: { state: "proxima", remaining: 141, nextIntervalValue: 10_000 },
    unit: "km",
    workshop: null,
    progress: { from: 400_000, current: 409_859, currentDate: "2026-11-14", next: 410_000 },
  })
  mocks.work.mockResolvedValue({ orders: [STOPPED, WORKING], works: [], notes: [NOTE] })
  mocks.position.mockResolvedValue({ place: "A 3 km al sur de Lota, Coronel", reportedAt: "2026-11-15T12:00:00.000Z", stale: false, ignition: true, speedKph: 62.4, latitude: -37.1, longitude: -73.15 })
  mocks.newOrder.mockResolvedValue(null)
  mocks.fuel.mockResolvedValue({
    vehicle: { unit: "km_per_liter" },
    performance: { mean: 2.4, normalRange: { low: 2.6, high: 3.1 } },
    pending: { carga: 2, caso: 3, pedido: 0 },
  })
  mocks.documents.mockResolvedValue({ warningDays: 30, entries: [
    { documentType: "Revisión técnica", status: { state: "por_vencer", days: 12, expiresAt: "2026-11-27" } },
    { documentType: "SOAP", status: { state: "vigente", days: 136, expiresAt: "2027-03-31" } },
  ] })
})

afterEach(() => { cleanup(); vi.clearAllMocks() })

describe("puertas de la ficha", () => {
  it("una pestaña sin el permiso de su área lleva a «Sin permiso», con la sección del área para volver", async () => {
    mocks.requireAny.mockRejectedValue(new Error("Forbidden"))
    await expect(openVehicleFichaArea("veh-1", "mantencion")).rejects.toThrow("REDIRECT /forbidden?desde=%2Fmantencion%2Fequipos")
    expect(mocks.ctx).not.toHaveBeenCalled()
  })

  it("con el permiso pero el vehículo fuera de su faena, 404: no confirma que existe", async () => {
    mocks.ctx.mockResolvedValue(ctx([], ["mantencion"]))
    await expect(openVehicleFichaArea("veh-1", "mantencion")).rejects.toThrow("NOT_FOUND")
  })

  it("un vehículo que no existe es 404", async () => {
    mocks.ctx.mockResolvedValue(null)
    await expect(openVehicleFichaArea("veh-1", "combustible")).rejects.toThrow("NOT_FOUND")
    await expect(openVehicleFicha("veh-1")).rejects.toThrow("NOT_FOUND")
  })

  it("el Resumen sin ninguna área con permiso es «Sin permiso»; con permiso pero sin faena, 404", async () => {
    mocks.ctx.mockResolvedValue(ctx([], []))
    await expect(openVehicleFicha("veh-1")).rejects.toThrow("REDIRECT /forbidden")
    mocks.ctx.mockResolvedValue(ctx([], ["flota"]))
    await expect(openVehicleFicha("veh-1")).rejects.toThrow("NOT_FOUND")
  })

  it("pide el permiso del área con el interruptor de su módulo", async () => {
    mocks.ctx.mockResolvedValue(ctx(["combustible"]))
    await openVehicleFichaArea("veh-1", "combustible")
    expect(mocks.requireAny).toHaveBeenCalledWith(["combustibles:view"], "/combustibles/consumo")
  })
})

describe("Resumen", () => {
  it("quien ve una sola área va directo a la suya, sin perder la query", async () => {
    mocks.ctx.mockResolvedValue(ctx(["combustible"]))
    await expect(summaryPage({ periodo: "2026-10" })).rejects.toThrow("REDIRECT /flota/veh-1/combustible?periodo=2026-10")
  })

  const truck = () => within(screen.getByRole("region", { name: "El equipo" }))
  const orders = () => within(screen.getByRole("region", { name: "Órdenes de trabajo" }))

  it("el camión con sus fallas, lo pendiente, la preventiva, todos los documentos y las demás áreas", async () => {
    const context = ctx(["flota", "mantencion", "combustible"])
    context.vehicle.operationalStatus = "mantencion"
    mocks.ctx.mockResolvedValue(context)
    render(await summaryPage({ periodo: "2026-11" }))

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("KA-115")
    const tabs = screen.getByRole("navigation", { name: "Ficha de KA-115" })
    expect(within(tabs).getByRole("link", { name: "Resumen" }).getAttribute("aria-current")).toBe("page")

    expect(truck().getByRole("heading", { level: 2 }).textContent).toBe("Scania P 410 B · 2023 · Ampliroll")
    expect(truck().getByText("05-01-2099")).toBeDefined()
    expect(truck().getByRole("img").getAttribute("aria-label")).toBe("KA-115, Scania P 410 B · 2023 · Ampliroll, visto de costado. Con falla: Motor y Frenos.")
    expect(truck().getByText("Detiene el equipo")).toBeDefined()
    expect(truck().getByText("Puede seguir trabajando")).toBeDefined()
    const parts = within(truck().getByRole("group", { name: "Partes de KA-115" })).getAllByRole("button")
    expect(parts.map((part) => part.textContent)).toEqual([
      "Motor con una falla que detiene el equipo", "Transmisión", "Frenos con una falla", "Neumáticos", "Hidráulico", "Eléctrico",
    ])

    expect(orders().getByRole("heading", { level: 2 }).textContent).toBe("Órdenes abiertas2")
    expect(orders().getByRole("button", { name: /Se cortó una manguera del turbo/ }).textContent).toContain("Motor · en taller desde el 12-11-2026 · Pedro Soto")
    expect(orders().getByText("Equipo detenido")).toBeDefined()
    expect(orders().getByRole("button", { name: /Balatas gastadas/ }).textContent).toContain("Frenos · pedida el 08-11-2026 · sin asignar")
    expect(orders().getByRole("link", { name: "NP-2026-0005" })).toHaveAttribute("href", "/mantencion/notas-pedido/np-5")
    expect(orders().queryByRole("button", { name: /Crear/ })).toBeNull()

    const preventive = screen.getByRole("region", { name: "Mantención preventiva y estado" })
    expect(preventive.textContent).toContain("Mantención preventiva · faltan 141 km")
    expect(preventive.textContent).toContain("Toca la de 10.000 km a los 410.000 km")
    expect(preventive.textContent).toContain("En mantención desde el 02-11-2026 · Cambio de neumáticos · Responsable: Juan")
    expect(within(preventive).getByRole("link", { name: "Historial de estado" })).toHaveAttribute("href", "/flota/veh-1/flota?periodo=2026-11#historial-estado")

    const documents = screen.getByRole("region", { name: "Documentos" })
    expect(within(documents).getAllByRole("listitem").map((item) => item.firstChild?.textContent)).toEqual(["Revisión técnica", "SOAP"])
    expect(within(documents).getByRole("link", { name: /Ver documentos/ })).toHaveAttribute("href", "/flota/veh-1/flota?periodo=2026-11#documentos")

    // El período viaja a la pestaña Combustible: la cifra que lleva es la del mismo período.
    const fuel = screen.getByRole("link", { name: /^Combustible.+Revisar pendientes/ })
    expect(fuel).toHaveAttribute("href", "/flota/veh-1/combustible?periodo=2026-11#pendiente-title")
    expect(fuel.textContent).toContain("2,4 km/L en noviembre de 2026, bajo su rango normal (2,6 a 3,1)")
    expect(fuel.textContent).toContain("2 por decidir · 3 casos en seguimiento")
    expect(fuel.textContent).toContain("Rinde peor que lo normal")
    const position = screen.getByRole("link", { name: "Ver en el mapa" })
    expect(position).toHaveAttribute("href", "/flota/monitoreo?equipo=veh-1")
    const positionCard = position.closest("article")
    expect(positionCard?.textContent).toContain("Última posición")
    expect(positionCard?.textContent).toContain("A 3 km al sur de Lota, Coronel · motor encendido · a 62 km/h")
    expect(screen.getByTestId("mapa").textContent).toBe("Mapa: A 3 km al sur de Lota, Coronel")
  })

  it("tocar una parte muestra lo suyo y vuelve a la lista; sin permiso de crear no ofrece una orden", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    mocks.work.mockResolvedValue({ orders: [STOPPED, WORKING], notes: [NOTE], works: [
      { id: "ot-1", folio: "OT-BIO-0001", description: "Cambio de correa", date: "2026-10-12", reading: 401_300, systems: ["motor"] },
    ] })
    render(await summaryPage())
    fireEvent.click(within(truck().getByRole("group", { name: "Partes de KA-115" })).getByRole("button", { name: /^Motor/ }))
    expect(orders().getByRole("heading", { level: 2, name: "Motor" })).toBeDefined()
    expect(orders().getByRole("status").textContent).toBe("Motor: 1 orden abierta")
    expect(orders().getByRole("link", { name: "Abrir OT-BIO-0006" })).toHaveAttribute("href", "/mantencion/ot/ot-6")
    expect(orders().getByText("Manguera de turbo")).toBeDefined()
    expect(orders().getByRole("link", { name: "Cambio de correa" })).toHaveAttribute("href", "/mantencion/ot/ot-1")
    expect(orders().getByText("12-10-2026 · 401.300 km")).toBeDefined()
    expect(orders().queryByRole("button", { name: /Crear/ })).toBeNull()
    fireEvent.click(orders().getByRole("button", { name: "Todas las órdenes" }))
    expect(orders().getByText("Balatas gastadas")).toBeDefined()
    // Una parte sin trabajos registrados no afirma que no los haya habido.
    fireEvent.click(within(truck().getByRole("group", { name: "Partes de KA-115" })).getByRole("button", { name: "Hidráulico" }))
    expect(orders().getByText("Sin órdenes abiertas.")).toBeDefined()
    expect(orders().getByRole("link", { name: "Ver todo el historial" })).toHaveAttribute("href", "/flota/veh-1/mantencion")
  })

  it("con teclado el foco sigue al panel: a la parte al abrirla desde la lista y a la lista al volver", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    render(await summaryPage())
    fireEvent.click(orders().getByRole("button", { name: /Balatas gastadas/ }))
    expect(document.activeElement).toBe(orders().getByRole("heading", { level: 2, name: "Frenos" }))
    fireEvent.click(orders().getByRole("button", { name: "Todas las órdenes" }))
    expect(document.activeElement).toBe(orders().getByRole("heading", { level: 2, name: /Órdenes abiertas/ }))
    // Desde los botones de las partes el foco se queda donde está.
    const motor = within(truck().getByRole("group", { name: "Partes de KA-115" })).getByRole("button", { name: /^Motor/ })
    motor.focus()
    fireEvent.click(motor)
    expect(document.activeElement).toBe(motor)
  })

  it("una reparación ya terminada que espera recepción sigue en la lista, pero no como falla que lo detiene", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    mocks.work.mockResolvedValue({ works: [], notes: null, orders: [{ ...STOPPED, status: "trabajo_terminado", inWorkshopSince: null, estimatedDelivery: null }] })
    render(await summaryPage())
    expect(orders().getByText("Se cortó una manguera del turbo")).toBeDefined()
    expect(screen.queryByText("Equipo detenido")).toBeNull()
    expect(screen.queryByText("Detiene el equipo")).toBeNull()
    expect(truck().getByRole("img").getAttribute("aria-label")).toContain("Sin fallas pendientes.")
  })

  it("con Monitoreo GPS apagado no consulta ni muestra la posición", async () => {
    mocks.ctx.mockResolvedValue({ ...ctx(["flota", "mantencion"]), showsPosition: false })
    render(await summaryPage())
    expect(mocks.position).not.toHaveBeenCalled()
    expect(screen.queryByText("Última posición")).toBeNull()
  })

  it("«Crear orden» desde una parte la lleva elegida; al crearla se queda en la ficha y la actualiza", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    mocks.newOrder.mockResolvedValue(NEW_ORDER)
    mocks.createOrder.mockResolvedValue({ ok: true, message: "", data: { id: "ot-9", folio: "OT-BIO-0009" } })
    render(await summaryPage())
    fireEvent.click(within(truck().getByRole("group", { name: "Partes de KA-115" })).getByRole("button", { name: "Hidráulico" }))
    fireEvent.click(orders().getByRole("button", { name: "Crear orden de hidráulica" }))
    const dialog = within(await screen.findByRole("dialog", { name: "Nueva orden de trabajo" }))
    expect(dialog.getByRole("button", { name: "Hidráulico" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.change(dialog.getByRole("textbox", { name: /Reparación/ }), { target: { value: "Pierde aceite el cilindro" } })
    fireEvent.click(dialog.getByRole("radio", { name: "No, queda detenido" }))
    fireEvent.click(dialog.getByRole("button", { name: "Crear orden" }))
    await vi.waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    const payload = JSON.parse(String((mocks.createOrder.mock.calls[0]![1] as FormData).get("payload")))
    expect(payload).toMatchObject({ vehicleId: "veh-1", affectedSystems: ["hidraulico"], canKeepWorking: false, repair: true })
    expect(mocks.push).not.toHaveBeenCalled()
    expect(orders().getByRole("heading", { level: 2, name: /Órdenes abiertas/ })).toBeDefined()
  })

  it("con la preventiva próxima se pide su orden con la mantención ya escrita; al día no se ofrece", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    mocks.newOrder.mockResolvedValue(NEW_ORDER)
    const view = render(await summaryPage())
    fireEvent.click(screen.getByRole("button", { name: "Crear orden de mantención" }))
    const dialog = within(await screen.findByRole("dialog", { name: "Nueva orden de trabajo" }))
    expect(dialog.getByRole("button", { name: "Mantención" }).getAttribute("aria-pressed")).toBe("true")
    expect((dialog.getByRole("textbox", { name: /línea 1/ }) as HTMLInputElement).value).toBe("Mantención de los 410.000 km (servicio de 10.000 km)")
    view.unmount()
    mocks.maintenance.mockResolvedValue({ inPlan: true, status: { state: "al_dia", remaining: 2_100, nextIntervalValue: 10_000 }, unit: "km", workshop: null, progress: { from: 400_000, current: 407_900, currentDate: "2026-11-14", next: 410_000 } })
    render(await summaryPage())
    expect(screen.queryByRole("button", { name: "Crear orden de mantención" })).toBeNull()
  })

  it("una orden que no dice qué parte falla se abre directo, y una falla sin respuesta no promete que el equipo pueda seguir", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    mocks.work.mockResolvedValue({ works: [], notes: null, orders: [
      { ...WORKING, canKeepWorking: null }, { ...WORKING, id: "ot-4", folio: "OT-BIO-0004", problem: "Ruido al andar", systems: [], canKeepWorking: null },
    ] })
    render(await summaryPage())
    expect(orders().getByRole("link", { name: /Ruido al andar/ })).toHaveAttribute("href", "/mantencion/ot/ot-4")
    expect(truck().getByText("Con falla")).toBeDefined()
    expect(truck().queryByText("Puede seguir trabajando")).toBeNull()
    expect(orders().queryByText("Repuestos pedidos")).toBeNull()
  })

  it("con el GPS atrasado dice el lugar y que el dato es viejo, no si el motor está encendido", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    mocks.position.mockResolvedValue({ place: null, reportedAt: "2026-11-15T12:00:00.000Z", stale: true, ignition: true, speedKph: 40, latitude: -37.1, longitude: -73.15 })
    render(await summaryPage())
    const positionCard = screen.getByRole("link", { name: "Ver en el mapa" }).closest("article")
    expect(positionCard?.textContent).toContain("Sin una localidad cerca")
    expect(positionCard?.textContent).toContain("dato atrasado")
    expect(positionCard?.textContent).not.toMatch(/motor|km\/h/)
    expect(screen.getByTestId("mapa").textContent).toBe("Mapa: Sin una localidad cerca")
    expect(screen.getByTestId("mapa").getAttribute("data-ignition")).toBe("null")
  })

  it("sin dibujo de su modelo quedan los botones, con «Orugas» en una máquina", async () => {
    const context = ctx(["flota", "mantencion"])
    Object.assign(context.vehicle, { typeName: "Excavadora", typeSlug: "excavadora", brand: "Caterpillar", model: "320E", features: [] })
    mocks.ctx.mockResolvedValue(context)
    render(await summaryPage())
    expect(truck().queryByRole("img")).toBeNull()
    expect(truck().getByRole("button", { name: "Orugas" })).toBeDefined()
    expect(truck().queryByRole("button", { name: "Neumáticos" })).toBeNull()
  })

  it("una máquina también se ve dibujada, y su rótulo dice «Orugas»", async () => {
    const context = ctx(["flota", "mantencion"])
    Object.assign(context.vehicle, { code: "GR-07", typeName: "Excavadora", typeSlug: "excavadora", brand: "Caterpillar", model: "320 D", year: 2011, features: [] })
    mocks.ctx.mockResolvedValue(context)
    render(await summaryPage())
    expect(truck().getByRole("img").querySelector("img")?.getAttribute("src")).toBe("/equipos/cat-320d-garra/base.webp")
    fireEvent.click(truck().getByRole("button", { name: "Orugas" }))
    expect(truck().getAllByRole("button", { name: /^Orugas/ })).toHaveLength(2)
  })

  it("sin permiso de órdenes no habla de ellas: el camión se mira, sin fallas ni partes que tocar", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    mocks.work.mockResolvedValue(null)
    render(await summaryPage())
    expect(screen.queryByRole("region", { name: "Órdenes de trabajo" })).toBeNull()
    expect(truck().getByRole("img").getAttribute("aria-label")).toBe("KA-115, Scania P 410 B · 2023 · Ampliroll, visto de costado.")
    expect(truck().queryByRole("group")).toBeNull()
  })

  it("sólo carga y muestra las áreas visibles", async () => {
    mocks.ctx.mockResolvedValue(ctx(["mantencion", "combustible"]))
    render(await summaryPage())
    for (const loader of [mocks.state, mocks.documents, mocks.position]) expect(loader).not.toHaveBeenCalled()
    expect(screen.queryByRole("region", { name: "Documentos" })).toBeNull()
    expect(screen.queryByText("Historial de estado")).toBeNull()
    expect(screen.getByRole("link", { name: /^Combustible.+Revisar pendientes/ })).toHaveAttribute("href", "/flota/veh-1/combustible#pendiente-title")
    cleanup()
    mocks.maintenance.mockClear(); mocks.work.mockClear(); mocks.newOrder.mockClear()
    mocks.ctx.mockResolvedValue(ctx(["flota", "combustible"]))
    render(await summaryPage())
    for (const loader of [mocks.maintenance, mocks.work, mocks.newOrder]) expect(loader).not.toHaveBeenCalled()
  })

  it("lo que no carga lo dice y no tumba el resto", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion", "combustible"]))
    mocks.fuel.mockRejectedValue(new Error("caída"))
    mocks.work.mockRejectedValue(new Error("caída"))
    render(await summaryPage())
    expect(screen.getAllByText("No se pudo cargar el resumen de esta área.")).toHaveLength(2)
    expect(screen.getByText(/faltan 141 km/)).toBeDefined()
  })

  it("un vehículo fuera del plan de mantención lo dice en vez de inventar un estado de pauta", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    mocks.maintenance.mockResolvedValue({ inPlan: false, status: null, unit: null, workshop: null, progress: null })
    render(await summaryPage())
    expect(screen.getByText("Fuera del plan de mantención")).toBeDefined()
    expect(screen.getByRole("link", { name: /Consultar requisitos/ })).toHaveAttribute("href", "/flota/veh-1/mantencion")
    expect(screen.queryByRole("link", { name: /Incorporar a Mantención/ })).toBeNull()
  })
})

describe("«Editar vehículo» en «Más acciones» de la cabecera (paso 4b, UIUX-198)", () => {
  /** Radix abre el menú con `pointerdown`. */
  const openMore = () => fireEvent.pointerDown(within(screen.getByRole("banner")).getByRole("button", { name: /^Más acciones/ }), { button: 0, ctrlKey: false })

  it("lo ve quien administra el padrón de esa faena: es el único lugar donde se edita la identidad", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"], ["flota", "mantencion"], true))
    render(await summaryPage())
    expect(screen.queryByRole("button", { name: "Editar vehículo" })).toBeNull()
    openMore()
    expect(screen.getByRole("menuitem", { name: "Editar vehículo" })).toBeDefined()
    expect(screen.getByRole("menuitem", { name: "Propietario y ubicación" })).toBeDefined()
  })

  it("la baja va en el mismo menú, en todas las pestañas, y no en una franja aparte", async () => {
    mocks.ctx.mockResolvedValue({ ...ctx(["flota", "mantencion"]), canDecommission: true })
    render(await summaryPage())
    expect(screen.queryByRole("button", { name: "Dar de baja" })).toBeNull()
    openMore()
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Dar de baja"])
  })

  it("sin el padrón ni la baja no hay menú", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"]))
    render(await summaryPage())
    expect(screen.queryByRole("button", { name: /Más acciones/ })).toBeNull()
  })
})

describe("Identidad del equipo y ubicación", () => {
  function pendingVehicle(editable: boolean) {
    const base = ctx(["flota", "mantencion"])
    return {
      ...base,
      canEditVehicle: editable,
      vehicle: { ...base.vehicle, ownerName: "CHOME", locationPendingConfirmation: true, contractName: "Residuos Santa Fe" },
    }
  }

  it("distingue la faena registrada de la ubicación física y sólo ofrece confirmar a quien puede editar", async () => {
    mocks.ctx.mockResolvedValue(pendingVehicle(false))
    render(await summaryPage())
    expect(screen.getByText("Camión · RBYD-98")).toBeDefined()
    expect(screen.getByText("Faena registrada").nextElementSibling?.textContent).toBe("Santa Fe")
    expect(screen.getByText("Contrato").nextElementSibling?.textContent).toBe("Residuos Santa Fe")
    expect(screen.getByText("Propietario").nextElementSibling?.textContent).toBe("CHOME")
    expect(screen.getByText("Ubicación por confirmar")).toBeDefined()
    expect(screen.queryByRole("button", { name: "Confirmar ubicación" })).toBeNull()
  })

  it("requiere confirmación explícita y mantiene a la vista el rechazo por traslado concurrente", async () => {
    mocks.ctx.mockResolvedValue(pendingVehicle(true))
    mocks.save.mockResolvedValue({ ok: false, message: "La faena cambió" })
    render(await summaryPage())
    fireEvent.click(screen.getByRole("button", { name: "Confirmar ubicación" }))
    const dialog = screen.getByRole("dialog", { name: "¿Está KA-115 en Santa Fe?" })
    expect(mocks.save).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, confirmar ubicación" }))
    expect((await within(dialog).findByRole("alert")).textContent).toBe("La faena cambió")
    expect(mocks.save).toHaveBeenCalledWith({ vehicleId: "veh-1", confirmAtWorksiteId: "ws-1", locationPendingConfirmation: false })
  })

  it("sin marca pendiente no ofrece confirmar aunque el usuario edite el padrón", async () => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion"], ["flota", "mantencion"], true))
    render(await summaryPage())
    expect(screen.queryByText("Ubicación por confirmar")).toBeNull()
    expect(screen.queryByRole("button", { name: "Confirmar ubicación" })).toBeNull()
  })

  it("oculta la patente de relleno y evita repetir la patente cuando ya es el título", () => {
    const base = ctx(["flota"])
    type Ctx = Parameters<typeof vehicleFichaDescription>[0]
    expect(vehicleFichaDescription({ ...base, vehicle: { ...base.vehicle, noPlate: true } } as unknown as Ctx)).toBe("Camión · Sin patente")
    expect(vehicleFichaDescription({ ...base, vehicle: { ...base.vehicle, code: null } } as unknown as Ctx)).toBe("Camión")
  })
})

describe("Acciones de los datos faltantes", () => {
  beforeEach(() => {
    mocks.ctx.mockResolvedValue(ctx(["flota", "mantencion", "combustible"]))
    mocks.maintenance.mockResolvedValue({ inPlan: true, status: { state: "sin_lecturas", remaining: null, nextIntervalValue: null }, unit: "h", workshop: null, progress: null })
    mocks.work.mockResolvedValue(null)
    mocks.documents.mockResolvedValue({ entries: [], warningDays: 30 })
    mocks.fuel.mockResolvedValue({ vehicle: { unit: "liters_per_hour" }, performance: null, pending: { carga: 0, pedido: 0, caso: 0 } })
  })

  it("en consulta explica la lectura faltante, evita instrucciones de edición y conserva el período de las cargas", async () => {
    render(await summaryPage({ periodo: "2026-11" }))
    expect(screen.getByText("Falta la lectura inicial del horómetro.")).toBeDefined()
    expect(screen.queryByText(/órdenes de trabajo/)).toBeNull()
    expect(screen.queryByText("Editar plan de mantención")).toBeNull()
    expect(screen.queryByText("Gestionar vencimientos")).toBeNull()
    expect(screen.getByRole("link", { name: /Revisar cargas/ })).toHaveAttribute("href", "/flota/veh-1/combustible?periodo=2026-11#cargas")
  })

  it("lleva al editor del plan y a los vencimientos con los permisos de cada área", async () => {
    mocks.can.mockReturnValue(true)
    render(await summaryPage({ periodo: "2026-11" }))
    expect(screen.getByRole("link", { name: /Editar plan de mantención/ })).toHaveAttribute("href", "/flota/veh-1/mantencion?periodo=2026-11&editar=plan")
    expect(screen.getByRole("link", { name: /Gestionar vencimientos/ })).toHaveAttribute("href", "/flota/veh-1/flota?periodo=2026-11#documentos")
  })

  it("enlaza al alta con el vehículo elegido sólo si se puede incorporar", async () => {
    mocks.can.mockImplementation((_, permission) => permission === "mant:equipment:manage")
    mocks.maintenance.mockResolvedValue({ inPlan: false, status: null, unit: null, workshop: null, progress: null })
    render(await summaryPage())
    expect(screen.getByRole("link", { name: /Incorporar a Mantención/ })).toHaveAttribute("href", "/mantencion/equipos/incorporar?vehiculo=veh-1")
    expect(screen.queryByText("Gestionar vencimientos")).toBeNull()
  })
})
