// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, within } from "@testing-library/react"
import { ShellHeaderProvider } from "@/components/layout/header-context"
import { ConstanciasWorkbench } from "./constancias-workbench"

vi.mock("../pdtp/pdtp-execution-form", () => ({
  PdtpExecutionForm: (props: { activityN: number; defaultMonth: number; defaultWeek?: number }) => <button>Registrar {props.activityN} mes {props.defaultMonth} semana {props.defaultWeek}</button>,
}))
vi.mock("../pdtp/pdtp-deviation-form", () => ({ PdtpDeviationForm: (props: { activityN: number }) => <button>Declarar desvío {props.activityN}</button> }))

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }))

afterEach(cleanup)

const debt = (n: number, worksiteId: string, extra: Record<string, unknown> = {}) => ({
  activityId: `act-${n}`, n, activityName: `Actividad número ${n}`, evidenceRequirement: null, manualEvidencePolicy: "file_required",
  responsibleDisplay: "PRF", worksiteId, worksiteName: worksiteId, programYear: 2026, effectiveFrom: null,
  dueMonth: 2, dueWeek: 2, status: "overdue" as const, overdueMonths: 2, inReviewMonths: [] as number[], rejected: [] as Array<{ month: number; reason: string | null }>, ...extra,
})

const mount = (debts: ReturnType<typeof debt>[], props: Partial<React.ComponentProps<typeof ConstanciasWorkbench>> = {}) => render(
  <ConstanciasWorkbench
    worksites={[{ id: "ws-1", name: "Uno", code: "U" }, { id: "ws-2", name: "Dos", code: "D" }]}
    view={{ programId: "p", programYear: 2026, effectiveFrom: null, closingYear: null, debts }}
    initialWorksiteId="all"
    canExecute
    {...props}
  />,
  { wrapper: ShellHeaderProvider },
)

describe("ConstanciasWorkbench", () => {
  it("«Registrar» abre en la semana que se debe", () => {
    mount([debt(1, "ws-1")])
    expect(screen.getByRole("button", { name: "Registrar 1 mes 2 semana 2" })).toBeTruthy()
  })

  it("las cifras cuentan sólo la faena elegida", () => {
    mount([debt(1, "ws-1"), debt(2, "ws-2")], { initialWorksiteId: "ws-1" })
    expect(screen.getByRole("button", { name: /Vencidas/ }).textContent).toContain("Vencidas1")
  })

  it("dice cuántos meses faltan y desde cuándo", () => {
    mount([debt(1, "ws-1")])
    expect(screen.getByText("2 meses sin cumplir, desde Feb 2026")).toBeTruthy()
  })

  it("dice qué mes espera aprobación y cuál fue rechazado", () => {
    mount([debt(1, "ws-1", { dueMonth: 3, inReviewMonths: [2], rejected: [{ month: 3, reason: "Foto ilegible" }] })])
    expect(screen.getByText("Feb: enviada, espera aprobación")).toBeTruthy()
    expect(screen.getByText("Mar: rechazada. Motivo: Foto ilegible")).toBeTruthy()
  })

  it("pone primero las que la persona puede registrar", () => {
    mount([debt(1, "ws-1"), debt(2, "ws-1")], { registrableKeys: ["ws-1|act-2"] })
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["Actividad número 2", "Actividad número 1"])
  })

  it("ni registrar ni declarar un desvío se ofrece en una actividad ajena", () => {
    mount([debt(1, "ws-1"), debt(2, "ws-1")], { registrableKeys: ["ws-1|act-2"] })
    expect(screen.getAllByRole("button", { name: /^Registrar/ })).toHaveLength(1)
    expect(screen.getAllByRole("button", { name: /^Declarar desvío/ }).map((button) => button.textContent)).toEqual(["Declarar desvío 2"])
  })

  it("resalta la actividad del enlace y se desplaza hasta ella", () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    window.matchMedia = vi.fn().mockReturnValue({ matches: true }) as never
    mount([debt(1, "ws-1"), debt(2, "ws-1")], { initialActivityId: "act-2" })
    const card = screen.getByRole("heading", { name: "Actividad número 2" }).closest("article")!
    expect(card.getAttribute("aria-current")).toBe("true")
    expect(within(card).getByRole("button", { name: /Registrar 2/ })).toBeTruthy()
    expect(scroll).toHaveBeenCalledWith({ block: "center", behavior: "auto" })
    expect(scroll.mock.contexts[0]).toBe(card)
  })
})
