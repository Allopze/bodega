// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/mantencion/panel",
  useSearchParams: () => new URLSearchParams(),
}))

import { mechanicAction } from "@/lib/services/mantencion/looker/filter-hrefs"
import { CrossFilterBars } from "./cross-filter-bars"

afterEach(cleanup)

const bars = (items: Parameters<typeof CrossFilterBars>[0]["items"]) =>
  render(
    <CrossFilterBars
      ariaLabel="% de cumplimiento por faena y mecánico"
      items={items}
      unit="%"
      mode="percent"
      actionFor={(item) => mechanicAction("ws-1", item.sublabel ?? item.label, false)}
    />,
  )

describe("CrossFilterBars · etiqueta de dos líneas", () => {
  it("pone la faena y el mecánico en líneas propias, sin perder el nombre accesible ni el title", () => {
    bars([{ key: "ws-1|pedro", label: "Santa Fe", sublabel: "PEDRO SOTO RAMIREZ", value: 86, detail: "2 pautas" }])
    const button = screen.getByRole("button", { name: "Santa Fe · PEDRO SOTO RAMIREZ: 86%" })
    expect(button.getAttribute("title")).toBe("Santa Fe · PEDRO SOTO RAMIREZ · 2 pautas")
    expect(screen.getByText("Santa Fe")).not.toBe(screen.getByText("PEDRO SOTO RAMIREZ"))
    expect(screen.getByText("Santa Fe").parentElement).toBe(screen.getByText("PEDRO SOTO RAMIREZ").parentElement)
  })

  it("una etiqueta sin segunda línea queda como estaba", () => {
    bars([{ key: "2026-10", label: "oct 2026", value: 40 }])
    const button = screen.getByRole("button", { name: "oct 2026: 40%" })
    expect(button.getAttribute("title")).toBe("oct 2026")
    expect(screen.queryAllByText(/·/)).toHaveLength(0)
  })
})

describe("CrossFilterBars · texto propio de la cifra", () => {
  const items = [
    { key: "v-1", label: "KA-135", value: -14_394, tone: "danger" as const },
    { key: "v-2", label: "KA-136", value: -300, tone: "ok" as const },
    { key: "v-3", label: "KA-137", value: 360, tone: "ok" as const },
  ]
  const text = (item: { value: number; tone?: string }) =>
    item.tone === "ok" && Math.abs(item.value) < 400 && item.value < 0 ? "A tiempo"
      : item.value < 0 ? `${Math.abs(item.value)} km tarde` : `${item.value} km antes`

  it("`format` reemplaza la cifra visible y el nombre accesible, en modo delta", () => {
    render(
      <CrossFilterBars
        ariaLabel="¿Se hizo a tiempo la última mantención?"
        items={items}
        mode="delta"
        format={text}
        actionFor={(item) => ({ values: { x_equipo: item.key }, active: false })}
      />,
    )
    expect(screen.getByRole("button", { name: "KA-135: 14394 km tarde" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "KA-136: A tiempo" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "KA-137: 360 km antes" })).toBeTruthy()
    expect(screen.getByText("A tiempo")).toBeTruthy()
  })

  it("sin `format` sigue mostrando el número con su unidad", () => {
    render(
      <CrossFilterBars
        ariaLabel="Delta"
        items={[items[0]!]}
        unit=" km"
        mode="delta"
        actionFor={(item) => ({ values: { x_equipo: item.key }, active: false })}
      />,
    )
    expect(screen.getByRole("button", { name: "KA-135: -14.394 km" })).toBeTruthy()
  })
})

describe("CrossFilterBars · muestra de cada porcentaje (UI-PAN-15)", () => {
  it("el % va con su número de pautas: «62% · 40 pautas»", () => {
    render(
      <CrossFilterBars
        ariaLabel="cumplimiento"
        items={[{ key: "a", label: "Faena A", sublabel: "Ana", value: 62, n: 40 }]}
        unit="%"
        mode="percent"
        max={100}
        actionFor={(item) => mechanicAction("ws-1", item.sublabel ?? item.label, false)}
      />,
    )
    expect(screen.getByRole("button", { name: "Faena A · Ana: 62% · 40 pautas" })).toBeTruthy()
  })

  it("bajo la muestra mínima dice «Pocas pautas» y la fila va al final, aunque su % sea el menor", () => {
    render(
      <CrossFilterBars
        ariaLabel="cumplimiento"
        items={[
          { key: "x", label: "Faena X", value: 0, n: 1 },
          { key: "y", label: "Faena Y", value: 90, n: 40 },
        ]}
        unit="%"
        mode="percent"
        max={100}
        minN={3}
        actionFor={(item) => mechanicAction("ws-1", item.label, false)}
      />,
    )
    const names = screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))
    expect(names).toEqual(["Faena Y: 90% · 40 pautas", "Faena X: Pocas pautas · 1 pauta"])
  })
})

describe("CrossFilterBars · filas de una línea", () => {
  const items = [
    { key: "v-1", label: "KA-1", value: -2_000, tone: "warn" as const },
    { key: "v-2", label: "KA-2", value: 0, tone: "muted" as const, noData: true },
  ]
  const text = (item: { noData?: boolean }) => (item.noData ? "Sin dato" : "2.000 km tarde")
  const delta = () => render(
    <CrossFilterBars ariaLabel="delta" items={items} mode="delta" format={text} actionFor={(item) => ({ values: { x_equipo: item.key }, active: false })} />,
  )

  it("rótulo, pista y cifra en una fila de altura mínima fija, con la pista acotada y el grupo sin corrimiento", () => {
    delta()
    const group = screen.getByRole("group", { name: "delta" })
    expect(group.className).toContain("-mx-1")
    for (const button of screen.getAllByRole("button")) {
      expect(button.className).toContain("min-h-11")
      expect(button.className).toContain("sm:min-h-8")
      expect(button.children).toHaveLength(3)
      expect(button.children[1]!.className).toContain("max-w-md")
    }
  })

  it("«algo tarde» se rellena con el naranja de alerta y su borde; la cifra, con la tinta de advertencia", () => {
    delta()
    const bar = screen.getByRole("button", { name: "KA-1: 2.000 km tarde" }).querySelector("[style*='mant-orange']") as HTMLElement
    expect(bar.style.background).toBe("var(--mant-orange)")
    expect(bar.style.border).toContain("var(--mant-orange-edge)")
    expect(screen.getByText("2.000 km tarde").className).toContain("text-[var(--color-warning-ink)]")
  })

  it("una fila sin dato conserva su sitio con la cifra atenuada y sin barra", () => {
    delta()
    const button = screen.getByRole("button", { name: "KA-2: Sin dato" })
    expect(button.querySelector("[style]")).toBeNull()
    expect(screen.getByText("Sin dato").className).toContain("text-[var(--color-text-muted)]")
  })

  it("la nota de un límite dice cómo se ordenan las filas", () => {
    render(
      <CrossFilterBars
        ariaLabel="equipos"
        items={Array.from({ length: 4 }, (_, i) => ({ key: `e${i}`, label: `E${i}`, value: i }))}
        limit={2}
        limitNote="mismo orden que Faltantes"
        actionFor={(item) => ({ values: { x_equipo: item.key }, active: false })}
      />,
    )
    expect(screen.getByText("2 de 4; mismo orden que Faltantes.")).toBeTruthy()
  })
})

describe("CrossFilterBars · los más críticos con «Ver todos» (UI-PAN-44)", () => {
  it("con `limit` dibuja sólo esas filas, dice cuántas hay y enlaza la tabla completa", () => {
    const items = Array.from({ length: 20 }, (_, i) => ({ key: `e${i}`, label: `E${i}`, value: 20 - i }))
    render(
      <CrossFilterBars
        ariaLabel="equipos"
        items={items}
        mode="rank"
        limit={15}
        viewAllHref="#planificacion-detalle"
        actionFor={(item) => mechanicAction("ws-1", item.label, false)}
      />,
    )
    expect(screen.getAllByRole("button")).toHaveLength(15)
    expect(screen.getByText("15 de 20; ordena por magnitud.")).toBeTruthy()
    expect(screen.getByRole("link", { name: "Ver todos" }).getAttribute("href")).toBe("#planificacion-detalle")
  })
})
