// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { SheetForm } from "./sheet-form"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin/pdtp-catalogos",
}))
vi.mock("./actions", () => ({ savePdtpSheetAction: vi.fn(async () => ({ ok: false, message: "" })) }))

afterEach(() => cleanup())

describe("SheetForm", () => {
  it("no ofrece como destino un programa que ya no admite cambios", () => {
    render(
      <SheetForm
        open
        onClose={() => {}}
        editSheet={null}
        roleOptions={[]}
        programs={[
          { id: "a", year: 2026, version: 1, status: "active", title: "Programa vigente", editable: false },
          { id: "b", year: 2027, version: 1, status: "draft", title: "Programa borrador", editable: true },
        ]}
      />,
    )
    fireEvent.click(screen.getByRole("combobox", { name: /Programa/ }))
    expect(screen.getAllByText(/Programa borrador/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Programa vigente/)).toBeNull()
  })
})
