// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import type { EquipmentInsurance, LifeRow } from "@/lib/services/mantencion/equipment-life"
import type { MaintenanceHistoryRow } from "@/lib/services/mantencion/maintenance-work"
import type { EquipmentDetailData } from "./equipment-detail-types"
import { EquipmentInsuranceCard, insuranceNeedsAttention } from "./equipment-insurance-card"
import { EquipmentHistoryList } from "./equipment-history-list"
import { EquipmentLifeSection } from "./equipment-life-section"
import { EquipmentPlanCard, EquipmentStatusCard } from "./equipment-read-sections"

function data(overrides: Partial<EquipmentDetailData> = {}): EquipmentDetailData {
  return {
    vehicleId: "veh-1", code: "KA-107", plate: "DCHR-67", noPlate: false, typeName: "Camión", unit: "km", brandName: "Ford Cargo", model: "Ford Cargo 5032 E", year: 2011,
    worksiteName: "Santa Fe", schedule: { id: "s1", name: "Camiones y tractos" }, retired: false, retiredReason: null, initialReading: { value: 90_000, date: "2026-09-01" },
    status: {
      state: "al_dia", currentReading: { value: 98_300, date: "2026-10-27" }, nextReading: 100_000, remaining: 1_700, nextIntervalValue: 20_000,
      lastPreventive: { reading: 80_000, date: "2026-09-29", intervalValue: 40_000 },
    },
    workshop: null, recordCount: 1, life: { rows: [], totals: { active: 0, activeCorrective: 0, activePreventive: 0, activeHours: 0, voided: 0 }, hasMore: false, limit: 20 },
    gpsStatus: null, gpsReadingAt: null,
    insurance: { policyNumber: null, expiresAt: null, state: "sin_fecha", days: null, documents: [], hasData: false }, canViewFleet: true, history: [],
    purchases: null, purchaseLinks: { canOpenRequests: false, canOpenOrders: false, canOpenSpareParts: false, newRequestHref: null },
    ...overrides,
  }
}

function insurance(overrides: Partial<EquipmentInsurance> = {}): EquipmentInsurance {
  return { policyNumber: "POL-1", expiresAt: "2026-12-01", state: "vigente", days: 32, documents: [], hasData: true, ...overrides }
}

function lifeRow(overrides: Partial<LifeRow> = {}): LifeRow {
  return {
    id: "r1", folio: "MP-SAN-9101", kind: "P", status: "vigente", review: "pendiente", workDate: "2026-10-29", signedAt: "2026-10-29T15:00:00Z", receivedAt: "2026-10-29T15:00:00Z",
    reading: 120_100, unit: "km", intervalValue: 40_000, suggestedIntervalValue: 40_000, scheduleName: "Camiones y tractos", worksiteName: "Santa Fe", executorKind: "yo",
    executorName: "Ana", registeredByName: "Ana", notes: null, hours: null, inWorkshop: false, workshopEntryDate: null, workshopExitDate: null, daysInWorkshop: null,
    voidReason: null, voidedAt: null, voidedByName: null, ...overrides,
  }
}

afterEach(cleanup)

describe("«Mantención» de la ficha", () => {
  it("un equipo en taller lleva «En taller · N días» junto a su estado, y «Sin actualizar» en tinta de señal", () => {
    render(<EquipmentStatusCard data={data({ workshop: { entryDate: "2026-10-14", daysStopped: 15, stale: true, lastActivityDate: "2026-10-20" } })} />)
    expect(screen.getByText("En taller · 15 días")).toBeDefined()
    expect(screen.getByText("Al día")).toBeDefined()
    // Ya no hay una pastilla de contorno «En taller» suelta junto al estado.
    expect(screen.queryByText("En taller")).toBeNull()
    expect(screen.getByText(/Sin actualizar: la última novedad es del/).className).toContain("signal-ink")
    expect(screen.getByText("20-10-2026").className).toContain("whitespace-nowrap")
  })

  it("con novedades al día no se dice «Sin actualizar»", () => {
    render(<EquipmentStatusCard data={data({ workshop: { entryDate: "2026-10-27", daysStopped: 2, stale: false, lastActivityDate: "2026-10-29" } })} />)
    expect(screen.getByText("En taller · 2 días")).toBeDefined()
    expect(screen.queryByText(/Sin actualizar/)).toBeNull()
    expect(screen.getByText(/Última novedad el/)).toBeDefined()
  })

  it("las fechas van enteras, cada una en su tramo sin corte", () => {
    render(<EquipmentStatusCard data={data()} />)
    const reading = screen.getByText("27-10-2026")
    expect(reading.className).toContain("whitespace-nowrap")
    expect(screen.getByText("98.300 km").className).toContain("whitespace-nowrap")
    expect(screen.getByText("29-09-2026").className).toContain("whitespace-nowrap")
  })
})

describe("«Ficha» del equipo", () => {
  it("el enlace a la pauta tiene objetivo táctil de 44 px en móvil", () => {
    render(<EquipmentPlanCard data={data()} canSeeSchedules showIdentity={false} />)
    const link = screen.getByRole("link", { name: "Camiones y tractos" })
    expect(link.className).toContain("min-h-11")
    expect(link.getAttribute("href")).toBe("/mantencion/pautas/s1")
    expect(screen.getByText("01-09-2026").className).toContain("whitespace-nowrap")
  })
})

describe("«Plan de mantención» de la ficha (crítica 2026-11-15, paso 4b)", () => {
  const labels = () => screen.getAllByRole("term").map((term) => term.textContent)

  it("dice lo que decide Mantención y no repite la identidad que ya está en la cabecera", () => {
    render(<EquipmentPlanCard data={data()} canSeeSchedules showIdentity={false} />)
    expect(screen.getByRole("heading", { name: "Plan de mantención" })).toBeDefined()
    expect(labels()).toEqual(["Pauta", "Se mide en", "Lectura inicial", "Características"])
    expect(screen.getByText("Kilómetros")).toBeDefined()
    expect(screen.queryByText("KA-107")).toBeNull()
    expect(screen.queryByText("Santa Fe")).toBeNull()
  })

  it("el «Estado» sólo aparece dado de baja, con su motivo (SIM-FIC-3)", () => {
    render(<EquipmentPlanCard data={{ ...data(), retired: true, retiredReason: "Vendido a un tercero" }} canSeeSchedules showIdentity={false} />)
    expect(labels()).toEqual(["Pauta", "Se mide en", "Lectura inicial", "Estado", "Características"])
    expect(screen.getByText("Dado de baja · Vendido a un tercero")).toBeDefined()
  })

  it("a quien no ve la pestaña Flota le suma marca, modelo y año", () => {
    render(<EquipmentPlanCard data={data()} canSeeSchedules={false} showIdentity />)
    expect(labels()).toEqual(["Pauta", "Se mide en", "Lectura inicial", "Características", "Marca", "Modelo", "Año"])
    expect(screen.getByText("Ford Cargo 5032 E")).toBeDefined()
  })
})

describe("«Seguro» de la ficha", () => {
  it("sin datos es un vacío compacto con un botón real a los documentos de la pestaña Flota", () => {
    render(<EquipmentInsuranceCard insurance={data().insurance} vehicleId="veh-1" canViewFleet />)
    expect(screen.getByRole("link", { name: "Cargar en Flota" }).getAttribute("href")).toBe("/flota/veh-1/flota#documentos")
    // El título del vacío no compite con el del bloque como encabezado.
    expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["Seguro"])
  })

  it("sin acceso a la flota no ofrece un enlace que va a /forbidden", () => {
    render(<EquipmentInsuranceCard insurance={data().insurance} vehicleId="veh-1" canViewFleet={false} />)
    expect(screen.queryByRole("link")).toBeNull()
    expect(screen.getByText(/pídeselo a quien la administra/)).toBeDefined()
  })

  it("sólo sube al primer lugar de la columna cuando hay algo que hacer", () => {
    expect(insuranceNeedsAttention(insurance({ state: "por_vencer" }))).toBe(true)
    expect(insuranceNeedsAttention(insurance({ state: "vencido", days: -3 }))).toBe(true)
    expect(insuranceNeedsAttention(insurance({ state: "vigente" }))).toBe(false)
    expect(insuranceNeedsAttention(insurance({ state: "sin_fecha", expiresAt: null }))).toBe(false)
    expect(insuranceNeedsAttention(data().insurance)).toBe(false)
  })
})

describe("«Historial de mantenciones» sin permiso de historial: lo firmado en la app", () => {
  const totals = { active: 3, activeCorrective: 1, activePreventive: 2, activeHours: 3.5, voided: 1 }

  it("lleva el mismo título que la línea de tiempo y, sin registros, dice que faltan los firmados", () => {
    render(<EquipmentLifeSection vehicleId="veh-1" code="KA-107" life={data().life} />)
    expect(screen.getAllByRole("heading", { name: "Historial de mantenciones" })).toHaveLength(1)
    expect(screen.queryByRole("heading", { name: "Hoja de vida" })).toBeNull()
    expect(screen.getByText("Este equipo aún no tiene mantenciones firmadas")).toBeDefined()
  })

  it("una sola etiqueta por fila: la revisión pendiente no se pinta, y «Vigente» es lo que queda", () => {
    render(
      <EquipmentLifeSection
        vehicleId="veh-1"
        code="KA-107"
        life={{
          totals, hasMore: false, limit: 20,
          rows: [
            lifeRow({ id: "r1", folio: "MP-SAN-9101" }),
            lifeRow({ id: "r2", folio: "MP-SAN-9102", review: "revisado" }),
            lifeRow({ id: "r3", folio: "MC-SAN-9103", kind: "C", review: "observado" }),
            lifeRow({ id: "r4", folio: "MP-SAN-9104", status: "anulado", review: "pendiente" }),
          ],
        }}
      />,
    )
    const status = (folio: string) => within(screen.getByRole("row", { name: new RegExp(folio) })).queryAllByText(/^(Vigente|Pendiente|Revisado|Observado|Anulado)$/).map((node) => node.textContent)
    expect(status("MP-SAN-9101")).toEqual(["Vigente"])
    expect(status("MP-SAN-9102")).toEqual(["Revisado"])
    expect(status("MC-SAN-9103")).toEqual(["Observado"])
    expect(status("MP-SAN-9104")).toEqual(["Anulado"])
  })

  it("la tabla no lleva marco propio dentro de la tarjeta y los folios llegan a 44 px en móvil", () => {
    render(<EquipmentLifeSection vehicleId="veh-1" code="KA-107" life={{ totals, hasMore: true, limit: 20, rows: [lifeRow()] }} />)
    const region = screen.getByRole("region", { name: "Mantenciones del equipo KA-107" })
    // `framed={false}`: ni borde, ni radio, ni fondo propios dentro de la tarjeta.
    expect(region.className).not.toMatch(/\bborder\b/)
    expect(region.className).not.toContain("rounded-[var(--radius-2xl)]")
    expect(within(region).getByRole("link", { name: "MP-SAN-9101" }).className).toContain("min-h-11")
    expect(screen.getByRole("link", { name: "Mostrar más" }).className).toContain("min-h-11")
  })
})

describe("«Órdenes de trabajo» de la ficha", () => {
  const workOrders = (overrides: Partial<NonNullable<EquipmentDetailData["life"]["workOrders"]>> = {}) => ({
    total: 2,
    openTotal: 1,
    closedTotal: 1,
    rows: [
      { id: "ot-1", folio: "OT-SAN-0001", status: "en_ejecucion" as const, repair: true, maintenance: false, requestDate: "2026-10-30", workshopEntryAt: "2026-10-31T13:00:00.000Z", workshopExitAt: null, daysInWorkshop: 2, entryOdometer: null, entryHourmeter: null, description: null, laborHours: null },
      { id: "ot-2", folio: "OT-SAN-0002", status: "cerrada" as const, repair: false, maintenance: true, requestDate: "2026-09-10", workshopEntryAt: null, workshopExitAt: null, daysInWorkshop: null, entryOdometer: null, entryHourmeter: null, description: null, laborHours: null },
    ],
    ...overrides,
  })
  const life = (workOrders: EquipmentDetailData["life"]["workOrders"]) => ({ ...data().life, workOrders })

  it("lista folio (enlace), estado, ingreso → salida y días en taller", () => {
    render(<EquipmentLifeSection vehicleId="veh-1" life={life(workOrders())} code="KA-107" />)
    const t = within(screen.getByRole("region", { name: "Órdenes de trabajo del equipo KA-107" }))
    expect(t.getByRole("link", { name: "OT-SAN-0001" }).getAttribute("href")).toBe("/mantencion/ot/ot-1")
    expect(t.getByText("En taller")).toBeTruthy()
    expect(t.getByText(/→ sigue en taller/)).toBeTruthy()
    expect(t.getByText("2 días")).toBeTruthy()
    // Una OT que aún no ingresa dice cuándo se pidió.
    expect(t.getByText("Pedida el 10-09-2026")).toBeTruthy()
  })

  it("sin permiso de OT (null o ausente) la sección no se dibuja", () => {
    const { rerender } = render(<EquipmentLifeSection vehicleId="veh-1" life={life(null)} code="KA-107" />)
    expect(screen.queryByRole("heading", { name: "Órdenes de trabajo" })).toBeNull()
    rerender(<EquipmentLifeSection vehicleId="veh-1" life={data().life} code="KA-107" />)
    expect(screen.queryByRole("heading", { name: "Órdenes de trabajo" })).toBeNull()
  })

  it("con permiso pero sin órdenes dice qué significa; si hay más de las que caben, enlaza a la lista", () => {
    const { rerender } = render(<EquipmentLifeSection vehicleId="veh-1" life={life({ rows: [], total: 0, openTotal: 0, closedTotal: 0 })} code="KA-107" />)
    expect(screen.getByText("Este equipo aún no tiene órdenes de trabajo")).toBeTruthy()
    // El vacío es texto dentro de la tarjeta, no un segundo encabezado al nivel de su título.
    expect(screen.queryByRole("heading", { name: "Este equipo aún no tiene órdenes de trabajo" })).toBeNull()
    rerender(<EquipmentLifeSection vehicleId="veh-1" life={life(workOrders({ total: 14, openTotal: 3, closedTotal: 11 }))} code="KA-107" />)
    // Abiertas y cerradas en enlaces separados, cada uno con su número y con el equipo (`equipo=`), no con texto libre (UI-FIC-2).
    expect(screen.getByRole("link", { name: "Ver abiertas (3)" }).getAttribute("href")).toBe("/mantencion/ot?estado=abiertas&equipo=veh-1")
    expect(screen.getByRole("link", { name: "Ver cerradas (11)" }).getAttribute("href")).toBe("/mantencion/ot?estado=cerrada&equipo=veh-1")
    expect(screen.queryByRole("link", { name: "Ver todas en la lista de órdenes" })).toBeNull()
  })
})

describe("«Historial de mantenciones» en la hoja de vida", () => {
  const historyRow: MaintenanceHistoryRow = {
    id: "h-1", source: "historial", reference: "", date: "2026-10-03", vehicleId: "veh-1", equipmentLabel: "KA-107 · DCHR-67",
    worksiteId: "ws-1", worksiteName: "Santa Fe", actionType: "correctiva", laborHours: null, workshopDays: null, inWorkshop: false, external: null,
    detail: {
      description: "Cambio de bomba", entryDate: null, exitDate: null, reading: null, orderText: null, responsible: null, specialties: [], contract: null,
      href: "/mantencion/registros/historicos/h-1", unlinkedEquipment: false, unlinkedWorksite: false, qualityNotes: null,
    },
  }
  const withTimeline = (timeline: EquipmentDetailData["life"]["timeline"]) => ({ ...data().life, timeline })

  it("dibuja la línea de tiempo del equipo, con su enlace al historial completo", () => {
    render(<EquipmentLifeSection vehicleId="veh-1" code="KA-107" life={withTimeline({ rows: [historyRow], total: 1, includesOrders: true, vehicleId: "veh-1" })} />)
    expect(screen.getByRole("heading", { name: "Historial de mantenciones" })).toBeDefined()
    expect(screen.getByRole("link", { name: "Correctiva, 03-10-2026, Formulario: Cambio de bomba" }).getAttribute("href")).toBe("/mantencion/registros/historicos/h-1")
    expect(screen.getByRole("link", { name: "Ver todo el historial de este equipo" }).getAttribute("href")).toBe("/mantencion/registros/historicos?equipo=veh-1&periodo=todo")
  })

  // Regresión (2026-11-26): debajo de años de formularios, una segunda tarjeta «Hoja de vida» decía «Este equipo
  // aún no tiene mantenciones» porque sólo leía lo firmado en la app. Con la línea de tiempo, la tarjeta es una sola.
  it("con la línea de tiempo no hay una segunda tarjeta que diga que el equipo no tiene mantenciones", () => {
    render(<EquipmentLifeSection vehicleId="veh-1" code="KA-107" life={withTimeline({ rows: [historyRow], total: 1, includesOrders: true, vehicleId: "veh-1" })} />)
    expect(screen.getAllByRole("heading", { name: "Historial de mantenciones" })).toHaveLength(1)
    expect(screen.queryByRole("heading", { name: "Hoja de vida" })).toBeNull()
    expect(screen.queryByText(/aún no tiene mantenciones/)).toBeNull()
  })

  it("sin permiso de historial (null o ausente) la tarjeta es la de lo firmado, y ya no aparece «Historial anterior»", () => {
    const { rerender } = render(<EquipmentLifeSection vehicleId="veh-1" code="KA-107" life={withTimeline(null)} />)
    expect(screen.getAllByRole("heading", { name: "Historial de mantenciones" })).toHaveLength(1)
    expect(screen.getByText("Este equipo aún no tiene mantenciones firmadas")).toBeDefined()
    rerender(<EquipmentLifeSection vehicleId="veh-1" code="KA-107" life={data().life} />)
    expect(screen.getByText("Este equipo aún no tiene mantenciones firmadas")).toBeDefined()
    expect(screen.queryByText("Historial anterior")).toBeNull()
  })
})

describe("ficha del equipo: lectura inicial, lectura de ingreso y cambios (UI-EQ-4, UI-NAV-4, UI-FIC-9)", () => {
  it("un equipo sin lecturas dice qué falta y cómo salir (UI-EQ-4), a quien puede editar el plan", () => {
    const base = data()
    render(<EquipmentStatusCard canEditPlan data={{ ...base, status: { ...base.status, state: "sin_lecturas" } }} />)
    expect(screen.getByText("Falta la lectura inicial. Cárgala en «Editar plan de mantención» o espera la primera firma.")).toBeDefined()
  })

  it("sin permiso para editar el plan, el mismo aviso no manda a «Editar plan de mantención» (no es una instrucción que no puede cumplir)", () => {
    const base = data()
    render(<EquipmentStatusCard data={{ ...base, status: { ...base.status, state: "sin_lecturas" } }} />)
    expect(screen.getByText("Falta la lectura inicial. La carga el administrador de contrato.")).toBeDefined()
    expect(screen.queryByText(/Editar plan de mantención/)).toBeNull()
  })

  it("la lectura que anotó el ingreso a taller de una OT se muestra aparte, en la unidad del equipo, sin cambiar la última lectura (UI-NAV-4)", () => {
    const base = data()
    const order = { id: "ot-1", folio: "OT-SAN-0001", status: "en_ejecucion" as const, repair: true, maintenance: false, requestDate: "2026-11-20", workshopEntryAt: "2026-11-25T13:00:00.000Z", workshopExitAt: null, daysInWorkshop: 4, entryOdometer: 4933, entryHourmeter: null, description: null, laborHours: null }
    render(<EquipmentStatusCard data={{ ...base, unit: "km", life: { ...base.life, workOrders: { rows: [order], total: 1, openTotal: 1, closedTotal: 0 } } }} />)
    expect(screen.getByText("Lectura al entrar a taller (OT-SAN-0001)")).toBeDefined()
    expect(screen.getByText(/4\.933 km/)).toBeDefined()
    expect(screen.getByText(/Última lectura/)).toBeDefined()
  })

  it("con más de cinco cambios, los primeros cinco van a la vista y el resto tras «Mostrar N más» (UI-FIC-9)", () => {
    const entries = Array.from({ length: 7 }, (_, index) => ({ id: `h-${index}`, action: "update" as const, changes: {}, createdAt: "2026-11-01T12:00:00.000Z", userName: "Ana", summary: `Cambio ${index + 1}` }))
    render(<EquipmentHistoryList entries={entries} />)
    expect(screen.getByText("Cambio 5")).toBeDefined()
    expect(screen.getByText("Mostrar 2 más")).toBeDefined()
  })
})

