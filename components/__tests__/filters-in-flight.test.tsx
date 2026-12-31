// @vitest-environment jsdom

/**
 * Los controles que comparten la barra de una lista, con la página anterior todavía cargando. Cada uno conserva lo que acaba de pedir otro:
 * antes lo armaba desde lo que se veía y lo borraba (lo destapó e2e/mantencion-3a-equipos.spec.ts: el buscador quitaba «Con bajas»).
 * El mecanismo se prueba en `lib/__tests__/hooks-use-url-navigation.test.tsx`; aquí, que cada control lo use.
 */
import { fireEvent, render, screen } from "@testing-library/react"
import { beforeAll, describe, expect, it, vi } from "vitest"
import { followLink, gesture, pageArrives, requests, SlowRouter } from "@/lib/testing/slow-router"

vi.mock("next/navigation", async () => (await import("@/lib/testing/slow-router")).slowNavigation)
vi.mock("next/link", async () => ({ default: (await import("@/lib/testing/slow-router")).SlowLink }))

import { DashboardScopeControls } from "@/app/(app)/dashboard/dashboard-scope-controls"
import { PdtpWorksitePicker, PdtpViewToggle, PdtpYearPicker } from "@/app/(app)/prevencion/pdtp/pdtp-sheet-table-ui"
import { ReportsScopeControls } from "@/app/(app)/reportes/reports-scope-controls"
import { DEFAULT_REPORT_PERIOD, REPORT_PERIODS } from "@/app/(app)/reportes/reportes-period"
import { MultiSelectPopover } from "@/components/mantencion/panel/looker/multi-select-popover"
import { ListingViews } from "@/components/ui/listing-views"
import { PeriodControl } from "@/components/ui/period-control"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { StageTabs } from "@/components/ui/stage-tabs"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

// Radix la llama al abrir un selector y jsdom no la tiene.
beforeAll(() => { Element.prototype.scrollIntoView = () => {} })

const asked = () => requests.at(-1)?.href
const click = (role: "button" | "link" | "checkbox", name: string | RegExp) => gesture(() => fireEvent.click(screen.getByRole(role, { name })))
async function choose(select: string, option: string) {
  await gesture(() => fireEvent.click(screen.getByRole("combobox", { name: select })))
  await gesture(() => fireEvent.click(screen.getByRole("option", { name: option })))
}

function Worksite() {
  const { setFilter } = useUrlFilters()
  return <button type="button" onClick={() => setFilter("faena", "ws-1")}>Elegir faena</button>
}

describe("con el filtro anterior todavía cargando", () => {
  it("una pestaña de etapa conserva la faena recién elegida y sigue siendo un enlace", async () => {
    const tabs = [{ value: "abierta", label: "Abiertas" }, { value: "", label: "Todas" }]
    render(<SlowRouter initial="page=2"><Worksite /><StageTabs tabs={tabs} ariaLabel="Estado" /></SlowRouter>)
    await click("button", "Elegir faena")
    expect(screen.getByRole("link", { name: "Abiertas" })).toHaveAttribute("href", "/lista?estado=abierta")
    await click("link", "Abiertas")
    expect(requests.at(-1)).toEqual({ href: "/lista?faena=ws-1&estado=abierta", mode: "push" })
    await pageArrives()
    expect(screen.getByRole("link", { name: "Abiertas" })).toHaveAttribute("aria-current", "page")
  })

  it("una vista de varios parámetros suelta la incompatible, conserva lo pedido y con `replace` no abre historial", async () => {
    const views = [
      { key: "terminar", label: "Por terminar", active: true, params: { ver: "terminar", vacaciones: null } },
      { key: "acumuladas", label: "Acumuladas", active: false, params: { ver: null, vacaciones: "acumuladas" } },
    ]
    render(<SlowRouter initial="ver=terminar&page=2"><Worksite /><ListingViews ariaLabel="Ver" historyMode="replace" views={views} /></SlowRouter>)
    await click("button", "Elegir faena")
    await click("link", "Acumuladas")
    expect(requests.at(-1)).toEqual({ href: "/lista?faena=ws-1&vacaciones=acumuladas", mode: "replace" })
  })

  it("un segmento con `onSelect` también; sin él, sigue su enlace", async () => {
    const items = [{ key: "km", label: "Kilómetros", active: true, href: "/lista?unidad=km" }, { key: "h", label: "Horas", active: false, href: "/lista?unidad=h" }]
    function Unit({ shared }: { shared: boolean }) {
      const { setFilter } = useUrlFilters()
      return <SegmentedControl ariaLabel={shared ? "Unidad" : "Unidad suelta"} items={items} onSelect={shared ? (key) => setFilter("unidad", key) : undefined} />
    }
    const { rerender } = render(<SlowRouter><Worksite /><Unit shared /></SlowRouter>)
    await click("button", "Elegir faena")
    await click("link", "Horas")
    expect(requests.at(-1)).toEqual({ href: "/lista?faena=ws-1&unidad=h", mode: "replace" })
    rerender(<SlowRouter><Worksite /><Unit shared={false} /></SlowRouter>)
    await click("link", "Horas")
    expect(asked()).toBe("/lista?unidad=h")
  })

  it("dos casillas marcadas seguidas quedan las dos, y se ven marcadas desde el clic", async () => {
    const options = [{ value: "a", label: "Cabrero" }, { value: "b", label: "Teno" }]
    function Worksites() {
      const { getFilter, setFilter } = useUrlFilters()
      return <MultiSelectPopover label="Faena" options={options} values={getFilter("faena").split(",").filter(Boolean)} onChange={(next) => setFilter("faena", next.join(","))} />
    }
    render(<SlowRouter><Worksites /></SlowRouter>)
    await click("button", "Faena: Todas")
    await click("checkbox", "Cabrero")
    expect(screen.getByRole("checkbox", { name: "Cabrero" })).toBeChecked()
    await click("checkbox", "Teno")
    expect(asked()).toBe("/lista?faena=a%2Cb")
    expect(screen.getByRole("checkbox", { name: "Cabrero" })).toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Teno" })).toBeChecked()
    // Si otra navegación las reemplaza, vuelve a lo que de verdad filtra.
    await followLink("/lista?faena=b")
    await pageArrives()
    expect(screen.getByRole("checkbox", { name: "Cabrero" })).not.toBeChecked()
    expect(screen.getByRole("checkbox", { name: "Teno" })).toBeChecked()
  })

  it("el período conserva la faena recién elegida", async () => {
    render(<SlowRouter initial="periodo=2026-11"><Worksite /><PeriodControl mode="month" month="2026-11" /></SlowRouter>)
    await click("button", "Elegir faena")
    await click("button", /anterior/i)
    expect(asked()).toBe("/lista?faena=ws-1&periodo=2026-10")
  })

  it("en Inicio y en Reportes la faena se puede elegir mientras carga otro período, y quedan los dos", async () => {
    const worksites = [{ id: "ws-1", name: "Cabrero" }, { id: "ws-2", name: "Teno" }]
    const inicio = render(
      <SlowRouter>
        <DashboardScopeControls scope={{ worksiteId: "all", worksiteName: null, period: "mes", view: "resumen" }} worksites={worksites} allWorksitesLabel="Todas las faenas" />
      </SlowRouter>,
    )
    await click("link", "Trimestre")
    await choose("Faena del tablero", "Cabrero")
    expect(asked()).toBe("/dashboard?faena=ws-1&periodo=trimestre")
    expect(screen.getByRole("combobox")).toBeDisabled()
    inicio.unmount()

    render(<SlowRouter><ReportsScopeControls period={DEFAULT_REPORT_PERIOD} worksiteId={undefined} worksites={worksites} /></SlowRouter>)
    const other = REPORT_PERIODS.find((period) => period.value !== DEFAULT_REPORT_PERIOD)!
    await click("link", other.label)
    await choose("Faena del reporte", "Teno")
    expect(asked()).toBe(`/reportes?periodo=${other.value}&faena=ws-2`)
  })

  it("en el programa preventivo se cambia la faena, la vista y el año sin que uno devuelva al otro", async () => {
    const scope = { sheetCode: "pdtp_general", year: 2027, hrefBase: "/lista" }
    render(
      <SlowRouter initial="anio=2027">
        <PdtpWorksitePicker {...scope} worksites={[{ id: "ws-1", name: "Cabrero" }]} />
        <PdtpViewToggle {...scope} current="semana" />
        <PdtpYearPicker {...scope} current={2027} years={[2026, 2027]} />
      </SlowRouter>,
    )
    await choose("Seleccionar faena", "Cabrero")
    await click("link", "Vista anual")
    const query = new URLSearchParams(asked()?.split("?")[1])
    expect(Object.fromEntries(query)).toMatchObject({ faena: "ws-1", vista: "anual", anio: "2027" })
  })
})
