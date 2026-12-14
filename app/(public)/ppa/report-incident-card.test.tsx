// @vitest-environment jsdom
/**
 * F26: la portada y el resultado del PPA enlazan el canal público de reporte (`/reportar-incidente`), con la faena ya
 * elegida cuando se sabe cuál es. Sin señal no se manda al trabajador a una página que no cargaría.
 */
import { act, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"

import { ReportIncidentCard } from "./report-incident-card"

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value })
  act(() => { window.dispatchEvent(new Event(value ? "online" : "offline")) })
}

beforeEach(() => setOnline(true))

describe("ReportIncidentCard (F26)", () => {
  it("con la faena conocida el enlace la lleva elegida", () => {
    render(<ReportIncidentCard worksiteId="ws_abc-123" />)
    expect(screen.getByText("¿Viste algo inseguro?")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Repórtalo aquí" }).getAttribute("href")).toBe("/reportar-incidente?faena=ws_abc-123")
  })

  it("sin faena (enlace sin acreditar) el enlace deja elegirla en el formulario", () => {
    render(<ReportIncidentCard />)
    expect(screen.getByRole("link", { name: "Repórtalo aquí" }).getAttribute("href")).toBe("/reportar-incidente")
  })

  it("el id de la faena viaja codificado en la dirección", () => {
    render(<ReportIncidentCard worksiteId="a b&c" />)
    expect(screen.getByRole("link", { name: "Repórtalo aquí" }).getAttribute("href")).toBe("/reportar-incidente?faena=a%20b%26c")
  })

  /**
   * El resultado vive en `/ppa/result/<token>`: ese token no debe viajar como `Referer` al canal de reporte, que
   * existe para que no se rastree a quien reporta. `<a>` y no `next/link`: éste navega «suave» y precarga con la
   * dirección de origen, sin respetar el atributo.
   */
  it("el enlace no manda de dónde viene: sin referente y como <a> común", () => {
    render(<ReportIncidentCard worksiteId="ws1" />)
    const link = screen.getByRole("link", { name: "Repórtalo aquí" })
    expect(link.tagName).toBe("A")
    expect(link.getAttribute("referrerpolicy")).toBe("no-referrer")
    expect(link.getAttribute("rel")).toContain("noreferrer")
  })

  it("dice que no necesita cuenta ni dar el nombre", () => {
    render(<ReportIncidentCard />)
    expect(screen.getByText(/sin necesidad de cuenta/)).toBeTruthy()
    expect(screen.getByText(/sin dar tu nombre/)).toBeTruthy()
  })

  it("sin señal cambia el enlace por el aviso, y lo vuelve a mostrar cuando hay señal", async () => {
    setOnline(false)
    render(<ReportIncidentCard worksiteId="ws1" />)
    expect(screen.queryByRole("link", { name: "Repórtalo aquí" })).toBeNull()
    expect(screen.getByText(/Para reportar necesitas señal/)).toBeTruthy()

    setOnline(true)
    await waitFor(() => expect(screen.getByRole("link", { name: "Repórtalo aquí" })).toBeTruthy())
    expect(screen.queryByText(/Para reportar necesitas señal/)).toBeNull()
  })
})
