// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react"
import type * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { PlanningRow } from "@/lib/services/mantencion/looker/types"

vi.mock("next/navigation", () => ({
  usePathname: () => "/mantencion/panel",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}))

import { LookerNavigationProvider } from "./use-cross-filter"
import { isReviewRow, RemainingBars } from "./remaining-bars"

afterEach(() => cleanup())

function row(overrides: Partial<PlanningRow>): PlanningRow {
  return {
    vehicleId: "v-1", code: "KA-141", plate: "PPPP-11", label: "KA-141 · PPPP-11", typeName: "Camión", worksiteId: "ws-1",
    worksiteName: "Cabrero", unit: "km", scheduleName: "Camiones", intervals: [10_000], frequency: 10_000, lastDate: null,
    programmed: null, real: null, current: 100_000, next: 110_000, delta: null, remaining: 5_000, base: 10_000,
    state: "al_dia", declared: false, estimatedDate: "2026-12-20", estimateNote: null, dailyUsage: 200, milestoneToConfirm: false,
    covered: null, ...overrides,
  } as unknown as PlanningRow
}

describe("RemainingBars · avance hacia la próxima mantención (punto 1)", () => {
  it("marca como lectura por revisar, en texto, lo que falta más que el intervalo completo", () => {
    expect(isReviewRow(row({ remaining: 419_500, base: 10_000 }))).toBe(true)
    expect(isReviewRow(row({ remaining: 5_000, base: 10_000 }))).toBe(false)
    expect(isReviewRow(row({ remaining: 10_000, base: 10_000 }))).toBe(false)
  })

  it("dibuja el texto «Lectura por revisar» bajo el código, y el nombre accesible lo repite", () => {
    render(
      <LookerNavigationProvider>
        <RemainingBars
          rows={[row({ vehicleId: "v-a", code: "KA-141", remaining: 419_500, base: 10_000 }), row({ vehicleId: "v-b", code: "KA-142", remaining: 5_000, base: 10_000 })]}
          unit="km"
          selectedId={null}
          emptyMessage="Sin datos"
        />
      </LookerNavigationProvider>,
    )
    const group = within(screen.getByRole("group", { name: "Avance hacia la próxima mantención por equipo" }))
    const review = group.getByRole("button", { name: /KA-141.*Lectura por revisar/ })
    expect(within(review).getByText("Lectura por revisar")).toBeTruthy()
    expect(group.getByRole("button", { name: /KA-142/ }).textContent).not.toContain("Lectura por revisar")
  })
})
