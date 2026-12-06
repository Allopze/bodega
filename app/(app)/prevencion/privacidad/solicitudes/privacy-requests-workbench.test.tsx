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

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

import { resolvePagination } from "@/lib/pagination"
import { PrivacyRequestsWorkbench } from "./privacy-requests-workbench"

afterEach(cleanup)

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

function renderWorkbench(rows: ReturnType<typeof row>[]) {
  return render(
    <PrivacyRequestsWorkbench
      rows={rows}
      canExport={false}
      canExportClinical={false}
      pagination={resolvePagination({ pageParam: undefined, totalItems: rows.length, pageSize: 50 })}
    />,
  )
}

describe("PrivacyRequestsWorkbench — fechas de recepción y vencimiento", () => {
  it("muestra el día de Chile en dd-mm-aaaa, no el recorte UTC del ISO", () => {
    renderWorkbench([row()])

    // 2026-11-01 01:30Z = 31-10-2026 22:30 en Chile (UTC-3); el vencimiento
    // 2026-12-01 02:59:59Z = 30-11-2026 23:59 (el último minuto del plazo).
    expect(screen.getByText("31-10-2026")).toBeInTheDocument()
    expect(screen.getByText("Vence 30-11-2026")).toBeInTheDocument()
    expect(screen.queryByText(/2026-11-01/)).toBeNull()
  })

  it("sin plazo no inventa «Vence»", () => {
    renderWorkbench([row({ dueAt: null })])

    expect(screen.getByText("31-10-2026")).toBeInTheDocument()
    expect(screen.queryByText(/Vence/)).toBeNull()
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

    const rowEl = screen.getByText("Ana Pérez").closest("tr")!
    expect(within(rowEl).getByRole("button", { name: "Iniciar validación de identidad" })).toBeTruthy()
  })
})

describe("PrivacyRequestsWorkbench — el plazo legal se señala", () => {
  it("una solicitud abierta y vencida dice «Vencida» y cuánto lleva; la fecha exacta sigue a la vista", () => {
    renderWorkbench([row({ status: "validando_identidad", dueAt: "2020-01-10 12:00:00+00" })])

    expect(screen.getByText(/^Vencida hace \d+ días$/)).toBeInTheDocument()
    expect(screen.getByText("Vence 10-01-2020")).toBeInTheDocument()
  })

  it("una solicitud cerrada no recibe la insignia de plazo: el plazo ya no obliga", () => {
    renderWorkbench([row({ status: "completada", dueAt: "2020-01-10 12:00:00+00" })])

    expect(screen.queryByText(/^Vencida/)).toBeNull()
    expect(screen.queryByText(/^Vence en/)).toBeNull()
  })
})

describe("PrivacyRequestsWorkbench — «Requiere tu atención» (TB5)", () => {
  it("cuenta las solicitudes abiertas y deja fuera las cerradas", () => {
    renderWorkbench([
      row({ id: "r-1", status: "recibida" }),
      row({ id: "r-2", status: "en_proceso", dueAt: null }),
      row({ id: "r-3", status: "completada" }),
      row({ id: "r-4", status: "rechazada" }),
    ])

    expect(screen.getByRole("button", { name: "Requiere tu atención (2)" })).toBeInTheDocument()
  })

  it("al activarlo la tabla muestra sólo esas filas", () => {
    renderWorkbench([
      row({ id: "r-1", subjectName: "Ana Pérez", status: "recibida" }),
      row({ id: "r-3", subjectName: "Beto Ruiz", status: "completada" }),
    ])

    fireEvent.click(screen.getByRole("button", { name: "Requiere tu atención (1)" }))

    expect(screen.queryByText("Beto Ruiz")).toBeNull()
    expect(screen.getByText("Ana Pérez")).toBeInTheDocument()
  })
})
