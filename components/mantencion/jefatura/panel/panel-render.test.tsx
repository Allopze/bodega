// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { hasNoEquipmentInScope, PanelEmptyState } from "./panel-empty"
import { dueThisWeek, orderQueueText, ordersCellKind, PanelToday, panelTodayHrefs, reviewElsewhereText, workshopBreakdown } from "./panel-today"

afterEach(cleanup)

describe("franja de pendientes de «Hoy» del Panel de mantención", () => {
  const hrefOf = (name: RegExp) => screen.getByRole("link", { name }).getAttribute("href")
  // Sin una cifra por defecto: cada prueba enciende sólo lo que mira.
  const base = { unassignedOrders: null, inWorkshop: null, pendingReview: null, canReview: true, overdue: null, dueIn7Days: null, worksiteId: null }

  it("cada cifra lleva a su subconjunto con la faena elegida", () => {
    render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} overdue={3} dueIn7Days={4} worksiteId="ws-1" />)
    const today = screen.getByRole("region", { name: "Pendientes de hoy" })
    // Cuatro cifras y, con vencidas y una por vencer esta semana, el enlace de la semana: cinco enlaces.
    expect(within(today).getAllByRole("link")).toHaveLength(5)
    expect(hrefOf(/Órdenes por asignar/)).toBe("/mantencion/ot?estado=solicitada&faena=ws-1")
    expect(hrefOf(/Equipos en taller/)).toBe("/mantencion/equipos?taller=1&faena=ws-1")
    expect(hrefOf(/Registros por revisar/)).toBe("/mantencion/registros?revision=pendiente&faena=ws-1")
    expect(hrefOf(/Mantenciones vencidas/)).toBe("/mantencion/equipos?estado=vencida&faena=ws-1")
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
    render(<PanelToday {...base} unassignedOrders={0} inWorkshop={0} pendingReview={0} overdue={0} dueIn7Days={0} />)
    const today = screen.getByRole("region", { name: "Pendientes de hoy" })
    expect(within(today).queryAllByRole("link")).toHaveLength(0)
    expect(today.textContent).toContain("Órdenes por asignarNinguna")
    expect(today.textContent).toContain("Equipos en tallerNinguno")
    expect(today.textContent).toContain("Registros por revisarNinguno")
    expect(today.textContent).toContain("Mantenciones vencidasNinguna")
    expect(today.textContent).toContain("ni vence ninguna esta semana")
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
  // R2 (tercera tanda): «Vencen en 7 días» eran las mismas 7 vencidas (ninguna vencía esa semana). Ahora la cifra es lo
  // vencido y el secundario dice cuántas más vencen esta semana.
  describe("«Mantenciones vencidas» separa lo vencido de lo que vence esta semana", () => {
    const due = () => screen.getByRole("region", { name: "Pendientes de hoy" })

    it("la cifra es sólo lo vencido, el secundario dice cuántas vencen esta semana, y abre lo que la cifra cuenta", () => {
      // 9 equipos vencidos o por vencer en 7 días: 7 ya vencidos y 2 que vencen esta semana.
      render(<PanelToday {...base} inWorkshop={3} overdue={7} dueIn7Days={9} worksiteId="ws-2" />)
      const link = screen.getByRole("link", { name: /Mantenciones vencidas/ })
      expect(link.textContent).toContain("7")
      expect(link.textContent).not.toContain("9")
      expect(link.getAttribute("href")).toBe("/mantencion/equipos?estado=vencida&faena=ws-2")
      // «y 2 vencen esta semana» es su propio enlace, a `vence=7` (no anidado dentro de la cifra).
      const week = screen.getByRole("link", { name: "y 2 vencen esta semana" })
      expect(week.getAttribute("href")).toBe("/mantencion/equipos?vence=7&faena=ws-2")
      expect(link.contains(week)).toBe(false)
      expect(screen.queryByText(/Vencen en 7 días/)).toBeNull()
      expect(screen.queryByRole("link", { name: /Notas de pedido/ })).toBeNull()
    })

    it("vencidas y ninguna más esta semana: lo dice, y no inventa «vencen»", () => {
      render(<PanelToday {...base} inWorkshop={3} overdue={7} dueIn7Days={7} />)
      expect(screen.getByRole("link", { name: /Mantenciones vencidas/ }).textContent).toContain("ninguna vence esta semana")
    })

    it("una sola que vence va en singular", () => {
      render(<PanelToday {...base} inWorkshop={3} overdue={2} dueIn7Days={3} />)
      expect(screen.getByRole("link", { name: "y 1 vence esta semana" })).toBeTruthy()
    })

    it("sin vencidas pero con alguna por vencer, la cifra dice «Ninguna» y el enlace abre `vence=7`, que lista justo esas", () => {
      render(<PanelToday {...base} inWorkshop={3} overdue={0} dueIn7Days={2} worksiteId="ws-1" />)
      const link = screen.getByRole("link", { name: /Mantenciones vencidas/ })
      expect(link.textContent).toContain("Ninguna")
      expect(link.textContent).toContain("2 vencen esta semana")
      expect(link.getAttribute("href")).toBe("/mantencion/equipos?vence=7&faena=ws-1")
    })

    it("sin vencidas ni por vencer no hay enlace a una lista vacía", () => {
      render(<PanelToday {...base} inWorkshop={3} overdue={0} dueIn7Days={0} />)
      expect(screen.queryByRole("link", { name: /Mantenciones vencidas/ })).toBeNull()
      expect(due().textContent).toContain("Mantenciones vencidasNinguna")
    })

    it("sin dato (la consulta falló) la cifra no se ofrece, en vez de un cero falso", () => {
      render(<PanelToday {...base} inWorkshop={1} overdue={null} dueIn7Days={null} />)
      expect(due().textContent).not.toContain("Mantenciones vencidas")
      cleanup()
      render(<PanelToday {...base} inWorkshop={1} overdue={4} dueIn7Days={null} />)
      expect(due().textContent).not.toContain("Mantenciones vencidas")
    })

    it("cuatro cifras en la misma tira (regla A1: máximo 4, cada una accionable)", () => {
      render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} overdue={4} dueIn7Days={4} />)
      expect(within(due()).getAllByRole("link")).toHaveLength(4)
    })

    it("lo que vence esta semana nunca es negativo", () => {
      expect(dueThisWeek(7, 9)).toBe(2)
      expect(dueThisWeek(7, 7)).toBe(0)
      expect(dueThisWeek(7, 5)).toBe(0)
    })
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

  // R2 (tercera tanda): el administrador de contrato veía «4 · Las asigna la jefatura» y su trabajo real (recibir y dar la
  // conformidad) en letra chica y sin enlace. La primera celda es lo que le toca a quien mira.
  describe("la primera celda empieza por lo que te toca", () => {
    const orders = (o: Partial<Record<"assign" | "receive" | "conform" | "start" | "work", number>>) =>
      ({ reviewable: null, ownPending: 0, orders: { assign: 0, receive: 0, conform: 0, start: 0, work: 0, ...o } })

    it("quien no asigna pero tiene OT que esperan su acción ve «OT que te esperan», con la suma y de qué se compone", () => {
      render(<PanelToday {...base} unassignedOrders={4} canAssign={false} queue={orders({ receive: 1, conform: 4 })} worksiteId="ws-1" />)
      const region = screen.getByRole("region", { name: "Pendientes de hoy" })
      // Sin enlace (varias etapas): la celda se lee en la franja.
      const cell = { textContent: region.textContent }
      expect(cell.textContent).toMatch(/OT que te esperan\s*5/)
      expect(cell.textContent).toContain("1 por recibir · 4 por dar conformidad")
      // Lo que no es suyo ya no encabeza la franja.
      expect(screen.queryByText(/Las asigna la jefatura/)).toBeNull()
      expect(screen.queryByRole("link", { name: /Órdenes por asignar/ })).toBeNull()
    })

    it("con varias etapas la cifra no enlaza: ninguna pestaña lista todas las OT que cuenta (integración 2026-12-01)", () => {
      render(<PanelToday {...base} unassignedOrders={4} canAssign={false} queue={orders({ receive: 1, conform: 4 })} worksiteId="ws-1" />)
      expect(screen.queryByRole("link", { name: /OT que te esperan/ })).toBeNull()
      expect(screen.getByText("OT que te esperan")).toBeTruthy()
    })

    it("con una sola acción abre su pestaña y el secundario sólo nombra la etapa", () => {
      render(<PanelToday {...base} unassignedOrders={4} canAssign={false} queue={orders({ conform: 3 })} />)
      const cell = screen.getByRole("link", { name: /OT que te esperan/ })
      expect(cell.textContent).toContain("3")
      expect(cell.textContent).toContain("por dar conformidad")
      expect(cell.textContent).not.toContain("3 por dar conformidad")
      expect(cell.getAttribute("href")).toBe("/mantencion/ot?estado=recepcionada")
    })

    it("las asignadas a ti (ingresar o trabajar la suya) se abren con tu mecánico, para que la lista cuente lo mismo", () => {
      render(<PanelToday {...base} unassignedOrders={4} canAssign={false} userId="u-1" queue={orders({ start: 2 })} worksiteId="ws-1" />)
      const cell = screen.getByRole("link", { name: /OT que te esperan/ })
      expect(cell.textContent).toContain("2")
      expect(cell.getAttribute("href")).toBe("/mantencion/ot?estado=asignada&faena=ws-1&mecanico=u-1")
    })

    it("quien asigna sigue viendo «Órdenes por asignar», con su secundario de siempre, aunque tenga más OT esperándolo", () => {
      render(<PanelToday {...base} unassignedOrders={5} canAssign queue={orders({ assign: 5, receive: 2 })} />)
      expect(screen.getByRole("link", { name: /Órdenes por asignar/ }).textContent).toContain("7 esperan una acción tuya: 5 por asignar · 2 por recibir")
      expect(screen.queryByText(/OT que te esperan/)).toBeNull()
    })

    it("sin acciones pendientes y sin permiso de asignar queda la celda neutra de siempre", () => {
      render(<PanelToday {...base} unassignedOrders={4} canAssign={false} queue={orders({})} />)
      const cell = screen.getByRole("link", { name: /Órdenes por asignar/ })
      expect(cell.textContent).toContain("4")
      expect(cell.textContent).toContain("Las asigna la jefatura")
      expect(screen.queryByText(/OT que te esperan/)).toBeNull()
    })

    it("si la cola no se pudo leer, la celda neutra: no se inventa un «te esperan»", () => {
      render(<PanelToday {...base} unassignedOrders={4} canAssign={false} queue={null} />)
      expect(screen.getByRole("link", { name: /Órdenes por asignar/ })).toBeTruthy()
      expect(screen.queryByText(/OT que te esperan/)).toBeNull()
    })

    it("sin permiso de ver las órdenes no hay primera celda de OT", () => {
      render(<PanelToday {...base} unassignedOrders={null} canAssign={false} queue={orders({ conform: 3 })} inWorkshop={1} />)
      expect(screen.queryByText(/OT que te esperan/)).toBeNull()
      expect(screen.queryByText(/Órdenes por asignar/)).toBeNull()
    })

    it("`ordersCellKind` dice qué celda va, y es lo que usa el gráfico de OT para no repetir «Por asignar»", () => {
      expect(ordersCellKind({ unassignedOrders: 5, canAssign: true, queue: orders({ assign: 5 }) })).toBe("unassigned")
      expect(ordersCellKind({ unassignedOrders: 4, canAssign: false, queue: orders({ conform: 4 }) })).toBe("waiting")
      expect(ordersCellKind({ unassignedOrders: 4, canAssign: false, queue: orders({}) })).toBe("unassigned")
      expect(ordersCellKind({ unassignedOrders: 4, canAssign: false, queue: null })).toBe("unassigned")
      expect(ordersCellKind({ unassignedOrders: null, canAssign: true, queue: orders({ assign: 5 }) })).toBeNull()
    })
  })

  it("los destinos de la franja: cada acción de OT abre su pestaña, con la faena y (las suyas) con su mecánico", () => {
    expect(panelTodayHrefs(null)).toEqual({
      unassigned: "/mantencion/ot?estado=solicitada",
      inWorkshop: "/mantencion/equipos?taller=1",
      review: "/mantencion/registros?revision=pendiente",
      overdue: "/mantencion/equipos?estado=vencida",
      dueSoon: "/mantencion/equipos?vence=7",
      orders: {
        assign: "/mantencion/ot?estado=solicitada",
        receive: "/mantencion/ot?estado=trabajo_terminado",
        conform: "/mantencion/ot?estado=recepcionada",
        start: "/mantencion/ot?estado=asignada",
        work: "/mantencion/ot?estado=en_ejecucion",
      },
    })
    const scoped = panelTodayHrefs("ws 1", "u-9")
    expect(scoped.orders.receive).toBe("/mantencion/ot?estado=trabajo_terminado&faena=ws%201")
    expect(scoped.orders.start).toBe("/mantencion/ot?estado=asignada&faena=ws%201&mecanico=u-9")
    expect(scoped.orders.work).toBe("/mantencion/ot?estado=en_ejecucion&faena=ws%201&mecanico=u-9")
    expect(scoped.overdue).toBe("/mantencion/equipos?estado=vencida&faena=ws%201")
  })

  it("sin ninguna cifra que mostrar no deja una franja vacía", () => {
    const { container } = render(<PanelToday {...base} />)
    expect(container).toBeEmptyDOMElement()
  })

  // VisionLink: los equipos con una falla grave o repetida y los que dejaron de reportar. Es un aviso: sólo existe si hay algo.
  describe("«Equipos Cat» (fallas y equipos sin reportar de VisionLink)", () => {
    const region = () => screen.getByRole("region", { name: "Pendientes de hoy" })

    it("con 1 equipo con fallas y 1 sin reportar, el aviso trae ambos números y abre Equipos", () => {
      render(<PanelToday {...base} inWorkshop={3} catAlerts={{ withAlerts: 1, notReporting: 1 }} />)
      const link = screen.getByRole("link", { name: /Ver los equipos/ })
      expect(region().textContent).toContain("1 equipo Cat con fallas · 1 sin reportar")
      // Lleva a su subconjunto (A1): los equipos en alerta, no la flota entera.
      expect(link.getAttribute("href")).toBe("/mantencion/equipos?telemetria=alerta")
    })

    it("no es una quinta celda de la franja (regla A1, UIUX-233)", () => {
      render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} overdue={4} dueIn7Days={4} catAlerts={{ withAlerts: 1, notReporting: 1 }} />)
      // Cuatro celdas contadas: la quinta cifra ya no empuja el ancho de la franja. El aviso Cat vive fuera de la lista de cifras.
      expect(within(region()).getAllByRole("link").filter((link) => !link.textContent?.includes("Ver los equipos"))).toHaveLength(4)
      expect(region().querySelector("[aria-label='Equipos Cat']")).toBeNull()
    })

    it("omite la parte que está en cero", () => {
      const { rerender } = render(<PanelToday {...base} catAlerts={{ withAlerts: 2, notReporting: 0 }} />)
      expect(region().textContent).toContain("2 equipos Cat con fallas")
      expect(region().textContent).not.toContain("sin reportar")
      rerender(<PanelToday {...base} catAlerts={{ withAlerts: 0, notReporting: 3 }} />)
      expect(region().textContent).toContain("3 sin reportar")
      expect(region().textContent).not.toContain("con fallas")
    })

    it("con 0 y 0 no dibuja el aviso", () => {
      render(<PanelToday {...base} inWorkshop={3} catAlerts={{ withAlerts: 0, notReporting: 0 }} />)
      expect(region().textContent).not.toContain("Equipos Cat")
      expect(screen.queryByRole("link", { name: /Ver los equipos/ })).toBeNull()
    })

    it("con catAlerts null (la carga falló) no dibuja el aviso ni un cero falso", () => {
      render(<PanelToday {...base} inWorkshop={3} catAlerts={null} />)
      expect(region().textContent).not.toContain("Equipos Cat")
    })

    it("sin otra cifra, un 0 y 0 o un null no dejan una franja vacía", () => {
      const { container, rerender } = render(<PanelToday {...base} catAlerts={{ withAlerts: 0, notReporting: 0 }} />)
      expect(container).toBeEmptyDOMElement()
      rerender(<PanelToday {...base} catAlerts={null} />)
      expect(container).toBeEmptyDOMElement()
    })

    it("con la faena elegida el enlace abre los equipos en alerta de esa faena, como las demás cifras", () => {
      render(<PanelToday {...base} catAlerts={{ withAlerts: 1, notReporting: 0 }} worksiteId="ws 1" />)
      expect(hrefOf(/Ver los equipos/)).toBe("/mantencion/equipos?telemetria=alerta&faena=ws%201")
    })

    it("va debajo de la franja, después de las pendientes de siempre", () => {
      render(<PanelToday {...base} unassignedOrders={2} inWorkshop={3} pendingReview={5} overdue={4} dueIn7Days={4} catAlerts={{ withAlerts: 1, notReporting: 1 }} />)
      const links = within(region()).getAllByRole("link").map((link) => link.textContent ?? "")
      expect(links[links.length - 1]).toContain("Ver los equipos")
    })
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
