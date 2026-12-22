// @vitest-environment jsdom
/**
 * La prevencionista de faena puede cerrar el mes pero no aprobar: «Ir a aprobar»
 * la llevaba a «acceso denegado» y no decía a quién pedírselo.
 */
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { CloseBlockerList } from "./close-blocker-list"

afterEach(cleanup)

const BLOCKERS = [
  { key: "not_ended" as const, message: "Diciembre aún no termina." },
  { key: "submissions" as const, message: "2 envíos sin aprobar en Noviembre.", href: "/prevencion/pdtp/aprobaciones?programId=p1", actionLabel: "Ir a aprobar", hrefRequiresApproval: true },
]

describe("CloseBlockerList", () => {
  it("quien aprueba tiene el enlace a la bandeja", () => {
    render(<CloseBlockerList blockers={BLOCKERS} canApprove />)
    expect(screen.getByRole("link", { name: "Ir a aprobar" })).toHaveAttribute("href", BLOCKERS[1]!.href)
    expect(screen.queryByText(/Pídeselo/)).toBeNull()
  })

  it("quien no aprueba no recibe un enlace que le va a negar el acceso: se le dice a quién pedirlo", () => {
    render(<CloseBlockerList blockers={BLOCKERS} canApprove={false} />)
    expect(screen.queryByRole("link")).toBeNull()
    expect(screen.getAllByText("Pídeselo a quien aprueba el programa.")).toHaveLength(1)
  })

  it("el enlace a Cierres no exige aprobar: lo ve quien cierra", () => {
    render(<CloseBlockerList blockers={[{ key: "already_closed", message: "Noviembre 2026 ya está cerrado.", href: "/prevencion/pdtp/p1/cierres", actionLabel: "Ver cierres" }]} canApprove={false} />)
    expect(screen.getByRole("link", { name: "Ver cierres" })).toHaveAttribute("href", "/prevencion/pdtp/p1/cierres")
    expect(screen.queryByText(/Pídeselo/)).toBeNull()
  })
})
