// @vitest-environment jsdom
import * as React from "react"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * Revisión UI/UX 2026-12-06 · hojas con `keep` abiertas desde fuera (menú «Más» de la tabla): la hoja queda montada
 * entre aperturas, y con ella el estado de la acción. Ahora el formulario vive dentro del contenido; las fotos de
 * evidencia siguen en la hoja, que es quien las descarta al cerrar.
 */

const actions = vi.hoisted(() => ({
  createAssignmentAction: vi.fn(),
  returnAssignmentAction: vi.fn(),
  transferAssignmentAction: vi.fn(),
  recordAssignmentAcceptanceAction: vi.fn(),
}))
// El formulario navega con `useHighlightSaved` (router.replace) al guardar; aquí no hay App Router montado.
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }) }))
vi.mock("./actions", () => actions)
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/observability/sentry-client", () => ({ reportBoundaryError: vi.fn() }))

import { AcceptanceSheet } from "./acceptance-sheet"
import { AssignmentSheet } from "./assignment-sheet"
import { ReturnSheet } from "./return-sheet"
import { TransferSheet } from "./transfer-sheet"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const ASSIGNMENT = {
  id: "asg-1", code: "ACTA-0007", assetId: "asset-1", assetCode: "TI-NB-0042", workerName: "Ana Pérez",
  worksiteName: "Oficina Central", deliveredAt: "2026-11-01T10:00",
}

/** Como la tabla: el estado abierto vive fuera y un botón lo enciende. */
function ControlledReturn() {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Abrir devolución</button>
      <ReturnSheet open={open} onOpenChange={setOpen} assignment={ASSIGNMENT} />
    </>
  )
}

describe("Hojas de custodia · cada apertura parte de cero", () => {
  it("devolución: tras un rechazo, cerrar y reabrir no trae las observaciones ni el error", async () => {
    actions.returnAssignmentAction.mockResolvedValue({ ok: false, message: "Revisa los datos", fieldErrors: { returnedAt: ["La devolución no puede ser anterior a la entrega"] } })
    render(<ControlledReturn />)

    fireEvent.click(screen.getByRole("button", { name: "Abrir devolución" }))
    const notes = screen.getByLabelText("Observaciones de la devolución") as HTMLTextAreaElement
    fireEvent.change(notes, { target: { value: "Pantalla con rayas" } })
    fireEvent.submit(notes.closest("form")!)
    expect(await screen.findByText("La devolución no puede ser anterior a la entrega")).toBeDefined()
    expect((screen.getByLabelText("Observaciones de la devolución") as HTMLTextAreaElement).value).toBe("Pantalla con rayas")

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    fireEvent.click(screen.getByRole("button", { name: "Abrir devolución" }))

    expect((screen.getByLabelText("Observaciones de la devolución") as HTMLTextAreaElement).value).toBe("")
    expect(screen.queryByText("La devolución no puede ser anterior a la entrega")).toBeNull()
  })

  it("entrega, transferencia y acuse abren su formulario dentro de la hoja", () => {
    const { unmount } = render(<AssignmentSheet open onOpenChange={() => {}} workers={[]} worksites={[]} assets={[]} />)
    expect(screen.getByRole("dialog", { name: "Nueva entrega" })).toBeDefined()
    unmount()

    const transfer = render(<TransferSheet open onOpenChange={() => {}} assignment={ASSIGNMENT} workers={[]} worksites={[]} />)
    expect(screen.getByRole("dialog", { name: "Transferir activo" })).toBeDefined()
    transfer.unmount()

    render(<AcceptanceSheet open onOpenChange={() => {}} assignment={ASSIGNMENT} />)
    expect(screen.getByRole("dialog", { name: "Acuse — acta ACTA-0007" })).toBeDefined()
  })
})
