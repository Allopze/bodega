// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { hasNoEquipmentInScope, PanelEmptyState } from "./panel-empty"
import { orderQueueText, PanelToday, reviewElsewhereText, workshopBreakdown } from "./panel-today"

afterEach(cleanup)

describe("franja de pendientes de «Hoy» del Panel de mantención", () => {
  const hrefOf = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href")
  const dueHref = "/mantencion/equipos?vence=7&faena=ws-1"
  // Sin una cifra por defecto: cada prueba enciende sólo lo que mira.
  const base = { unassignedOrders: null, inWorkshop: null, pendingReview: null, canReview: true, dueIn7Days: null, dueHref, worksiteId: null }

  it("cada cifra lleva a su subconjunto con la faena elegida", () => {
    render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} dueIn7Days={4} worksiteId="ws-1" />)
    const today = screen.getByRole("region", { name: "Pendientes de hoy" })
    expect(within(today).getAllByRole("link")).toHaveLength(4)
    expect(hrefOf(/Órdenes por asignar/)).toBe("/mantencion/ot?estado=solicitada&faena=ws-1")
    expect(hrefOf(/Equipos en taller/)).toBe("/mantencion/equipos?taller=1&faena=ws-1")
    expect(hrefOf(/Registros por revisar/)).toBe("/mantencion/registros?revision=pendiente&faena=ws-1")
    expect(hrefOf(/Vencen en 7 días/)).toBe(dueHref)
  })

  it("no repite el título de la pestaña: la franja es una región con nombre y sin encabezado visible", () => {
    render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} />)
    expect(screen.queryByRole("heading")).toBeNull()
    expect(screen.queryByText("Hoy")).toBeNull()
    expect(screen.queryByRole("region", { name: "Hoy" })).toBeNull()
    expect(screen.getByRole("region", { name: "Pendientes de hoy" })).toBeTruthy()
  })

  // R5 (crítica 2026-12-01): «Ninguna» no abre una lista vacía.
  it("sin nada pendiente lo dice con palabras, no con ceros pelados, y sin enlaces a listas vacías", () => {
    render(<PanelToday {...base} unassignedOrders={0} inWorkshop={0} pendingReview={0} dueIn7Days={0} />)
    const today = screen.getByRole("region", { name: "Pendientes de hoy" })
    expect(within(today).queryAllByRole("link")).toHaveLength(0)
    expect(today.textContent).toContain("Órdenes por asignarNinguna")
    expect(today.textContent).toContain("Equipos en tallerNinguno")
    expect(today.textContent).toContain("Registros por revisarNinguno")
    expect(today.textContent).toContain("Vencen en 7 díasNinguno")
  })

  it("una cifra grande se escribe entera, con separador de miles", () => {
    render(<PanelToday {...base} unassignedOrders={1234} />)
    expect(screen.getByRole("link", { name: /Órdenes por asignar/ }).textContent).toContain("1.234")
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
  // P1 (crítica 2026-12-01): el destino lista los mismos equipos (Equipos mezcla km y horas), no Planificación por unidad.
  it("«Vencen en 7 días» lleva a los mismos equipos en Equipos y dice qué cuenta; sin dato no se ofrece", () => {
    const { rerender } = render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} dueIn7Days={4} />)
    const today = screen.getByRole("region", { name: "Pendientes de hoy" })
    // Cuatro cifras en la misma tira compacta (regla A1: máximo 4, cada una accionable), y ninguna de notas.
    expect(within(today).getAllByRole("link")).toHaveLength(4)
    const due = screen.getByRole("link", { name: /Vencen en 7 días/ })
    expect(due.textContent).toContain("Equipos vencidos o con su preventiva en los próximos 7 días")
    expect(due.textContent).not.toContain("una unidad a la vez")
    expect(due.getAttribute("href")).toBe(dueHref)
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
    expect(hrefOf(/Registros por revisar/)).toBe("/mantencion/registros?revision=pendiente")
  })

  // P1 (crítica 2026-12-01): el menú decía 68 y la franja 71. Para quien revisa, la cifra es la del menú.
  describe("«Registros por revisar» con la definición del menú", () => {
    const queue = (reviewable: number | null, ownPending: number) => ({ reviewable, ownPending, orders: { assign: 0, receive: 0, conform: 0, start: 0, work: 0 } })

    // R4 (crítica 2026-12-01): la cifra abre la cola «Por revisar» de Registros, que lista los 71 y explica los 3 ajenos.
    it("la cifra es la que puede resolver, el secundario dice de cuántos sale y enlaza a la cola de Registros con la faena", () => {
      render(<PanelToday {...base} pendingReview={71} queue={queue(68, 1)} worksiteId="ws-1" />)
      const link = screen.getByRole("link", { name: /Registros por revisar/ })
      expect(link.textContent).toContain("68")
      expect(link.textContent).toContain("De 71 pendientes; 3 los revisa otra persona")
      expect(link.textContent).not.toContain("tuyo")
      expect(link.getAttribute("href")).toBe("/mantencion/registros?revision=pendiente&faena=ws-1")
    })

    it("si todo lo pendiente le toca, la pestaña «Por revisar» de Registros ya es el mismo conjunto", () => {
      render(<PanelToday {...base} pendingReview={5} queue={queue(5, 0)} />)
      const link = screen.getByRole("link", { name: /Registros por revisar/ })
      expect(link.getAttribute("href")).toBe("/mantencion/registros?revision=pendiente")
      expect(link.textContent).not.toContain("otra persona")
    })

    it("con pendientes ajenos también va a Registros y el secundario explica la diferencia", () => {
      render(<PanelToday {...base} pendingReview={5} queue={queue(3, 2)} />)
      expect(hrefOf(/Registros por revisar/)).toBe("/mantencion/registros?revision=pendiente")
      expect(screen.getByRole("link", { name: /Registros por revisar/ }).textContent).toContain("De 5 pendientes; 2 los revisa otra persona")
    })

    it("si no le toca ninguno, dice «Ninguno», sin alerta ni enlace, y quién los revisa", () => {
      render(<PanelToday {...base} pendingReview={2} queue={queue(null, 2)} />)
      const today = screen.getByRole("region", { name: "Pendientes de hoy" })
      expect(within(today).queryByRole("link", { name: /Registros por revisar/ })).toBeNull()
      expect(today.textContent).toContain("Ninguno")
      expect(today.textContent).toContain("Los 2 pendientes los revisa otra persona")
    })

    it("si la cola no se pudo leer, queda la cifra de Registros con su enlace y lo dice", () => {
      render(<PanelToday {...base} pendingReview={5} queue={null} />)
      const link = screen.getByRole("link", { name: /Registros por revisar/ })
      expect(link.textContent).toContain("Incluye los que revisa otra persona")
      expect(link.getAttribute("href")).toBe("/mantencion/registros?revision=pendiente")
    })

    it("textos del secundario", () => {
      // Se entiende sola, en una línea: de cuántos sale la cifra y cuántos no le tocan (R4).
      expect(reviewElsewhereText(71, 68, 1)).toBe("De 71 pendientes; 3 los revisa otra persona")
      expect(reviewElsewhereText(10, 8, 0)).toBe("De 10 pendientes; 2 los revisa otra persona")
      expect(reviewElsewhereText(1, 0, 1)).toBe("El pendiente lo revisa otra persona")
      expect(reviewElsewhereText(3, 0, 1)).toBe("Los 3 pendientes los revisa otra persona")
      expect(reviewElsewhereText(4, 4, 0)).toBeUndefined()
      expect(reviewElsewhereText(null, 4, 0)).toBeUndefined()
    })
  })

  // P1 (crítica 2026-12-01): el menú decía 9 OT, la franja 7 por asignar. El secundario dice qué cuenta el menú.
  describe("«Órdenes por asignar» frente al aviso del menú", () => {
    const orders = (o: Partial<Record<"assign" | "receive" | "conform" | "start" | "work", number>>) =>
      ({ reviewable: null, ownPending: 0, orders: { assign: 0, receive: 0, conform: 0, start: 0, work: 0, ...o } })

    it("quien asigna ve en el secundario cuántas OT esperan una acción suya, por acción", () => {
      render(<PanelToday {...base} unassignedOrders={7} canAssign queue={orders({ assign: 7, receive: 2 })} />)
      expect(screen.getByRole("link", { name: /Órdenes por asignar/ }).textContent).toContain("9 esperan una acción tuya: 7 por asignar · 2 por recibir")
    })

    it("si el menú cuenta lo mismo que la cifra, no agrega texto", () => {
      expect(orderQueueText(orders({ assign: 7 }), 7, true)).toBeUndefined()
      expect(orderQueueText(null, 7, true)).toBeUndefined()
    })

    it("quien no asigna ve la cifra sin alerta y que la asigna la jefatura, más lo que le toca a él", () => {
      expect(orderQueueText(orders({ work: 1 }), 7, false)).toBe("Las asigna la jefatura · 1 espera una acción tuya")
      expect(orderQueueText(orders({ start: 1, work: 2, receive: 1 }), 7, false)).toBe("Las asigna la jefatura · 4 esperan una acción tuya: 1 por recibir · 3 asignadas a ti")
      expect(orderQueueText(orders({}), 0, false)).toBe("Las asigna la jefatura")
    })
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
