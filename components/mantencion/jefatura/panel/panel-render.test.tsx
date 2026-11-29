// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { hasNoEquipmentInScope, PanelEmptyState } from "./panel-empty"
import { PanelToday, workshopBreakdown } from "./panel-today"

afterEach(cleanup)

describe("franja de pendientes de «Hoy» del Panel de mantención", () => {
  const hrefOf = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href")
  const dueHref = "/mantencion/panel?pestana=planificacion&fecha_hasta=2026-12-06&faena=ws-1"
  // Sin una cifra por defecto: cada prueba enciende sólo lo que mira.
  const base = { unassignedOrders: null, inWorkshop: null, pendingReview: null, canReview: true, dueIn7Days: null, dueHref, worksiteId: null }

  it("cada cifra lleva a su subconjunto con la faena elegida", () => {
    render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} dueIn7Days={4} worksiteId="ws-1" />)
    const today = screen.getByRole("region", { name: "Pendientes de hoy" })
    expect(within(today).getAllByRole("link")).toHaveLength(4)
    expect(hrefOf(/Órdenes por asignar/)).toBe("/mantencion/ot?estado=solicitada&faena=ws-1")
    expect(hrefOf(/Equipos en taller/)).toBe("/mantencion/equipos?taller=1&faena=ws-1")
    expect(hrefOf(/Registros por revisar/)).toBe("/mantencion/registros?revision=pendiente&estado=vigente&faena=ws-1")
    expect(hrefOf(/Vencen en 7 días/)).toBe(dueHref)
  })

  it("no repite el título de la pestaña: la franja es una región con nombre y sin encabezado visible", () => {
    render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} />)
    expect(screen.queryByRole("heading")).toBeNull()
    expect(screen.queryByText("Hoy")).toBeNull()
    expect(screen.queryByRole("region", { name: "Hoy" })).toBeNull()
    expect(screen.getByRole("region", { name: "Pendientes de hoy" })).toBeTruthy()
  })

  it("sin nada pendiente lo dice con palabras, no con ceros pelados", () => {
    render(<PanelToday {...base} unassignedOrders={0} inWorkshop={0} dueIn7Days={0} />)
    expect(screen.getByRole("link", { name: /Órdenes por asignar/ }).textContent).toContain("Ninguna")
    expect(screen.getByRole("link", { name: /Equipos en taller/ }).textContent).toContain("Ninguno")
    expect(screen.getByRole("link", { name: /Vencen en 7 días/ }).textContent).toContain("Ninguna")
    expect(hrefOf(/Equipos en taller/)).toBe("/mantencion/equipos?taller=1")
  })

  it("sin permiso de órdenes (o si la consulta falló) la cifra no se ofrece", () => {
    render(<PanelToday {...base} inWorkshop={1} />)
    expect(screen.queryByRole("link", { name: /Órdenes por asignar/ })).toBeNull()
    expect(screen.queryByRole("link", { name: /Registros por revisar/ })).toBeNull()
    expect(screen.getByRole("link", { name: /Equipos en taller/ })).toBeTruthy()
  })

  it("dice de qué se componen los equipos en taller: el gráfico de al lado cuenta OT, no equipos", () => {
    render(<PanelToday {...base} inWorkshop={6} inWorkshopByOrder={4} />)
    expect(screen.getByRole("region", { name: "Pendientes de hoy" }).textContent).toContain("4 por una OT · 2 por una correctiva")
  })

  it("el desglose omite la parte en cero y calla si no hay dato", () => {
    expect(workshopBreakdown(6, 6)).toBe("6 por una OT")
    expect(workshopBreakdown(3, 0)).toBe("3 por una correctiva")
    expect(workshopBreakdown(3, null)).toBeUndefined()
    expect(workshopBreakdown(0, 0)).toBeUndefined()
  })

  // UI-PAN-5 (2): «Vencen en 7 días» reemplaza a las notas de pedido en la franja (UI-NP-8: el número ya está en el menú).
  it("«Vencen en 7 días» lleva a Planificación de la semana y dice que incluye las vencidas; sin dato no se ofrece", () => {
    const { rerender } = render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} dueIn7Days={4} />)
    const today = screen.getByRole("region", { name: "Pendientes de hoy" })
    // Cuatro cifras en la misma tira compacta (regla A1: máximo 4, cada una accionable), y ninguna de notas.
    expect(within(today).getAllByRole("link")).toHaveLength(4)
    expect(screen.getByRole("link", { name: /Vencen en 7 días/ }).textContent).toContain("sin GPS · el enlace abre una unidad a la vez")
    expect(screen.queryByRole("link", { name: /Notas de pedido/ })).toBeNull()
    rerender(<PanelToday {...base} inWorkshop={1} dueIn7Days={null} />)
    expect(screen.queryByRole("link", { name: /Vencen en 7 días/ })).toBeNull()
  })

  // UI-PAN-37: el pendiente de revisión es alerta y enlace sólo para quien revisa.
  it("sin permiso de revisar, «Registros por revisar» no va en alerta ni con enlace; con permiso, sí", () => {
    const { rerender } = render(<PanelToday {...base} pendingReview={5} canReview={false} />)
    expect(screen.queryByRole("link", { name: /Registros por revisar/ })).toBeNull()
    expect(screen.getByRole("region", { name: "Pendientes de hoy" }).textContent).toContain("Registros por revisar")
    rerender(<PanelToday {...base} pendingReview={5} canReview />)
    expect(hrefOf(/Registros por revisar/)).toBe("/mantencion/registros?revision=pendiente&estado=vigente")
  })

  it("sin ninguna cifra que mostrar no deja una franja vacía", () => {
    const { container } = render(<PanelToday {...base} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe("panel sin equipos (UX-13)", () => {
  const empty = { equipment: 0, inWorkshop: 0, records: 0, workOrders: 0 }

  it("la causa raíz es: ningún equipo, ninguno en taller, ningún registro y ninguna orden", () => {
    expect(hasNoEquipmentInScope(empty)).toBe(true)
    expect(hasNoEquipmentInScope({ ...empty, workOrders: null })).toBe(true)
    expect(hasNoEquipmentInScope({ ...empty, equipment: 1 })).toBe(false)
    expect(hasNoEquipmentInScope({ ...empty, inWorkshop: 1 })).toBe(false)
    expect(hasNoEquipmentInScope({ ...empty, records: 1 })).toBe(false)
    expect(hasNoEquipmentInScope({ ...empty, workOrders: 2 })).toBe(false)
    // PANN-1: trabajos del historial, hallazgos o reportes de turno también sostienen el Panel.
    expect(hasNoEquipmentInScope({ ...empty, work: 3 })).toBe(false)
    expect(hasNoEquipmentInScope({ ...empty, findings: 1 })).toBe(false)
    expect(hasNoEquipmentInScope({ ...empty, reports: 1 })).toBe(false)
    expect(hasNoEquipmentInScope({ ...empty, work: 0, findings: 0, reports: 0 })).toBe(true)
    expect(hasNoEquipmentInScope({ ...empty, work: null, findings: null, reports: null })).toBe(true)
  })

  it("una consulta que falló no se lee como alcance vacío", () => {
    expect(hasNoEquipmentInScope({ ...empty, equipment: null })).toBe(false)
    expect(hasNoEquipmentInScope({ ...empty, records: null })).toBe(false)
  })

  it("dice qué significa y lleva a Equipos con un enlace real", () => {
    render(<PanelEmptyState canManage />)
    expect(screen.getByRole("heading", { name: "Todavía no hay equipos en mantención para estas faenas" })).toBeTruthy()
    expect(screen.getByText(/Agrega o importa los equipos/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ir a Equipos" }).getAttribute("href")).toBe("/mantencion/equipos")
  })

  it("a quien no administra equipos le dice a quién pedirlos, sin mandarlo a agregar", () => {
    render(<PanelEmptyState canManage={false} />)
    expect(screen.queryByText(/Agrega o importa/)).toBeNull()
    expect(screen.getByText(/Pide a quien administra la mantención/)).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ir a Equipos" })).toBeTruthy()
  })
})
