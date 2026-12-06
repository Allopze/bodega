// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { MatrixPhotos } from "./matrix-photos"

afterEach(cleanup)

const render_ = (links: Array<{ label: string; url: string }>) =>
  render(<MatrixPhotos photos={[]} links={links} equipment="KA-141" />)

describe("MatrixPhotos · enlaces del histórico", () => {
  it("ofrece los enlaces de Google Drive", () => {
    render_([{ label: "Filtros usados", url: "https://drive.google.com/open?id=abc" }])
    const link = screen.getByRole("link", { name: "Filtros usados" })
    expect(link.getAttribute("href")).toBe("https://drive.google.com/open?id=abc")
    expect(link.getAttribute("rel")).toBe("noopener noreferrer")
  })

  // Las URLs vienen de una celda del Excel importado: lo que no sea https a Drive no se pinta
  // como enlace, aunque ya esté guardado en la base.
  it("no pinta como enlace un esquema que ejecuta o incrusta contenido, ni un host ajeno", () => {
    render_([
      { label: "Filtros usados", url: "javascript:alert(document.cookie)" },
      { label: "Sticker", url: "data:text/html,<script>alert(1)</script>" },
      { label: "Otro", url: "https://evil.example/open" },
    ])
    expect(screen.queryAllByRole("link")).toHaveLength(0)
    expect(screen.getByText("Sin foto")).toBeTruthy()
  })

  it("conserva el enlace válido y descarta sólo el inseguro", () => {
    render_([
      { label: "Filtros usados", url: "javascript:alert(1)" },
      { label: "Sticker", url: "https://drive.google.com/open?id=xyz" },
    ])
    const links = screen.getAllByRole("link")
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["https://drive.google.com/open?id=xyz"])
  })
})

describe("MatrixPhotos · foto que no carga (UIUX-109)", () => {
  it("avisa que no se pudo cargar y no deja un botón que abra un visor roto", () => {
    const { container } = render(
      <MatrixPhotos photos={[{ id: "p-1", caption: "Filtros usados", stampedAt: "2026-10-20T15:00:00.000Z", receivedAt: "2026-10-20T15:05:00.000Z" }]} links={[]} equipment="KA-141" />,
    )
    expect(screen.getByRole("button", { name: "Ampliar Filtros usados del equipo KA-141" })).toBeTruthy()
    fireEvent.error(container.querySelector("img") as HTMLImageElement)
    expect(screen.getByText(/No se pudo cargar la foto/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Ampliar Filtros usados del equipo KA-141" })).toBeNull()
  })
})
