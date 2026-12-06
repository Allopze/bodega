// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { SummaryBar, type SummaryLinkProps, type SummaryStat } from "./summary-bar"
import { BOARD_SECONDARY_INLINE_MAX } from "./summary-bar-compact-strip"

describe("SummaryBar", () => {
  it("con `renderLink`, cada cifra con `href` navega con el enlace que le pasan", () => {
    const renderLink = vi.fn(({ href, className, children, ...rest }: SummaryLinkProps) => (
      <a href={href} className={className} data-testid="propio" {...rest}>{children}</a>
    ))
    render(<SummaryBar renderLink={renderLink} stats={[
      { key: "a", label: "En revisión", value: 2, href: "/x?estado=en_revision" },
      { key: "b", label: "Sin enlace", value: 0 },
    ]} />)
    const link = screen.getByRole("link", { name: /^En revisión/ })
    expect(link).toHaveAttribute("href", "/x?estado=en_revision")
    expect(link).toHaveAttribute("data-testid", "propio")
    expect(link).toHaveAttribute("data-pressable")
    expect(renderLink).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("link", { name: /^Sin enlace/ })).toBeNull()
    expect(screen.getByText("Sin enlace")).toBeInTheDocument()
  })

  it("sin `renderLink` sigue usando el enlace de Next", () => {
    render(<SummaryBar stats={[{ key: "a", label: "Vencidas", value: 3, href: "/y" }]} />)
    expect(screen.getByRole("link", { name: /^Vencidas/ })).toHaveAttribute("href", "/y")
  })

  it("el rótulo de la cifra parte en hasta dos líneas en vez de recortarse con «…» (390 px, A6: no se abrevia)", () => {
    render(<SummaryBar stats={[{ key: "a", label: "Importantes e Intolerables", value: 42 }]} />)
    const label = screen.getByText("Importantes e Intolerables")
    expect(label).toHaveClass("line-clamp-2")
    expect(label).not.toHaveClass("truncate")
  })

  it("un valor de texto va en la sans del cuerpo: sin mono ni tabular-nums", () => {
    render(<SummaryBar stats={[{ key: "a", label: "Avance del plan", value: "Aún sin actividades", valueKind: "text", tone: "signal" }, { key: "b", label: "Otra", value: 7 }]} />)
    const text = screen.getByText("Aún sin actividades")
    // Mismo tratamiento que `KpiCard valueKind="text"`: sans, 500, muted.
    expect(text).toHaveClass("text-base", "font-medium", "text-[var(--color-text-muted)]")
    expect(text).not.toHaveClass("font-mono")
    expect(text).not.toHaveClass("tabular-nums")
    expect(screen.getByText("7")).toHaveClass("font-mono")
  })

  it("un valor numérico se formatea es-CL con separador de miles, también en la variante compacta", () => {
    const stats = [
      { key: "a", label: "Ejecutadas", value: 2246 },
      { key: "b", label: "Planificadas", value: 12 },
    ]
    const { unmount } = render(<SummaryBar stats={stats} />)
    expect(screen.getByText("2.246")).toHaveClass("font-mono", "tabular-nums")
    expect(screen.queryByText("2246")).toBeNull()
    expect(screen.getByText("12")).toBeInTheDocument()
    unmount()

    render(<SummaryBar compact stats={stats} />)
    expect(screen.getByText("2.246")).toBeInTheDocument()
    expect(screen.queryByText("2246")).toBeNull()
  })

  it("un valor ya formateado (string) se pinta tal cual", () => {
    render(<SummaryBar stats={[{ key: "a", label: "Gasto", value: "$1.171.436" }]} />)
    expect(screen.getByText("$1.171.436")).toBeInTheDocument()
  })

  describe("tira de tablero (`board`)", () => {
    const stats = [
      { key: "a", label: "Vencidas", value: 3, tone: "danger" as const, secondary: "superaron la próxima", href: "/x?estado=vencida" },
      { key: "b", label: "Al día", value: 0, secondary: "con margen" },
    ]

    it("las cifras van en sans semibold tabular-nums con `numerals=\"sans\"`, y en mono si no se pide", () => {
      const { unmount } = render(<SummaryBar board numerals="sans" stats={[{ key: "a", label: "Km", value: 12345 }]} />)
      expect(screen.getByText("12.345")).toHaveClass("font-sans", "font-semibold", "tabular-nums")
      expect(screen.getByText("12.345")).not.toHaveClass("font-mono")
      unmount()
      render(<SummaryBar board stats={[{ key: "a", label: "Km", value: 12345 }]} />)
      expect(screen.getByText("12.345")).toHaveClass("font-mono", "font-semibold", "tabular-nums")
    })

    it("con `renderLink` la cifra navega con ese enlace, que sabe cuál es y marca la vigente con `aria-current` y «filtrando»", () => {
      const renderLink = vi.fn(({ href, className, children, ...rest }: SummaryLinkProps, stat: SummaryStat) => (
        <a href={href} className={className} aria-current={stat.key === "a" ? "true" : undefined} data-testid="propio" {...rest}>{children}</a>
      ))
      render(<SummaryBar board numerals="sans" renderLink={renderLink} stats={[{ ...stats[0]!, hint: "filtrando" }, stats[1]!]} />)
      const link = screen.getByRole("link", { name: /^Vencidas/ })
      expect(link).toHaveAttribute("href", "/x?estado=vencida")
      expect(link).toHaveAttribute("data-testid", "propio")
      expect(link).toHaveAttribute("data-pressable")
      expect(link).toHaveAttribute("aria-current", "true")
      expect(link).toHaveTextContent("filtrando")
      // Objetivo táctil de 44 px en móvil y 32 desde `sm`.
      expect(link).toHaveClass("min-h-11", "sm:min-h-8")
      expect(renderLink).toHaveBeenCalledTimes(1)
      expect(renderLink.mock.calls[0]![1]).toMatchObject({ key: "a" })
      expect(screen.getAllByRole("link")).toHaveLength(1)
    })

    it("sin `renderLink` usa el enlace de Next", () => {
      render(<SummaryBar board stats={stats} />)
      expect(screen.getByRole("link", { name: /^Vencidas/ })).toHaveAttribute("href", "/x?estado=vencida")
    })

    it("conserva el tono en la cifra y la variación (`hint`), y un cero queda atenuado", () => {
      render(<SummaryBar board numerals="sans" stats={[{ ...stats[0]!, hint: "+5 % vs. período anterior" }, stats[1]!]} />)
      expect(screen.getByText("3")).toHaveClass("text-[var(--color-danger-ink)]")
      expect(screen.getByText("+5 % vs. período anterior")).toHaveClass("text-[var(--color-danger-ink)]")
      expect(screen.getByText("0")).toHaveClass("text-[var(--color-text-faint)]")
    })

    it("un valor-frase va en sans medio y sin tono, aunque la cifra lo pida", () => {
      render(<SummaryBar board stats={[{ key: "a", label: "Disponibilidad", value: "Sin dato", valueKind: "text", tone: "danger", toneWhenZero: true }]} />)
      const text = screen.getByText("Sin dato")
      expect(text).toHaveClass("font-medium", "text-[var(--color-text-muted)]")
      expect(text).not.toHaveClass("font-mono", "tabular-nums", "text-[var(--color-danger-ink)]")
    })

    it("un `secondary` corto va al lado de la cifra y uno largo en su propia línea, siempre a la vista", () => {
      const largo = "sin pauta, lectura o preventiva"
      expect(largo.length).toBeGreaterThan(BOARD_SECONDARY_INLINE_MAX)
      render(<SummaryBar board stats={[{ key: "a", label: "Vencidas", value: 3, secondary: "superaron la próxima" }, { key: "b", label: "Sin cálculo", value: 1, secondary: largo }]} />)
      const corto = screen.getByText("superaron la próxima")
      expect(corto).not.toHaveClass("sm:sr-only")
      expect(corto.parentElement).not.toHaveAttribute("title")
      // UIUX-161: la información no puede vivir sólo en un `title` (no se abre
      // con teclado ni con toque). El texto largo se dibuja visible; el `title`
      // queda sólo como ayuda del mismo texto.
      const lejos = screen.getByText(largo)
      expect(lejos).not.toHaveClass("sm:sr-only")
      expect(lejos).toBeVisible()
    })

    it("una sola fila alineada a la izquierda con separadores «·» que los lectores de pantalla no leen", () => {
      const { container } = render(<SummaryBar board stats={[...stats, { key: "c", label: "Próximas", value: 2 }]} />)
      const row = container.firstElementChild!.firstElementChild!
      expect(row).toHaveClass("flex", "flex-wrap")
      expect(row).not.toHaveClass("justify-end")
      expect(container.firstElementChild).not.toHaveClass("justify-end")
      const dots = Array.from(container.querySelectorAll("[aria-hidden]")).filter((node) => node.textContent === "·")
      // Entre cifras: la primera no lleva separador.
      expect(dots).toHaveLength(2)
    })

    it("no cambia la variante compacta del TopBar: a la derecha, en mono y sin texto secundario", () => {
      const { container } = render(<SummaryBar compact stats={stats} />)
      expect(container.firstElementChild).toHaveClass("justify-end")
      expect(screen.getByText("3")).toHaveClass("font-mono")
      expect(screen.queryByText("superaron la próxima")).toBeNull()
    })
  })

  describe("tono", () => {
    it("`signal` enciende con un valor > 0 y deja el 0 atenuado: el comportamiento de siempre", () => {
      render(<SummaryBar stats={[
        { key: "a", label: "Vencidas", value: 3, tone: "signal" },
        { key: "b", label: "Sin pendientes", value: 0, tone: "signal" },
      ]} />)
      expect(screen.getByText("3")).toHaveClass("text-[var(--color-signal-ink)]")
      const zero = screen.getByText("0")
      expect(zero).toHaveClass("text-[var(--color-text-faint)]")
      expect(zero).not.toHaveClass("text-[var(--color-signal-ink)]")
    })

    it("`danger` pinta con el token -ink, nunca con el color base ni con el naranja", () => {
      render(<SummaryBar stats={[{ key: "a", label: "Críticas", value: 2, tone: "danger", hint: "Bajo 80%" }]} />)
      const value = screen.getByText("2")
      expect(value).toHaveClass("text-[var(--color-danger-ink)]")
      expect(value).not.toHaveClass("text-[var(--color-signal-ink)]")
      expect(value.className).not.toMatch(/text-\[var\(--color-(danger|signal|warning)\)\]/)
      expect(screen.getByText("Bajo 80%")).toHaveClass("text-[var(--color-danger-ink)]")
    })

    it("`danger` sin `toneWhenZero` tampoco tiñe un 0", () => {
      render(<SummaryBar stats={[{ key: "a", label: "Críticas", value: 0, tone: "danger" }]} />)
      expect(screen.getByText("0")).not.toHaveClass("text-[var(--color-danger-ink)]")
    })

    it("con `toneWhenZero` el tono aplica aunque el valor sea 0, también si viene como texto con porcentaje", () => {
      render(<SummaryBar stats={[
        { key: "a", label: "Cumplimiento", value: "0%", tone: "danger", toneWhenZero: true },
        { key: "b", label: "Disponibilidad", value: "0,5%", tone: "signal", toneWhenZero: true },
        { key: "c", label: "Numérica", value: 0, tone: "danger", toneWhenZero: true },
      ]} />)
      expect(screen.getByText("0%")).toHaveClass("text-[var(--color-danger-ink)]")
      expect(screen.getByText("0,5%")).toHaveClass("text-[var(--color-signal-ink)]")
      expect(screen.getByText("0")).toHaveClass("text-[var(--color-danger-ink)]")
    })

    it("un valor-frase no se tiñe ni con `toneWhenZero`", () => {
      render(<SummaryBar stats={[{ key: "a", label: "Disponibilidad", value: "Sin datos", valueKind: "text", tone: "danger", toneWhenZero: true }]} />)
      expect(screen.getByText("Sin datos")).not.toHaveClass("text-[var(--color-danger-ink)]")
    })

    it("la variante compacta aplica los mismos tonos", () => {
      render(<SummaryBar compact stats={[
        { key: "a", label: "Disponibilidad", value: "0%", tone: "danger", toneWhenZero: true },
        { key: "b", label: "Vencidas", value: 0, tone: "danger" },
      ]} />)
      expect(screen.getByText("0%")).toHaveClass("text-[var(--color-danger-ink)]")
      expect(screen.getByText("0")).not.toHaveClass("text-[var(--color-danger-ink)]")
    })
  })

  describe("`secondaryHref`: el texto secundario es su propio enlace", () => {
    it("sin `secondaryHref` el secundario sigue dentro del enlace de la cifra", () => {
      render(<SummaryBar stats={[{ key: "a", label: "Vencidas", value: 3, href: "/vencidas", secondary: "y 2 vencen esta semana" }]} />)
      const link = screen.getByRole("link", { name: /^Vencidas/ })
      expect(link).toHaveAttribute("href", "/vencidas")
      expect(link).toHaveTextContent("y 2 vencen esta semana")
      expect(screen.getAllByRole("link")).toHaveLength(1)
    })

    it("con `secondaryHref` la cifra y el secundario son dos enlaces distintos, ninguno dentro del otro", () => {
      render(<SummaryBar stats={[{ key: "a", label: "Vencidas", value: 3, href: "/vencidas", secondary: "y 2 vencen esta semana", secondaryHref: "/vence-7" }]} />)
      const cifra = screen.getByRole("link", { name: /^Vencidas/ })
      const semana = screen.getByRole("link", { name: "y 2 vencen esta semana" })
      expect(cifra).toHaveAttribute("href", "/vencidas")
      expect(semana).toHaveAttribute("href", "/vence-7")
      expect(cifra.contains(semana)).toBe(false)
      expect(semana).toHaveAttribute("data-pressable")
    })

    it("el enlace del secundario tiene 44 px de alto en móvil (32 desde `sm`)", () => {
      render(<SummaryBar stats={[{ key: "a", label: "Vencidas", value: 3, href: "/vencidas", secondary: "y 2 vencen", secondaryHref: "/vence-7" }]} />)
      expect(screen.getByRole("link", { name: "y 2 vencen" })).toHaveClass("min-h-11", "sm:min-h-0")
    })

    it("con `renderLink`, la cifra usa ese enlace y el secundario sigue siendo el de Next", () => {
      const renderLink = vi.fn(({ href, className, children, ...rest }: SummaryLinkProps) => (
        <a href={href} className={className} data-testid="propio" {...rest}>{children}</a>
      ))
      render(<SummaryBar renderLink={renderLink} stats={[{ key: "a", label: "Vencidas", value: 3, href: "/vencidas", secondary: "y 2 vencen", secondaryHref: "/vence-7" }]} />)
      expect(screen.getByRole("link", { name: /^Vencidas/ })).toHaveAttribute("data-testid", "propio")
      expect(screen.getByRole("link", { name: "y 2 vencen" })).not.toHaveAttribute("data-testid")
      expect(renderLink).toHaveBeenCalledTimes(1)
    })

    it("sin `href` la cifra no es enlace y el secundario sí", () => {
      render(<SummaryBar stats={[{ key: "a", label: "Vencidas", value: 0, secondary: "y 2 vencen", secondaryHref: "/vence-7" }]} />)
      expect(screen.getAllByRole("link")).toHaveLength(1)
      expect(screen.getByRole("link", { name: "y 2 vencen" })).toHaveAttribute("href", "/vence-7")
    })

    it("en la tira de tablero el secundario con `secondaryHref` es un enlace aparte", () => {
      render(<SummaryBar board numerals="sans" stats={[{ key: "a", label: "Vencidas", value: 3, href: "/vencidas", secondary: "y 2 vencen", secondaryHref: "/vence-7" }]} />)
      const cifra = screen.getByRole("link", { name: /^Vencidas/ })
      const semana = screen.getByRole("link", { name: "y 2 vencen" })
      expect(cifra).toHaveAttribute("href", "/vencidas")
      expect(semana).toHaveAttribute("href", "/vence-7")
      expect(cifra.contains(semana)).toBe(false)
    })
  })
})
