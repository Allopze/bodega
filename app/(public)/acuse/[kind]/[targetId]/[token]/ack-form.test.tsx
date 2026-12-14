// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

vi.mock("../../../actions", () => ({ submitPublicAcknowledgement: vi.fn() }))

import { PublicAcknowledgementForm } from "./ack-form"

afterEach(cleanup)

const base = { kind: "permiso" as const, targetId: "c1", token: "t", alreadyAcknowledgedAt: null, eligible: true, ineligibleReason: null }

describe("PublicAcknowledgementForm", () => {
  it("el botón dice que leyó", () => {
    render(<PublicAcknowledgementForm {...base} />)
    expect(screen.getByRole("button", { name: "Confirmo que lo leí" })).toBeTruthy()
  })
  it("sin ventana abierta no ofrece el botón", () => {
    render(<PublicAcknowledgementForm {...base} eligible={false} ineligibleReason="El permiso cerró." />)
    expect(screen.queryByRole("button")).toBeNull()
  })
})
