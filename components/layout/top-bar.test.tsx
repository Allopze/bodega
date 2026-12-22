// @vitest-environment jsdom

import { fireEvent, render, screen, within } from "@testing-library/react"
import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"
import { readFileSync } from "node:fs"
import { consumePendingOpen, OPEN_COMMAND_PALETTE_EVENT } from "./command-palette-events"
import { Breadcrumbs } from "@/components/ui/page-header"
import { PAGE_GUTTER_X, PAGE_WIDE_MAX, PageContainer } from "@/components/ui/page-container"
import { ShellHeaderProvider, useShellHeader, useWorksiteFilterPresence } from "./header-context"
import { hidesShellSearch, TopBar } from "./top-bar"

let pathname = "/dashboard"
let search = ""

vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(search),
}))

vi.mock("next-auth/react", () => ({
  signOut: vi.fn(),
  // `useSignOut` confirma contra el servidor que la sesión murió antes de salir.
  getSession: vi.fn(async () => null),
}))

vi.mock("./notification-bell", () => ({
  NotificationBell: () => <div aria-label="Notificaciones" />,
}))
// El lanzador pide sus recientes con react-query; aquí sólo importa que exista.
vi.mock("./app-launcher", () => ({
  AppLauncher: () => <button type="button" aria-label="Apps" />,
}))

function makeSession(permissions: string[] = []): Session {
  return {
    expires: "2026-12-31T00:00:00.000Z",
    user: {
      id: "user-1",
      name: "Admin Chome",
      email: "admin@chome.cl",
      roles: ["administrador"],
      permissions,
      worksiteIds: [],
      primaryWorksiteId: null,
      avatarColor: null,
      isActive: true,
      isGlobal: true,
    },
  }
}

describe("TopBar", () => {
  afterEach(() => {
    pathname = "/dashboard"
    search = ""
  })

  // TRV-04: el input sólo se ofrece donde algo lo consume. Inicio ya no tiene
  // ninguna lista (la cola vive en /pendientes), así que ninguna vista lo lleva.
  it("Inicio: oculta el filtro de la shell en todas las vistas", async () => {
    for (const vista of ["resumen", "finanzas", "adquisiciones"]) {
      search = `vista=${vista}`
      const view = render(
        <ShellHeaderProvider>
          <TopBar session={makeSession()} onMenuToggle={vi.fn()} />
        </ShellHeaderProvider>,
      )
      expect(screen.queryByRole("searchbox", { name: "Filtrar en esta página" }), vista).not.toBeInTheDocument()
      view.unmount()
    }
  })

  // Revisión de admin 2026-12-19: las pantallas de ajustes no tienen lista que filtrar.
  it("oculta el filtro en los ajustes de administración y lo deja en sus listas", () => {
    for (const ruta of ["/admin/parametros", "/admin/parametros/compras", "/admin/parametros-operativos", "/admin/configuracion", "/admin/lector-letra"]) {
      expect(hidesShellSearch(ruta), ruta).toBe(true)
    }
    for (const ruta of ["/admin/usuarios", "/admin/modulos", "/admin/parametrosx"]) {
      expect(hidesShellSearch(ruta), ruta).toBe(false)
    }
  })

  it("does not group dropdown menu items in an anonymous fragment", () => {
    const source = readFileSync("components/layout/sidebar-user-profile.tsx", "utf8")

    expect(source).not.toMatch(/session\.user\.permissions\?\.[\s\S]*?&&\s*\(\s*<>/)
  })

  it("keeps the generic header search on Documentación because its loaded list consumes the shared query", async () => {
    pathname = "/prevencion/documentacion"

    render(
      <ShellHeaderProvider>
        <TopBar session={makeSession()} onMenuToggle={vi.fn()} />
      </ShellHeaderProvider>,
    )

    expect(await screen.findByRole("searchbox", { name: "Filtrar en esta página" })).toBeInTheDocument()
  })

  // Panel de mantención a ~1920 px (2026-11-30): la ruta y el título empezaban 8 px CSS
  // antes que pestañas y filtros porque la barra usaba `md:px-6` y el contenedor `md:px-8`.
  // El borde izquierdo (y el derecho, el de las acciones) sale de la misma columna: mismo
  // gutter y mismo tope centrado que `PageContainer` en su variante por defecto.
  describe("alineación con la columna de contenido", () => {
    it("usa el mismo gutter y el mismo tope centrado que PageContainer `wide`", () => {
      const view = render(
        <ShellHeaderProvider>
          <TopBar session={makeSession()} onMenuToggle={vi.fn()} />
        </ShellHeaderProvider>,
      )
      const barra = view.container.querySelector("header")!.classList
      const contenedor = render(<PageContainer>contenido</PageContainer>).container.firstElementChild!.classList

      for (const clase of [...PAGE_GUTTER_X.split(" "), ...PAGE_WIDE_MAX.split(" "), "mx-auto"]) {
        expect(barra.contains(clase), `la barra no trae ${clase}`).toBe(true)
        expect(contenedor.contains(clase), `el contenedor no trae ${clase}`).toBe(true)
      }
      // El gutter suelto que la desalineaba no puede volver.
      expect([...barra].filter((clase) => /^(?:[a-z0-9]+:)?px-\d+$/.test(clase)).sort())
        .toEqual(PAGE_GUTTER_X.split(" ").sort())
    })
  })

  describe("botón «Ir a…» (paleta de comandos)", () => {
    function renderTopBar() {
      return render(
        <ShellHeaderProvider>
          <TopBar session={makeSession()} onMenuToggle={vi.fn()} />
        </ShellHeaderProvider>,
      )
    }
    afterEach(() => { consumePendingOpen() })

    it("es un botón visible con nombre accesible, atajo anunciado y la pista «Ctrl K»", () => {
      renderTopBar()
      const boton = screen.getByRole("button", { name: "Ir a…" })
      expect(boton.getAttribute("aria-keyshortcuts")).toBe("Control+K Meta+K")
      expect(boton.getAttribute("title")).toBe("Ir a una página o a un folio (atajo: Ctrl K)")
      expect(within(boton).getByText("Ctrl K")).toBeInTheDocument()
      // En el teléfono es sólo el ícono (44 px de blanco de toque): el rótulo queda para el lector de pantalla.
      expect(boton.className).toContain("min-h-[44px]")
      expect(within(boton).getByText("Ir a…").className).toContain("sr-only")
    })

    it("no se confunde con el filtro de la página: otro rótulo, otro control", async () => {
      pathname = "/prevencion/documentacion"
      renderTopBar()
      const filtro = await screen.findByRole("searchbox", { name: "Filtrar en esta página" })
      const boton = screen.getByRole("button", { name: "Ir a…" })
      expect(boton).not.toBe(filtro)
      expect(boton.getAttribute("aria-label")).not.toBe(filtro.getAttribute("aria-label"))
      expect(screen.queryByRole("button", { name: /Filtrar/ })).not.toBeInTheDocument()
    })

    it("está también donde la shell no ofrece filtro (Inicio, el resolvedor de folios)", () => {
      for (const ruta of ["/dashboard", "/mantencion/ir"]) {
        pathname = ruta
        const view = renderTopBar()
        expect(screen.queryByRole("searchbox", { name: "Filtrar en esta página" }), ruta).not.toBeInTheDocument()
        expect(screen.getByRole("button", { name: "Ir a…" }), ruta).toBeInTheDocument()
        view.unmount()
      }
    })

    it("al pulsarlo dispara el evento que abre la paleta", () => {
      const alAbrir = vi.fn()
      window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, alAbrir)
      try {
        renderTopBar()
        fireEvent.click(screen.getByRole("button", { name: "Ir a…" }))
        expect(alAbrir).toHaveBeenCalledTimes(1)
      } finally {
        window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, alAbrir)
      }
    })

    it("si la paleta aún no cargó (React.lazy), la petición queda anotada para cuando monte", () => {
      renderTopBar()
      fireEvent.click(screen.getByRole("button", { name: "Ir a…" }))
      expect(consumePendingOpen()).toBe(true)
      expect(consumePendingOpen()).toBe(false)
    })
  })

  describe("migas de la página (UI-TRV-16)", () => {
    // Fija el encabezado de la shell como lo hace un `PageHeader`.
    function Page({ breadcrumb }: { breadcrumb: React.ReactNode }) {
      const { setHeader } = useShellHeader()
      React.useEffect(() => {
        setHeader({ title: "Órdenes de trabajo", breadcrumb })
        return () => setHeader({})
      }, [breadcrumb, setHeader])
      return null
    }

    it("se recortan con elipsis por tramo: el bloque es `min-w-0` y no fija un tope de ancho", () => {
      const migas = (
        <Breadcrumbs items={[
          { label: "Control operacional" },
          { label: "Mantención" },
          { label: "Órdenes de trabajo con un nombre muy largo para la barra superior" },
        ]} />
      )
      render(
        <ShellHeaderProvider>
          <TopBar session={makeSession()} onMenuToggle={vi.fn()} />
          <Page breadcrumb={migas} />
        </ShellHeaderProvider>,
      )
      const nav = screen.getByRole("navigation", { name: "Navegación estructural" })
      const bloque = nav.parentElement!
      expect(bloque).toHaveClass("min-w-0")
      // Sin tope fijo ni `shrink-0`: con ellos el bloque no encogería y la elipsis nunca se dibujaría.
      expect(bloque).not.toHaveClass("max-w-[40%]")
      expect(bloque).not.toHaveClass("shrink-0")
      // Cada tramo (enlace o texto) trae su recorte; el «/» separador no encoge.
      expect(bloque.className).toContain("[&_span]:truncate")
      expect(bloque.className).toContain("[&_a]:truncate")
      expect(bloque.className).toContain("[&_[aria-hidden]]:shrink-0")
      // El contenedor ya no recorta por sí solo: con hijos en línea esa elipsis no se dibujaba.
      expect(bloque).not.toHaveClass("truncate")
    })
  })

  // F136: a 1024 px los botones, el buscador y «Tu faena» le dejan al título 128–175 px y se cortaba con «…».
  it("el título usa hasta dos líneas por debajo de 1280 px y una sola desde ahí", () => {
    function Page() {
      const { setHeader } = useShellHeader()
      React.useEffect(() => { setHeader({ title: "Actividades del programa preventivo" }) }, [setHeader])
      return null
    }
    render(<ShellHeaderProvider><TopBar session={makeSession()} onMenuToggle={vi.fn()} /><Page /></ShellHeaderProvider>)
    const titulo = screen.getByTitle("Actividades del programa preventivo")
    expect(titulo).toHaveClass("max-xl:line-clamp-2", "xl:truncate")
    // `truncate` a secas fija una línea en todos los anchos.
    expect(titulo).not.toHaveClass("truncate")
  })

  describe("chip de la faena de sesión", () => {
    function FaenaFilter({ active = true }: { active?: boolean }) {
      useWorksiteFilterPresence(active)
      return null
    }

    function Shell({ children }: { children?: React.ReactNode }) {
      return (
        <ShellHeaderProvider>
          <TopBar session={makeSession()} onMenuToggle={vi.fn()} worksiteName="Oficina Central" />
          {children}
        </ShellHeaderProvider>
      )
    }

    it("se muestra en una vista sin selector de faena", () => {
      render(<Shell />)
      expect(screen.getByText("Oficina Central")).toBeInTheDocument()
    })

    // Al lado de un filtro en Masisa, "Tu faena: Oficina Central" se leía
    // como "la pantalla no cambió".
    it("se oculta mientras la vista tiene un selector de faena y vuelve al quitarlo", () => {
      const view = render(<Shell><FaenaFilter /></Shell>)
      expect(screen.queryByText("Oficina Central")).not.toBeInTheDocument()

      view.rerender(<Shell />)
      expect(screen.getByText("Oficina Central")).toBeInTheDocument()
    })

    it("no se oculta cuando el filtro declara que no muestra el selector", () => {
      render(<Shell><FaenaFilter active={false} /></Shell>)
      expect(screen.getByText("Oficina Central")).toBeInTheDocument()
    })

    it("sigue oculto mientras quede al menos un selector montado", () => {
      const view = render(<Shell><FaenaFilter /><FaenaFilter /></Shell>)
      view.rerender(<Shell><FaenaFilter /></Shell>)
      expect(screen.queryByText("Oficina Central")).not.toBeInTheDocument()
    })
  })
})
