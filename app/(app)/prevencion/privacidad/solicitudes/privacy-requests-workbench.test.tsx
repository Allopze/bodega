// @vitest-environment jsdom
/**
 * Fase 0.6 (AUDITORIA_VISUALIZACIONES_CHOME): la tabla de solicitudes recortaba
 * `receivedAt`/`dueAt` con `.slice(0, 10)`. Son `timestamptz`, así que el
 * recorte entrega el día en UTC (el 31 de octubre a las 22:30 de Chile salía
 * como «2026-11-01»), con el formato ISO en vez del dd-mm-aaaa del resto de la
 * plataforma. El plazo de respuesta de un derecho ARCO se cuenta en días
 * corridos de Chile: un día de más o de menos cambia el vencimiento que se lee.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "" }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/prevencion/privacidad/solicitudes",
  useSearchParams: () => new URLSearchParams(nav.search),
}))

import { resolvePagination } from "@/lib/pagination"
import { PrivacyRequestsWorkbench } from "./privacy-requests-workbench"

afterEach(() => {
  cleanup()
  nav.replace.mockReset()
  nav.search = ""
})

function row(overrides: Partial<Parameters<typeof PrivacyRequestsWorkbench>[0]["rows"][number]> = {}) {
  return {
    id: "req-1",
    subjectWorkerId: "w-1",
    subjectName: "Ana Pérez",
    subjectRut: "11.111.111-1",
    worksiteName: "Faena Norte",
    rightType: "access",
    status: "recibida",
    requestScope: "Copia de mis datos",
    // Forma en que `timestamptz` llega con `mode: "string"`: instante en UTC.
    receivedAt: "2026-11-01 01:30:00+00",
    dueAt: "2026-12-01 02:59:59+00",
    legalHold: false,
    legalHoldReason: null,
    identityVerifiedAt: null,
    ...overrides,
  }
}

function renderWorkbench(
  rows: ReturnType<typeof row>[],
  { attentionCount = rows.filter((r) => !["completada", "rechazada"].includes(r.status)).length, onlyAttention = false } = {},
) {
  return render(
    <PrivacyRequestsWorkbench
      rows={rows}
      canExport={false}
      canExportClinical={false}
      pagination={resolvePagination({ pageParam: undefined, totalItems: rows.length, pageSize: 50 })}
      attentionCount={attentionCount}
      onlyAttention={onlyAttention}
    />,
  )
}

describe("PrivacyRequestsWorkbench — fechas de recepción y vencimiento", () => {
  it("muestra el día de Chile en dd-mm-aaaa, no el recorte UTC del ISO", () => {
    renderWorkbench([row()])

    // 2026-11-01 01:30Z = 31-10-2026 22:30 en Chile (UTC-3); el vencimiento
    // 2026-12-01 02:59:59Z = 30-11-2026 23:59 (el último minuto del plazo).
    expect(within(screen.getByRole("table")).getByText("31-10-2026")).toBeInTheDocument()
    expect(within(screen.getByRole("table")).getByText("Vence 30-11-2026")).toBeInTheDocument()
    expect(screen.queryByText(/2026-11-01/)).toBeNull()
  })

  it("sin plazo no inventa «Vence»", () => {
    renderWorkbench([row({ dueAt: null })])

    expect(within(screen.getByRole("table")).getByText("31-10-2026")).toBeInTheDocument()
    expect(within(screen.getByRole("table")).queryByText(/Vence/)).toBeNull()
  })
})

describe("PrivacyRequestsWorkbench — acciones de la fila (TB4)", () => {
  it("deja a la vista sólo la acción de la etapa y esconde el resto en «Acciones de …»", () => {
    renderWorkbench([row({ status: "en_proceso" })])

    const table = screen.getByRole("table")
    const rowEl = within(table).getByText("Ana Pérez").closest("tr")!
    // Una sola acción visible: «Completar». «Retener», «Rechazar» y «Ver» viven en el menú.
    expect(within(rowEl).getAllByRole("button").map((button) => button.textContent)).toEqual(["Completar", ""])
    expect(within(rowEl).getByRole("button", { name: "Acciones de la solicitud de Ana Pérez" })).toBeTruthy()
  })

  it("una solicitud recibida ofrece «Iniciar validación de identidad» como acción de la etapa", () => {
    renderWorkbench([row({ status: "recibida" })])

    const rowEl = within(screen.getByRole("table")).getByText("Ana Pérez").closest("tr")!
    expect(within(rowEl).getByRole("button", { name: "Iniciar validación de identidad" })).toBeTruthy()
  })
})

describe("PrivacyRequestsWorkbench — el plazo legal se señala", () => {
  it("una solicitud abierta y vencida dice «Vencida» y cuánto lleva; la fecha exacta sigue a la vista", () => {
    renderWorkbench([row({ status: "validando_identidad", dueAt: "2020-01-10 12:00:00+00" })])

    expect(within(screen.getByRole("table")).getByText(/^Vencida hace \d+ días$/)).toBeInTheDocument()
    expect(within(screen.getByRole("table")).getByText("Vence 10-01-2020")).toBeInTheDocument()
  })

  it("una solicitud cerrada no recibe la insignia de plazo: el plazo ya no obliga", () => {
    renderWorkbench([row({ status: "completada", dueAt: "2020-01-10 12:00:00+00" })])

    expect(screen.queryByText(/^Vencida/)).toBeNull()
    expect(screen.queryByText(/^Vence en/)).toBeNull()
  })
})

describe("PrivacyRequestsWorkbench — «Requiere tu atención» (TB5)", () => {
  it("muestra el contador del servidor (todo el alcance), no las abiertas de esta página", () => {
    // M18 (revisión 2026-12-08): la cifra se contaba con las filas de la página;
    // con más de 50 solicitudes decía 2 cuando había 73 abiertas.
    renderWorkbench([
      row({ id: "r-1", status: "recibida" }),
      row({ id: "r-2", status: "en_proceso", dueAt: null }),
      row({ id: "r-3", status: "completada" }),
      row({ id: "r-4", status: "rechazada" }),
    ], { attentionCount: 73 })

    expect(screen.getByRole("button", { name: /^Requiere tu atención\s*73$/ })).toBeInTheDocument()
  })

  it("al activarlo pide la consulta filtrada al servidor y vuelve a la primera página", () => {
    nav.search = "page=3"
    renderWorkbench([
      row({ id: "r-1", subjectName: "Ana Pérez", status: "recibida" }),
      row({ id: "r-3", subjectName: "Beto Ruiz", status: "completada" }),
    ])

    fireEvent.click(screen.getByRole("button", { name: /^Requiere tu atención\s*1$/ }))

    expect(nav.replace).toHaveBeenCalledWith("/prevencion/privacidad/solicitudes?atencion=1", { scroll: false })
  })

  it("«Todos» quita el filtro sin dejar la URL apuntando a otra página", () => {
    nav.search = "atencion=1&page=2"
    renderWorkbench([row({ status: "recibida" })], { onlyAttention: true })

    fireEvent.click(screen.getByRole("button", { name: "Todos" }))

    expect(nav.replace).toHaveBeenCalledWith("/prevencion/privacidad/solicitudes", { scroll: false })
  })

  it("con el filtro activo y nada abierto conserva el control y lo dice, en vez de «no hay solicitudes»", () => {
    renderWorkbench([], { attentionCount: 0, onlyAttention: true })

    expect(screen.getByRole("button", { name: /^Requiere tu atención\s*0$/ })).toBeInTheDocument()
    expect(screen.getByText("Nada requiere tu atención")).toBeInTheDocument()
    expect(screen.queryByText("No hay solicitudes registradas")).toBeNull()
  })

  it("en móvil cada solicitud es una tarjeta con su acción visible (GOB-18)", () => {
    renderWorkbench([row()])
    const card = screen.getByRole("heading", { name: "Ana Pérez" }).closest("article")!
    expect(within(card).getByRole("button", { name: "Iniciar validación de identidad" })).toBeTruthy()
  })
})
