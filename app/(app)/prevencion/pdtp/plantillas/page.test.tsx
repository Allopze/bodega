// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import PdtpTemplatesPage from "./page"

vi.mock("next/navigation", () => ({ redirect: vi.fn() }))
vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ breadcrumb }: { breadcrumb?: React.ReactNode }) => <header>{breadcrumb}</header>,
  Breadcrumbs: ({ items }: { items: { label: string }[] }) => <nav>{items.map((item) => item.label).join(" / ")}</nav>,
}))
vi.mock("@/lib/auth/can", () => ({ requireAuth: vi.fn().mockResolvedValue({}), can: () => true }))
vi.mock("@/lib/services/prevention-pdtp", () => ({ listPdtpTemplatesWithVersions: vi.fn().mockResolvedValue([]) }))
vi.mock("@/lib/services/pdtp/operational-years", () => ({ getPdtpOperationalYears: vi.fn().mockResolvedValue({ primary: 2026 }) }))
vi.mock("../pdtp-year-program", () => ({ readPdtpYearProgramState: vi.fn().mockResolvedValue({ state: "ninguno" }) }))

afterEach(() => cleanup())

describe("Plantillas", () => {
  it("las migas pasan por Prevención", async () => {
    render(await PdtpTemplatesPage())
    expect(screen.getByRole("navigation")).toHaveTextContent("Inicio / Prevención / Programa de trabajo / Plantillas")
  })
})
