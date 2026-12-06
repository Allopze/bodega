// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useState } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { countdownText } from "../account-sheet"
import { Sheet } from "../dialog"
import { PhotoGrid, PhotoSlot } from "../photo-slot"

/**
 * UI-APP-2: el «atrás» del teléfono cierra la capa de arriba (una hoja), y cerrar con el botón no deja una entrada que
 * el «atrás» tenga que saltar. Sólo con la marca `__NA` del router (si no, Next recarga la página al volver).
 * UI-APP-31: «Quitar» una foto se puede deshacer; la foto sigue en el borrador mientras dura la ventana.
 * UI-APP-19: el bloqueo del PIN se cuenta en mm:ss.
 */

function Harness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(true)
  return open ? <Sheet title="Hoja de prueba" onClose={() => { onClose(); setOpen(false) }}><p>Contenido</p></Sheet> : <p>Cerrada</p>
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(() => {
  document.body.innerHTML = '<div id="mant-content"></div><div id="mant-modals"></div>'
  window.history.replaceState({ __NA: true }, "", "/m/mantencion")
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("«atrás» cierra la hoja de arriba (UI-APP-2)", () => {
  it("el «atrás» del teléfono cierra la hoja abierta, una sola vez", async () => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    await act(tick)
    expect((window.history.state as { mantLayer?: string }).mantLayer).toBeTruthy()

    await act(async () => { window.history.back() })
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(screen.getByText("Cerrada")).toBeTruthy()
    await act(tick)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("cerrar con el botón «Cerrar» de la cabecera quita su entrada: el historial queda como estaba", async () => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    await act(tick)
    expect(screen.getByRole("button", { name: "Cerrar" }).className).toContain("sheet-close")

    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await waitFor(() => expect((window.history.state as { mantLayer?: string } | null)?.mantLayer).toBeUndefined())
    await act(tick)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("sin la marca `__NA` del router no apila nada: el «atrás» sigue como antes", async () => {
    window.history.replaceState({}, "", "/m/mantencion")
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    await act(tick)
    expect((window.history.state as { mantLayer?: string } | null)?.mantLayer).toBeUndefined()
    expect(onClose).not.toHaveBeenCalled()
  })
})

function DirtySheetHarness() {
  const [open, setOpen] = useState(true)
  return open ? <Sheet title="Hoja con cambios" dirty onClose={() => setOpen(false)}><p>Algo escrito</p></Sheet> : <p>Hoja cerrada</p>
}

describe("capas que se cierran en la misma tanda (UI-APP-2)", () => {
  it("una hoja con cambios y su «Descartar» se cierran juntos: el historial vuelve al punto de partida", async () => {
    const stateBefore = window.history.state
    render(<DirtySheetHarness />)
    await act(tick)
    // «Cerrar» con cambios pregunta: la hoja y la pregunta quedan apiladas, una encima de la otra.
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }))
    await act(tick)
    expect(screen.getByRole("alertdialog", { name: "¿Descartar lo que escribiste?" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }))
    await waitFor(() => expect(screen.getByText("Hoja cerrada")).toBeTruthy())
    await act(tick)

    // Un nuevo apilado deshace lo que quedaba por delante: si las dos entradas sobrevivieran, el «atrás» caería en una capa muerta.
    window.history.pushState({ __NA: true, marker: "tras-cerrar" }, "", "/m/mantencion")
    await act(async () => { window.history.back() })
    await waitFor(() => expect(window.history.state).toEqual(stateBefore))
    expect((window.history.state as { mantLayer?: string } | null)?.mantLayer).toBeUndefined()
  })
})

describe("«Quitar» una foto se deshace (UI-APP-31)", () => {
  it("durante la ventana la foto sigue en el borrador; «Deshacer» la deja como estaba", async () => {
    const onChange = vi.fn()
    const context = { authorUserId: "u-1", deviceId: "d-1", kind: "filtros" as const, equipment: { code: "KA-140", plate: "SGCP-84" } }
    render(<PhotoSlot number={1} label="Filtros usados" photoId="00000000-0000-4000-8000-000000000041" context={context} onChange={onChange} />)

    fireEvent.click(screen.getByRole("button", { name: "Quitar foto de Filtros usados" }))
    expect(screen.getByText("Foto quitada.")).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Deshacer" }))
    expect(screen.queryByText("Foto quitada.")).toBeNull()
    expect(screen.getByRole("button", { name: "Quitar foto de Filtros usados" })).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe("«Quitar» una foto del trabajo en la correctiva se deshace (UIUX-107)", () => {
  const context = { authorUserId: "u-1", deviceId: "d-1", kind: "correctiva" as const, equipment: { code: "KA-140", plate: "SGCP-84" } }
  const gridProps = { photoIds: ["00000000-0000-4000-8000-000000000043"], context, onAdd: vi.fn() }

  it("la miniatura no borra al instante: queda «Foto quitada» y «Deshacer» no la toca", () => {
    const onRemove = vi.fn()
    render(<PhotoGrid {...gridProps} onRemove={onRemove} />)

    fireEvent.click(screen.getByRole("button", { name: "Quitar foto 1" }))
    expect(screen.getByText("Foto quitada.")).toBeTruthy()
    expect(onRemove).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Deshacer" }))
    expect(screen.queryByText("Foto quitada.")).toBeNull()
    expect(screen.getByRole("button", { name: "Quitar foto 1" })).toBeTruthy()
    expect(onRemove).not.toHaveBeenCalled()
  })

  it("desmontar durante la ventana confirma la quita: la foto sale del borrador", () => {
    const onRemove = vi.fn()
    const { unmount } = render(<PhotoGrid {...gridProps} onRemove={onRemove} />)

    fireEvent.click(screen.getByRole("button", { name: "Quitar foto 1" }))
    expect(onRemove).not.toHaveBeenCalled()

    unmount()
    expect(onRemove).toHaveBeenCalledTimes(1)
    expect(onRemove).toHaveBeenCalledWith(gridProps.photoIds[0])
  })
})

describe("«Quitar» con la ventana abierta al desmontar (UI-APP-31)", () => {
  it("desmontar durante la ventana confirma la quita: la foto sale del borrador y la cabecera no dice «Lista» mientras tanto", () => {
    const onChange = vi.fn()
    const context = { authorUserId: "u-1", deviceId: "d-1", kind: "filtros" as const, equipment: { code: "KA-140", plate: "SGCP-84" } }
    const { unmount } = render(<PhotoSlot number={1} label="Filtros usados" photoId="00000000-0000-4000-8000-000000000042" context={context} onChange={onChange} />)

    fireEvent.click(screen.getByRole("button", { name: "Quitar foto de Filtros usados" }))
    expect(screen.queryByText("Lista")).toBeNull()
    expect(screen.getByText("Quitando…")).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()

    unmount()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(null)
  })
})

describe("bloqueo del PIN (UI-APP-19)", () => {
  it("se muestra como minutos y segundos, con dos cifras en los segundos", () => {
    expect(countdownText(25_000)).toBe("0:25")
    expect(countdownText(65_000)).toBe("1:05")
    expect(countdownText(0)).toBe("0:00")
  })
})
