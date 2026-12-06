// @vitest-environment jsdom

import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { OperationMessage } from "./operation-message"

describe("OperationMessage", () => {
  it("un error de operación se anuncia como alert y con el token -ink", () => {
    // UIUX-26: el patrón previo (`<p role="status">`) no interrumpía al lector
    // de pantalla y pintaba el rechazo igual que el cuerpo del diálogo.
    render(<OperationMessage operation={{ message: "No tienes permiso para cerrar esta CAPA.", messageTone: "error" }} />)
    const alert = screen.getByRole("alert")
    expect(alert.textContent).toBe("No tienes permiso para cerrar esta CAPA.")
    expect(alert.getAttribute("aria-live")).toBe("assertive")
    expect(alert.className).toContain("text-[var(--color-danger-ink)]")
  })
  it("un éxito va como status cortés", () => {
    render(<OperationMessage operation={{ message: "Guardado correctamente.", messageTone: "success" }} />)
    const status = screen.getByRole("status")
    expect(status.getAttribute("aria-live")).toBe("polite")
    expect(status.className).toContain("text-[var(--color-success-ink)]")
  })
  it("sin tono declara el error (peor caso), no un status silencioso", () => {
    render(<OperationMessage operation={{ message: "Sin conexión: no se pudo enviar." }} />)
    expect(screen.getByRole("alert")).toBeTruthy()
    expect(screen.queryByRole("status")).toBeNull()
  })
  it("sin mensaje no deja un nodo vacío en el diálogo", () => {
    const { container } = render(<OperationMessage operation={{ message: "" }} />)
    expect(container.firstChild).toBeNull()
  })
})
