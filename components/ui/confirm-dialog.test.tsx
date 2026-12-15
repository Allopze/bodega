// @vitest-environment jsdom
import * as React from "react"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { ConfirmDialog } from "./confirm-dialog"

afterEach(cleanup)

describe("ConfirmDialog", () => {
  it("con `error`, muestra el motivo dentro del diálogo como alerta", () => {
    render(<ConfirmDialog open onOpenChange={vi.fn()} title="Eliminar la medida" description="Se elimina." onConfirm={vi.fn()} error="La medida cambió mientras la editabas." />)
    expect(screen.getByRole("alert")).toHaveTextContent("La medida cambió mientras la editabas.")
  })
  it("sin `error` no hay alerta", () => {
    render(<ConfirmDialog open onOpenChange={vi.fn()} title="Eliminar la medida" description="Se elimina." onConfirm={vi.fn()} />)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("con `confirmDisabled` el botón de confirmar no se puede pulsar aunque el motivo sea válido; por defecto sí", () => {
    const onConfirm = vi.fn()
    const { rerender } = render(
      <ConfirmDialog open onOpenChange={vi.fn()} title="Liberar" description="Se libera." reasonLabel="Motivo" confirmDisabled onConfirm={onConfirm}>
        <p>Cantidad fuera de rango</p>
      </ConfirmDialog>,
    )
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "El equipo se trasladó" } })
    const confirm = screen.getByRole("button", { name: "Confirmar" }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    fireEvent.click(confirm)
    expect(onConfirm).not.toHaveBeenCalled()
    rerender(
      <ConfirmDialog open onOpenChange={vi.fn()} title="Liberar" description="Se libera." reasonLabel="Motivo" onConfirm={onConfirm}>
        <p>Cantidad fuera de rango</p>
      </ConfirmDialog>,
    )
    expect((screen.getByRole("button", { name: "Confirmar" }) as HTMLButtonElement).disabled).toBe(false)
  })

  it("dibuja `children` entre la descripción y el campo de motivo", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={vi.fn()}
        title="Anular la nota"
        description="La nota queda anulada."
        reasonLabel="Motivo"
        onConfirm={vi.fn()}
      >
        <p>Consecuencia en la OT</p>
      </ConfirmDialog>,
    )

    const description = screen.getByText("La nota queda anulada.")
    const consequence = screen.getByText("Consecuencia en la OT")
    const reason = screen.getByLabelText("Motivo")
    expect(description.compareDocumentPosition(consequence) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(consequence.compareDocumentPosition(reason) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // UIUX-47: con la mutación en curso, Esc, el overlay y la X cerraban el
  // diálogo y dejaban a la persona sin saber si el acto se había aplicado.
  it("con `loading` no se cierra con Escape", async () => {
    const onOpenChange = vi.fn()
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Anular la guía"
        description="La guía queda anulada."
        reasonLabel="Motivo"
        loading
        onConfirm={vi.fn()}
      />,
    )

    const motivo = screen.getByLabelText("Motivo")
    fireEvent.keyDown(motivo, { key: "Escape" })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })

    expect(onOpenChange).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("el motivo usa el borde de control y describe el mínimo", () => {
    render(<ConfirmDialog open onOpenChange={vi.fn()} title="Anular" description="Se anula." reasonLabel="Motivo" onConfirm={vi.fn()} />)

    const reason = screen.getByLabelText("Motivo")
    expect(reason).toHaveAccessibleName("Motivo")
    expect(reason).toHaveAccessibleDescription("Mínimo 10 caracteres.")
  })

  it("con motivo, no deja confirmar por debajo de 10 caracteres", () => {
    const onConfirm = vi.fn()
    render(<ConfirmDialog open onOpenChange={vi.fn()} title="Anular" description="Se anula." reasonLabel="Motivo" onConfirm={onConfirm} />)

    const confirm = screen.getByRole("button", { name: "Confirmar" })
    const reason = screen.getByLabelText("Motivo")
    expect((confirm as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(reason, { target: { value: "123456789" } })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(reason, { target: { value: "1234567890" } })
    expect((confirm as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(confirm)
    expect(onConfirm).toHaveBeenCalledWith("1234567890")
  })

  // Causa: el campo `autoFocus` de dentro del diálogo se enfoca antes de que el
  // hook de retorno de foco vea el disparador. Con `children` pasa igual que con
  // cualquier otro campo del contenido.
  it("Escape devuelve el foco al botón que lo abrió aunque un campo de `children` tenga autoFocus", async () => {
    function Harness() {
      const [open, setOpen] = React.useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Anular nota</button>
          <ConfirmDialog open={open} onOpenChange={setOpen} title="Anular la nota" description="Se anula." onConfirm={vi.fn()}>
            <textarea aria-label="Observación" autoFocus />
          </ConfirmDialog>
        </>
      )
    }
    render(<Harness />)
    const trigger = screen.getByRole("button", { name: "Anular nota" })
    trigger.focus()
    fireEvent.click(trigger)

    const observacion = await screen.findByRole("textbox", { name: "Observación" })
    await waitFor(() => expect(document.activeElement).toBe(observacion))
    fireEvent.keyDown(observacion, { key: "Escape" })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  // F100: el segundo toque de un doble toque caía sobre el fondo y cerraba el aviso apenas abierto.
  describe("outsideTapGuardMs", () => {
    function setup(guard?: number) {
      const onOpenChange = vi.fn()
      render(<ConfirmDialog open onOpenChange={onOpenChange} title="El trabajo se detendrá" description="Se detiene." outsideTapGuardMs={guard} onConfirm={vi.fn()} />)
      return onOpenChange
    }
    const tick = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })

    it("recién abierto, un toque en el fondo no lo cierra; pasada la guarda, sí", async () => {
      const onOpenChange = setup(150)
      await tick(20)
      fireEvent.pointerDown(document.body)
      await tick(20)
      expect(onOpenChange).not.toHaveBeenCalled()
      await tick(200)
      fireEvent.pointerDown(document.body)
      await tick(20)
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it("Cancelar y Escape cierran desde el primer instante", async () => {
      const onOpenChange = setup(150)
      fireEvent.click(screen.getByRole("button", { name: "Cancelar" }))
      expect(onOpenChange).toHaveBeenCalledWith(false)
      onOpenChange.mockClear()
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
      await tick(30)
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })

    it("sin la prop el fondo cierra enseguida (comportamiento de siempre)", async () => {
      const onOpenChange = setup()
      await tick(20)
      fireEvent.pointerDown(document.body)
      await tick(20)
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })
  })
})
