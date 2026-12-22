// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { PropsWithChildren } from "react"
import type { PdtpMiperClock, PdtpMiperWorksiteCoverage } from "@/lib/prevention/pdtp/miper-coverage-shared"

const bulk = vi.hoisted(() => vi.fn(async () => ({ ok: true })))

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: PropsWithChildren<{ href: string }>) => <a href={href} {...props}>{children}</a>,
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
vi.mock("../cobertura/actions", () => ({ linkPdtpMiperControlsBulkAction: bulk }))
vi.mock("@/lib/utils", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/utils")>()), todayInChile: () => "2026-12-01" }))

import { MiperCoverageCard } from "./miper-coverage-card"

beforeEach(() => {
  vi.clearAllMocks()
  // jsdom no implementa scrollIntoView, que Radix Select usa al abrir la lista.
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)

const partial: PdtpMiperWorksiteCoverage = {
  worksiteId: "ws-1", worksiteName: "Faena Uno", matrixId: "matrix-1", matrixLabel: "MIPER 2026 v1", matrixVersion: 1,
  validFrom: "2026-11-30", required: 3, covered: 1,
  uncovered: [
    { entryId: "e1", rowNumber: 1, hazard: "Atrapamiento", classification: "intolerable", controls: [{ id: "c1", description: "Guarda fija" }] },
    { entryId: "e2", rowNumber: 2, hazard: "Caída de altura", classification: "important", controls: [] },
  ],
}
const clock: PdtpMiperClock = {
  obligationId: "o1", worksiteId: "ws-1", worksiteName: "Faena Uno", matrixId: "matrix-1", matrixLabel: "MIPER 2026 v1",
  dueAt: "2026-12-30", required: 3, covered: 1, status: "pending",
}
const activities = [{ id: "act-1", n: 7, activity: "Controlar riesgos críticos" }]

describe("MiperCoverageCard", () => {
  it("dice cuántos riesgos están cubiertos y lista los que faltan con su clasificación", () => {
    render(<MiperCoverageCard rows={[partial]} clocks={[clock]} activities={activities} canManage canLink />)
    expect(screen.getByText(/riesgos Importantes e Intolerables con una medida vinculada a una actividad/).closest("p")).toHaveTextContent("1 de 3")
    fireEvent.click(screen.getByText("2 riesgos sin medida vinculada"))
    expect(screen.getByText("Atrapamiento")).toBeInTheDocument()
    expect(screen.getByText("Intolerable")).toBeInTheDocument()
    expect(screen.getByText("Importante")).toBeInTheDocument()
    // Un riesgo sin medidas no se puede vincular: manda a la MIPER.
    expect(screen.getByRole("link", { name: "agrégalas en la MIPER" })).toHaveAttribute("href", "/prevencion/miper/matrix-1")
  })

  it("muestra el plazo de 30 días con la fecha límite y los días que faltan", () => {
    render(<MiperCoverageCard rows={[partial]} clocks={[clock]} activities={activities} canManage canLink />)
    expect(screen.getByText(/Plazo para actualizar el programa/)).toHaveTextContent("30-12-2026 (faltan 29 días)")
    expect(screen.getByText(/vigente desde 30-11-2026/)).toBeInTheDocument()
  })

  it("una faena sin MIPER vigente se nombra y enlaza a crearla", () => {
    render(<MiperCoverageCard
      rows={[{ ...partial, worksiteId: "ws-2", worksiteName: "Faena Dos", matrixId: null, matrixLabel: "Sin MIPER vigente", matrixVersion: null, validFrom: null, required: 0, covered: 0, uncovered: [] }]}
      activities={activities} canManage canLink
    />)
    expect(screen.getByText("Una faena sin MIPER vigente")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Crear la MIPER" })).toHaveAttribute("href", "/prevencion/miper")
  })

  it("todo cubierto se marca como completo", () => {
    render(<MiperCoverageCard rows={[{ ...partial, covered: 3, uncovered: [] }]} activities={activities} canManage canLink />)
    expect(screen.getByText("Completa")).toBeInTheDocument()
  })

  it("sin riesgos exigidos no presume cobertura: dice que no hay nada que vincular", () => {
    render(<MiperCoverageCard rows={[{ ...partial, required: 0, covered: 0, uncovered: [] }]} activities={activities} canManage canLink />)
    expect(screen.getByText(/no tiene riesgos Importantes ni Intolerables/)).toBeInTheDocument()
    expect(screen.queryByText("Completa")).toBeNull()
    expect(screen.queryByText(/Todos los riesgos exigidos/)).toBeNull()
  })

  it("pliega las faenas sin nada que hacer y deja a la vista la que tiene brechas o plazo", () => {
    const done = { ...partial, covered: 3, uncovered: [] }
    render(<MiperCoverageCard
      rows={[partial, { ...done, worksiteId: "ws-2", worksiteName: "Faena Dos", matrixId: "m-2" }, { ...done, worksiteId: "ws-3", worksiteName: "Faena Tres", matrixId: "m-3" }, { ...done, worksiteId: "ws-4", worksiteName: "Faena Cuatro", matrixId: "m-4" }]}
      clocks={[
        { ...clock, obligationId: "o3", worksiteId: "ws-3", matrixId: "m-3" },
        { ...clock, obligationId: "o4", worksiteId: "ws-4", matrixId: "m-4", status: "addressed" },
      ]}
      activities={activities} canManage canLink
    />)
    const folded = screen.getByText("Ver las 2 faenas sin pendientes").closest("details")!
    expect(folded.open).toBe(false)
    expect(within(folded).getByText("Faena Dos")).toBeInTheDocument()
    expect(within(folded).getByText("Faena Cuatro")).toBeInTheDocument()
    expect(folded).not.toContainElement(screen.getByText("Faena Uno"))
    expect(folded).not.toContainElement(screen.getByText("Faena Tres"))
  })

  it("sin permiso de gestión o con el programa en revisión no ofrece «Vincular»", () => {
    const { rerender } = render(<MiperCoverageCard rows={[partial]} activities={activities} canManage={false} canLink />)
    expect(screen.queryByRole("button", { name: "Vincular" })).not.toBeInTheDocument()
    rerender(<MiperCoverageCard rows={[partial]} activities={activities} canManage canLink={false} />)
    expect(screen.queryByRole("button", { name: "Vincular" })).not.toBeInTheDocument()
  })

  it("«Vincular» manda todas las medidas elegidas a la actividad en una sola llamada", async () => {
    render(<MiperCoverageCard rows={[partial]} activities={activities} canManage canLink />)
    fireEvent.click(screen.getByRole("button", { name: "Vincular" }))
    const dialog = await screen.findByRole("dialog")
    // Sólo se ofrece el riesgo con medidas; el otro manda a la MIPER.
    expect(within(dialog).getByRole("checkbox", { name: /Atrapamiento/ })).toBeChecked()
    expect(within(dialog).queryByRole("checkbox", { name: /Caída de altura/ })).not.toBeInTheDocument()

    const submit = within(dialog).getByRole("button", { name: /^Vincular/ })
    expect(submit).toBeDisabled()
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Actividad del programa" }))
    fireEvent.click(await screen.findByRole("option", { name: "N°7 · Controlar riesgos críticos" }))
    expect(submit).toBeEnabled()
    fireEvent.click(submit)

    await waitFor(() => expect(bulk).toHaveBeenCalledWith({
      activityId: "act-1", worksiteId: "ws-1", controlIds: ["c1"],
      justification: "Medida de la MIPER vigente incorporada al programa preventivo.",
    }))
  })
})
