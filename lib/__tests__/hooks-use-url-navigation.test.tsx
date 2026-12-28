// @vitest-environment jsdom

import * as React from "react"
import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { followLink, gesture, pageArrives, requests, SlowRouter } from "@/lib/testing/slow-router"

vi.mock("next/navigation", async () => (await import("@/lib/testing/slow-router")).slowNavigation)

import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { useUrlNavigation } from "@/lib/hooks/use-url-navigation"

/** Cada control tiene su propio gancho, como en las pantallas: ninguno sabe del otro. */
function Filter({ param, value }: { param: string; value: string | null }) {
  const { setFilter } = useUrlFilters()
  return <button type="button" onClick={() => setFilter(param, value)}>{`${param} ${value ?? "quitar"}`}</button>
}

function Visible() {
  return <output>{useUrlFilters().searchParams.toString()}</output>
}

const press = (name: string) => gesture(() => fireEvent.click(screen.getByRole("button", { name })))
const asked = () => requests.at(-1)?.href

describe("un filtro elegido mientras carga el anterior", () => {
  it("conserva los dos, aunque sean controles distintos y la dirección todavía muestre la vieja", async () => {
    render(<SlowRouter initial="page=3"><Filter param="faena" value="ws-1" /><Filter param="estado" value="abierta" /><Visible /></SlowRouter>)
    await press("faena ws-1")
    expect(screen.getByRole("status")).toHaveTextContent("page=3")
    await press("estado abierta")
    expect(requests.map((request) => request.href)).toEqual(["/lista?faena=ws-1", "/lista?faena=ws-1&estado=abierta"])
    await pageArrives()
    expect(screen.getByRole("status")).toHaveTextContent("faena=ws-1&estado=abierta")
  })

  it("quitar uno que todavía no llega lo quita", async () => {
    render(<SlowRouter><Filter param="faena" value="ws-1" /><Filter param="estado" value="abierta" /><Filter param="faena" value={null} /></SlowRouter>)
    await press("faena ws-1")
    await press("estado abierta")
    await press("faena quitar")
    expect(asked()).toBe("/lista?estado=abierta")
  })

  it("cuando llega, el siguiente cambio parte de lo que se ve", async () => {
    render(<SlowRouter><Filter param="faena" value="ws-1" /><Filter param="estado" value="abierta" /></SlowRouter>)
    await press("faena ws-1")
    await pageArrives()
    await followLink("/lista?orden=fecha")
    await pageArrives()
    await press("estado abierta")
    expect(asked()).toBe("/lista?orden=fecha&estado=abierta")
  })

  it("si un enlace reemplaza a la que venía, el filtro descartado no vuelve con el próximo cambio", async () => {
    render(<SlowRouter><Filter param="faena" value="ws-1" /><Filter param="estado" value="abierta" /></SlowRouter>)
    await press("faena ws-1")
    await followLink("/lista?orden=fecha")
    await pageArrives()
    await press("estado abierta")
    expect(asked()).toBe("/lista?orden=fecha&estado=abierta")
  })

  it("lo que se elige apenas se ve la página tampoco se pierde", async () => {
    function Bar() {
      const { searchParams, setFilter } = useUrlFilters()
      return <button type="button" onClick={() => setFilter(searchParams.has("faena") ? "estado" : "faena", "1")}>elegir</button>
    }
    /** Pulsa en cuanto llega la faena. Va antes que la barra: sus efectos corren primero. */
    function Eager() {
      const arrived = useUrlFilters().searchParams.has("faena")
      React.useEffect(() => { if (arrived) screen.getByRole("button", { name: "elegir" }).click() }, [arrived])
      return null
    }
    render(<SlowRouter><Eager /><Bar /><Filter param="orden" value="fecha" /></SlowRouter>)
    await press("elegir")
    await pageArrives()
    await press("orden fecha")
    expect(asked()).toBe("/lista?faena=1&estado=1&orden=fecha")
  })

  describe("pedido desde algo que ya se cerró («Más filtros», un menú)", () => {
    function Sheet() {
      const [open, setOpen] = React.useState(true)
      return open ? <><Filter param="bajas" value="1" /><button type="button" onClick={() => setOpen(false)}>Listo</button></> : null
    }

    it("se conserva mientras carga", async () => {
      render(<SlowRouter><Sheet /><Filter param="faena" value="ws-1" /></SlowRouter>)
      await press("bajas 1")
      await press("Listo")
      await press("faena ws-1")
      expect(asked()).toBe("/lista?bajas=1&faena=ws-1")
    })

    it("no reaparece al volver a la dirección en que se pidió, haya llegado o no", async () => {
      for (const arrives of [true, false]) {
        const { unmount } = render(<SlowRouter><Sheet /><Filter param="estado" value="abierta" /></SlowRouter>)
        await press("bajas 1")
        await press("Listo")
        if (arrives) await pageArrives()
        await followLink("/lista?orden=fecha")
        await pageArrives()
        await followLink("/lista")
        await pageArrives()
        await press("estado abierta")
        expect(asked(), `llegó: ${arrives}`).toBe("/lista?estado=abierta")
        unmount()
      }
    })
  })

  it("al salir de la página con el cambio en curso, tampoco", async () => {
    const first = render(<SlowRouter><Filter param="faena" value="ws-1" /></SlowRouter>)
    await press("faena ws-1")
    first.unmount()
    render(<SlowRouter><Filter param="estado" value="abierta" /></SlowRouter>)
    await press("estado abierta")
    expect(asked()).toBe("/lista?estado=abierta")
  })
})

describe("useUrlNavigation", () => {
  it("navigateScope escribe todo lo que se ve, también lo que la dirección no dice, y respeta lo que pidió otro", async () => {
    function Period({ patch }: { patch: Record<string, string | null> }) {
      const { navigateScope } = useUrlNavigation()
      return <button type="button" onClick={() => navigateScope("/lista", { anio: 2026, mes: 12, faena: null }, patch)}>{JSON.stringify(patch)}</button>
    }
    render(<SlowRouter initial="page=2"><Period patch={{ mes: "11" }} /><Period patch={{ faena: "ws-1" }} /><Period patch={{ mes: null }} /></SlowRouter>)
    await press('{"mes":"11"}')
    expect(asked()).toBe("/lista?anio=2026&mes=11")
    // Desde lo que se ve volvería a diciembre.
    await press('{"faena":"ws-1"}')
    expect(asked()).toBe("/lista?anio=2026&mes=11&faena=ws-1")
    await press('{"mes":null}')
    expect(asked()).toBe("/lista?anio=2026&faena=ws-1")
    await pageArrives()
  })

  it("un filtro no llena el historial; `history: push` es para lo que «Atrás» debe deshacer", async () => {
    function Tab() {
      const { navigate } = useUrlNavigation({ history: "push" })
      return <button type="button" onClick={() => navigate(() => "/lista?tab=b")}>pestaña</button>
    }
    render(<SlowRouter><Filter param="faena" value="ws-1" /><Tab /></SlowRouter>)
    await press("faena ws-1")
    await press("pestaña")
    expect(requests.map((request) => request.mode)).toEqual(["replace", "push"])
    // Mientras la pestaña no llega, el filtro la reemplaza: si no abriera él la entrada, «Atrás» se la saltaría.
    await press("faena ws-1")
    expect(requests.at(-1)).toEqual({ href: "/lista?tab=b&faena=ws-1", mode: "push" })
    await pageArrives()
    await press("faena ws-1")
    expect(requests.at(-1)?.mode).toBe("replace")
  })

  it("`isPending` dura lo que tarda la página", async () => {
    function State() {
      const { isPending, navigate } = useUrlNavigation()
      return <button type="button" aria-busy={isPending} onClick={() => navigate(() => "/lista?a=1")}>ir</button>
    }
    render(<SlowRouter><State /></SlowRouter>)
    await press("ir")
    expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "true")
    await pageArrives()
    expect(screen.getByRole("button")).toHaveAttribute("aria-busy", "false")
  })
})
