// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

const replace = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/bodega/guias",
  useSearchParams: () => new URLSearchParams("antiguedad=7-14&faena=w-1"),
}))
// Radix Select no abre en jsdom: un `<select>` nativo con el mismo contrato.
vi.mock("@/components/ui/option-select", () => ({
  OptionSelect: ({ options, value, onValueChange, emptyLabel, ...rest }: { options: Array<{ value: string; label: string }>; value: string; onValueChange: (value: string) => void; emptyLabel: string; "aria-label": string }) => (
    <select aria-label={rest["aria-label"]} value={value} onChange={(event) => onValueChange(event.target.value)}>
      <option value="">{emptyLabel}</option>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  ),
}))

import { GuideFilters } from "./guide-filters"

afterEach(cleanup)

it("elegir un estado suelta la antigüedad, que lo fijaba en «Por confirmar»", () => {
  render(<GuideFilters worksites={[{ id: "w-1", name: "Faena Norte" }]} current={{ estado: "dispatched", faena: "w-1", antiguedad: "7-14" }} />)
  fireEvent.change(screen.getByLabelText("Filtrar por estado"), { target: { value: "received" } })
  const url = new URL(replace.mock.calls.at(-1)![0], "http://x")
  expect(Object.fromEntries(url.searchParams)).toEqual({ faena: "w-1", estado: "received" })
})
