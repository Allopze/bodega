// @vitest-environment jsdom
import * as React from "react"
import { cleanup, fireEvent, render, screen, act, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"

function Harness({ kind, autoFocusField = false }: { kind: "dialog" | "sheet"; autoFocusField?: boolean }) {
  const [open, setOpen] = React.useState(false)
  const Root = kind === "dialog" ? Dialog : Sheet
  const Content = kind === "dialog" ? DialogContent : SheetContent
  const Title = kind === "dialog" ? DialogTitle : SheetTitle
  const Desc = kind === "dialog" ? DialogDescription : SheetDescription
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Abrir</button>
      <Root open={open} onOpenChange={setOpen}>
        <Content>
          <Title>Título</Title>
          <Desc>Descripción</Desc>
          <input aria-label="Campo" />
          {autoFocusField && <textarea aria-label="Motivo" autoFocus />}
        </Content>
      </Root>
    </>
  )
}

describe.each(["dialog", "sheet"] as const)("retorno de foco (%s) sin Trigger de Radix", (kind) => {
  afterEach(cleanup)

  it("devuelve el foco al botón propio al cerrar con Escape", async () => {
    render(<Harness kind={kind} />)
    const button = screen.getByRole("button", { name: "Abrir" })
    button.focus()
    fireEvent.click(button)
    await screen.findByRole("dialog")
    expect(document.activeElement).not.toBe(button)
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  // Causa: React enfoca el `autoFocus` al montar, antes de que Radix llame a
  // `onOpenAutoFocus`; el hook guardaba ese campo (que luego se desmonta) y el
  // foco caía en <body>. El disparador tiene que ser el botón que abrió.
  it("devuelve el foco al botón aunque el diálogo abra con un campo autoFocus", async () => {
    render(<Harness kind={kind} autoFocusField />)
    const button = screen.getByRole("button", { name: "Abrir" })
    button.focus()
    fireEvent.click(button)
    const motivo = await screen.findByRole("textbox", { name: "Motivo" })
    await waitFor(() => expect(document.activeElement).toBe(motivo))
    fireEvent.keyDown(motivo, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(document.activeElement).toBe(button)
  })
})

/* "Más acciones → Corregir estado…": el ítem que tenía el foco desaparece al
 * cerrarse el menú, así que el foco debe volver al botón que abrió el menú. El
 * menú se simula con la misma rotulación que usa Radix (`aria-labelledby` del
 * contenido = id del botón disparador). */
function MenuHarness() {
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <button type="button" id="menu-trigger" onClick={() => setMenuOpen(true)}>Más acciones</button>
      {menuOpen && (
        <div role="menu" aria-labelledby="menu-trigger">
          <button type="button" role="menuitem" onClick={() => { setOpen(true); setTimeout(() => setMenuOpen(false), 0) }}>
            Corregir estado
          </button>
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Corregir estado</DialogTitle>
          <DialogDescription>Descripción</DialogDescription>
        </DialogContent>
      </Dialog>
    </>
  )
}

describe("retorno de foco desde un ítem de menú", () => {
  afterEach(cleanup)

  it("vuelve al botón que abrió el menú, no al ítem que ya no existe", async () => {
    render(<MenuHarness />)
    const trigger = screen.getByRole("button", { name: "Más acciones" })
    fireEvent.click(trigger)
    const item = screen.getByRole("menuitem", { name: "Corregir estado" })
    item.focus()
    fireEvent.click(item)
    await screen.findByRole("dialog")
    await act(async () => { await new Promise((r) => setTimeout(r, 10)) })
    expect(screen.queryByRole("menu")).toBeNull()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(document.activeElement).toBe(trigger)
  })
})

/* Foco inicial (decisión 2026-12-19): nunca en la X de cerrar. Con puntero fino va al primer campo
 * editable; sin campo, con puntero táctil o con un combobox primero, al contenedor del panel. */
const realMatchMedia = window.matchMedia

function simulatePointer(kind: "fine" | "coarse") {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: query === (kind === "fine" ? "(pointer: fine)" : "(pointer: coarse)"),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

function InitialFocus({ kind, children, onOpenAutoFocus }: { kind: "dialog" | "sheet"; children?: React.ReactNode; onOpenAutoFocus?: (event: Event) => void }) {
  if (kind === "dialog") {
    return (
      <Dialog open>
        <DialogContent onOpenAutoFocus={onOpenAutoFocus}>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Descripción</DialogDescription>
          {children}
        </DialogContent>
      </Dialog>
    )
  }
  return (
    <Sheet open>
      <SheetContent onOpenAutoFocus={onOpenAutoFocus}>
        {/* Como los paneles reales: la X en el encabezado, antes que cualquier campo. */}
        <SheetHeader>
          <div>
            <SheetTitle>Título</SheetTitle>
            <SheetDescription>Descripción</SheetDescription>
          </div>
          <SheetCloseButton />
        </SheetHeader>
        <SheetBody>{children}</SheetBody>
      </SheetContent>
    </Sheet>
  )
}

describe.each(["dialog", "sheet"] as const)("foco inicial (%s)", (kind) => {
  afterEach(() => {
    cleanup()
    Object.defineProperty(window, "matchMedia", { configurable: true, writable: true, value: realMatchMedia })
  })

  it("con puntero fino enfoca el primer campo editable y no la X", () => {
    simulatePointer("fine")
    render(
      <InitialFocus kind={kind}>
        <button type="button">Un botón antes</button>
        <input aria-label="Cantidad" type="checkbox" />
        <input aria-label="Bloqueado" disabled />
        <input aria-label="Sólo lectura" readOnly />
        <input aria-label="Oculto" type="hidden" />
        <div style={{ display: "none" }}><input aria-label="Escondido" /></div>
        <input aria-label="Nombre" defaultValue="Ana" />
        <textarea aria-label="Motivo" />
      </InitialFocus>,
    )
    const field = screen.getByRole("textbox", { name: "Nombre" })
    expect(field).toHaveFocus()
    expect(screen.getByRole("button", { name: "Cerrar" })).not.toHaveFocus()
    // Como el autofoco de Radix: el valor queda seleccionado para escribir encima.
    expect((field as HTMLInputElement).selectionStart).toBe(0)
    expect((field as HTMLInputElement).selectionEnd).toBe(3)
  })

  it("con puntero fino enfoca un textarea o un select si es el primer campo", () => {
    simulatePointer("fine")
    render(
      <InitialFocus kind={kind}>
        <select aria-label="Estado"><option>Abierto</option></select>
        <input aria-label="Nombre" />
      </InitialFocus>,
    )
    expect(screen.getByRole("combobox", { name: "Estado" })).toHaveFocus()
  })

  it("con puntero táctil enfoca el contenedor del panel (no abre el teclado) y Tab entra al primer control", async () => {
    simulatePointer("coarse")
    render(
      <InitialFocus kind={kind}>
        <input aria-label="Nombre" />
      </InitialFocus>,
    )
    const panel = screen.getByRole("dialog")
    expect(panel).toHaveFocus()
    expect(panel).toHaveAttribute("tabindex", "-1")
    expect(screen.getByRole("textbox", { name: "Nombre" })).not.toHaveFocus()
    expect(screen.getByRole("button", { name: "Cerrar" })).not.toHaveFocus()
  })

  it("sin campo editable enfoca el contenedor aunque haya botones", () => {
    simulatePointer("fine")
    render(
      <InitialFocus kind={kind}>
        <button type="button">Confirmar</button>
        <input aria-label="Bloqueado" disabled />
      </InitialFocus>,
    )
    expect(screen.getByRole("dialog")).toHaveFocus()
    expect(screen.getByRole("button", { name: "Cerrar" })).not.toHaveFocus()
  })

  it("si el primer campo es un combobox, enfoca el contenedor para que su lista no se abra sola", () => {
    simulatePointer("fine")
    render(
      <InitialFocus kind={kind}>
        <input role="combobox" aria-label="Actividad" aria-expanded="false" aria-controls="lista" />
        <input aria-label="Nombre" />
      </InitialFocus>,
    )
    expect(screen.getByRole("dialog")).toHaveFocus()
  })

  it("un `onOpenAutoFocus` del llamador que hace preventDefault manda: no se interviene", () => {
    simulatePointer("fine")
    const consumer = vi.fn((event: Event) => event.preventDefault())
    render(
      <InitialFocus kind={kind} onOpenAutoFocus={consumer}>
        <input aria-label="Nombre" />
      </InitialFocus>,
    )
    expect(consumer).toHaveBeenCalled()
    expect(screen.getByRole("textbox", { name: "Nombre" })).not.toHaveFocus()
    expect(screen.getByRole("button", { name: "Cerrar" })).not.toHaveFocus()
  })
})
