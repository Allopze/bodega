/** @vitest-environment jsdom */
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { AwaitingApprovalNotice } from "./awaiting-approval-notice"

afterEach(cleanup)

const HREF = "/prevencion/pdtp/aprobaciones?programId=p1"

describe("AwaitingApprovalNotice", () => {
  it("con una faena elegida habla de esa faena y dice quién puede aprobar", () => {
    render(<AwaitingApprovalNotice count={3} reach="worksite" approveHref={HREF}><p>Pueden aprobar: Ana</p></AwaitingApprovalNotice>)
    expect(screen.getByText("3 ejecuciones esperan aprobación en esta faena")).toBeTruthy()
    expect(screen.getByText("Pueden aprobar: Ana")).toBeTruthy()
    expect(screen.queryByText(/Elige una faena/)).toBeNull()
  })

  it("sin faena elegida suma todas las que ve la persona y pide elegir una para saber quién aprueba", () => {
    const { rerender } = render(<AwaitingApprovalNotice count={5} reach="all" approveHref={HREF} canChooseWorksite />)
    expect(screen.getByText("5 ejecuciones esperan aprobación, sumando todas las faenas")).toBeTruthy()
    expect(screen.getByText(/Elige una faena para ver quién puede aprobar en ella/)).toBeTruthy()

    rerender(<AwaitingApprovalNotice count={1} reach="own" approveHref={HREF} canChooseWorksite />)
    expect(screen.getByText("1 ejecución espera aprobación, sumando tus faenas")).toBeTruthy()
  })

  it("no pide elegir faena cuando la ficha no ofrece ninguna", () => {
    render(<AwaitingApprovalNotice count={2} reach="all" approveHref={HREF} />)
    expect(screen.queryByText(/Elige una faena/)).toBeNull()
  })

  it("enlaza a la bandeja sólo a quien puede aprobar", () => {
    const { rerender } = render(<AwaitingApprovalNotice count={2} reach="all" approveHref={HREF} />)
    expect(screen.getByRole("link", { name: "Aprobar ejecuciones" }).getAttribute("href")).toBe(HREF)
    rerender(<AwaitingApprovalNotice count={2} reach="all" approveHref={null} />)
    expect(screen.queryByRole("link")).toBeNull()
  })

  it("sin pendientes no aparece", () => {
    const { container } = render(<AwaitingApprovalNotice count={0} reach="all" approveHref={HREF} />)
    expect(container.innerHTML).toBe("")
  })
})
