// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { WorksiteProfile } from "./worksite-profile"

vi.mock("../actions", () => ({
  designateDelegateAction: vi.fn(),
  endDelegateAction: vi.fn(),
  recordDtRegistrationAction: vi.fn(),
}))

afterEach(cleanup)

const BASE = {
  worksiteId: "ws-1",
  worksiteName: "Faena",
  declaredHeadcount: null,
  prevencionista: null,
  committee: null,
  delegate: null,
  program: null,
}

describe("WorksiteProfile", () => {
  it("conserva la faena al derivar una brecha de comité hacia CPHS", () => {
    render(<WorksiteProfile
      profile={{
        worksiteId: "ws-cphs-b",
        worksiteName: "Faena B",
        headcount: 30,
        declaredHeadcount: null,
        prevencionista: null,
        committee: null,
        delegate: null,
        program: null,
        compliance: {
          required: "cphs",
          compliant: false,
          detail: "La faena requiere Comité Paritario.",
        },
      }}
      eligibleWorkers={[]}
      canManage
    />)

    expect(screen.getByRole("link", { name: "Ir a CPHS" }))
      .toHaveAttribute("href", "/prevencion/cphs?faena=ws-cphs-b")
  })

  it("con dotación de delegado plega el comité con «No corresponde por dotación» (GOB-10)", () => {
    render(<WorksiteProfile
      profile={{ ...BASE, headcount: 17, headcountLoaded: true, compliance: { required: "delegate", compliant: false, detail: "Sin delegado." } }}
      eligibleWorkers={[]}
      canManage
    />)
    const folded = screen.getByText("Comité Paritario").closest("details")
    expect(folded).not.toBeNull()
    expect(screen.getByText(/No corresponde por dotación/)).toBeInTheDocument()
    expect(screen.getByText(/Sin fuero \(Dictamen SUSESO O-01-S-03147-2026\)/)).toBeInTheDocument()
  })

  it("con dotación de comité plega el delegado", () => {
    render(<WorksiteProfile
      profile={{ ...BASE, headcount: 40, headcountLoaded: true, compliance: { required: "cphs", compliant: false, detail: "Sin comité." } }}
      eligibleWorkers={[]}
      canManage
    />)
    expect(screen.getByText("Delegado de Seguridad y Salud").closest("details")).not.toBeNull()
    expect(screen.getByText("Comité Paritario").closest("details")).toBeNull()
  })

  it("con dotación 0 no la trata como cero personas (PRG-25)", () => {
    render(<WorksiteProfile
      profile={{ ...BASE, headcount: 0, headcountLoaded: false, compliance: { required: "none", compliant: true, detail: "No corresponde." } }}
      eligibleWorkers={[]}
      canManage
    />)
    expect(screen.getAllByText(/Dotación no cargada: la regla de CPHS no se puede evaluar/).length).toBeGreaterThan(0)
    expect(screen.queryByText("Al día")).toBeNull()
  })

  it("muestra la línea del Departamento con su experto", () => {
    render(<WorksiteProfile
      profile={{ ...BASE, headcount: 40, headcountLoaded: true, compliance: { required: "cphs", compliant: true, detail: "Comité vigente." } }}
      eligibleWorkers={[]}
      canManage={false}
      department={{ applies: true, expert: { fullName: "Pía Soto", validFrom: "2026-01-01" } }}
    />)
    expect(screen.getByText(/Corresponde · Experto vigente: Pía Soto/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Ver departamento" })).toHaveAttribute("href", "/prevencion/departamento")
  })
})
