// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("./actions", () => ({ savePreventionProfileAction: vi.fn() }))

import { DepartmentProfileForm, type DepartmentProfileValues } from "./department-profile-form"

const profile: DepartmentProfileValues = {
  adminOrganization: null,
  additionalContributionRate: "",
  legalRepresentativeName: "",
  legalRepresentativeRut: "",
  headcountDeclared: null,
  preventionPhone: "",
}
const organizations = [{ value: "achs", label: "ACHS" }, { value: "ist", label: "IST" }]

afterEach(cleanup)

// Regresión: la opción «Sin declarar» iba como { value: "" } y Radix rechaza un
// <SelectItem value="">, lo que tiraba la página entera a «Algo salió mal».
describe("DepartmentProfileForm: organismo administrador", () => {
  it("se rinde sin organismo declarado y envía la cadena vacía", () => {
    const { container } = render(<DepartmentProfileForm profile={profile} organizations={organizations} canEdit />)
    expect(screen.getByText("Organismo administrador")).toBeTruthy()
    const hidden = container.querySelector<HTMLInputElement>('input[type="hidden"][name="adminOrganization"]')
    expect(hidden?.value).toBe("")
  })

  it("se rinde con un organismo ya declarado", () => {
    const { container } = render(<DepartmentProfileForm profile={{ ...profile, adminOrganization: "ist" }} organizations={organizations} canEdit />)
    const hidden = container.querySelector<HTMLInputElement>('input[type="hidden"][name="adminOrganization"]')
    expect(hidden?.value).toBe("ist")
  })
})
