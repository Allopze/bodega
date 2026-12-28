// @vitest-environment jsdom
import * as React from "react"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

describe("Select", () => {
  afterEach(cleanup)

  it("keeps the searchable trigger input editable and filters visible options", () => {
    render(
      <Select searchable value="">
        <SelectTrigger aria-label="Trabajador">
          <SelectValue placeholder="Busca y selecciona trabajador" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ramon" textValue="Ramon Ernesto Mena Cid">
            Ramon Ernesto Mena Cid
          </SelectItem>
          <SelectItem value="rene" textValue="Rene Mauricio Sandoval Urbina">
            Rene Mauricio Sandoval Urbina
          </SelectItem>
        </SelectContent>
      </Select>,
    )

    fireEvent.click(screen.getByRole("combobox", { name: "Trabajador" }))

    const input = screen.getByPlaceholderText("Buscar...")

    expect(fireEvent.mouseDown(input)).toBe(true)

    fireEvent.change(input, { target: { value: "rene" } })

    expect(screen.getByText("Rene Mauricio Sandoval Urbina")).toBeVisible()
    expect(screen.getByText("Ramon Ernesto Mena Cid")).not.toBeVisible()
  })

  // El trigger tiene una línea y trunca: cuando el label de la opción es una
  // frase larga (el nombre completo de una metodología MIPER) se corta a media
  // palabra. Pasarle hijos a SelectValue muestra ahí una forma corta sin perder
  // el label largo en la lista; el diálogo de nueva versión MIPER depende de eso.
  // UIUX-46: un Select de 4 opciones abría su buscador interno y le robaba el
  // foco al ítem seleccionado (en móvil levantaba el teclado; en lector de
  // pantalla anunciaba un cuadro de texto en vez de la lista).
  it("no muestra buscador interno cuando la lista es corta", () => {
    render(
      <Select value="">
        <SelectTrigger aria-label="Urgencia">
          <SelectValue placeholder="Todas" />
        </SelectTrigger>
        <SelectContent>
          {["Alta", "Media", "Baja", "Sin urgencia"].map((label) => (
            <SelectItem key={label} value={label}>{label}</SelectItem>
          ))}
        </SelectContent>
      </Select>,
    )

    fireEvent.click(screen.getByRole("combobox", { name: "Urgencia" }))

    expect(screen.getByRole("listbox")).toBeVisible()
    expect(screen.queryByRole("textbox", { name: "Buscar en opciones" })).not.toBeInTheDocument()
  })

  it("mantiene el buscador interno cuando la lista es larga", () => {
    render(
      <Select value="">
        <SelectTrigger aria-label="Trabajador">
          <SelectValue placeholder="Todos" />
        </SelectTrigger>
        <SelectContent>
          {Array.from({ length: 9 }, (_, index) => (
            <SelectItem key={index} value={`t${index}`}>{`Trabajador ${index + 1}`}</SelectItem>
          ))}
        </SelectContent>
      </Select>,
    )

    fireEvent.click(screen.getByRole("combobox", { name: "Trabajador" }))

    expect(screen.getByRole("textbox", { name: "Buscar en opciones" })).toBeVisible()
  })

  /*
   * Revisión UI/UX 2026-12-08 (Baja): con las opciones envueltas en un
   * componente propio el conteo estático no las ve y el del DOM sólo corría si
   * el padre re-renderizaba: la lista larga abría sin buscador (o le aparecía
   * con un salto). Aquí el padre no re-renderiza al abrir.
   */
  it("con las opciones envueltas en un componente propio, la lista larga abre con buscador", () => {
    function Trabajadores() {
      return (
        <>
          {Array.from({ length: 9 }, (_, index) => (
            <SelectItem key={index} value={`t${index}`}>{`Trabajador ${index + 1}`}</SelectItem>
          ))}
        </>
      )
    }
    render(
      <Select value="">
        <SelectTrigger aria-label="Trabajador">
          <SelectValue placeholder="Todos" />
        </SelectTrigger>
        <SelectContent>
          <Trabajadores />
        </SelectContent>
      </Select>,
    )

    fireEvent.click(screen.getByRole("combobox", { name: "Trabajador" }))

    expect(screen.getAllByRole("option")).toHaveLength(9)
    expect(screen.getByRole("textbox", { name: "Buscar en opciones" })).toBeVisible()
  })

  it("con las opciones envueltas y una lista corta, sigue sin buscador", () => {
    function Urgencias() {
      return <>{["Alta", "Media", "Baja"].map((label) => <SelectItem key={label} value={label}>{label}</SelectItem>)}</>
    }
    render(
      <Select value="">
        <SelectTrigger aria-label="Urgencia">
          <SelectValue placeholder="Todas" />
        </SelectTrigger>
        <SelectContent>
          <Urgencias />
        </SelectContent>
      </Select>,
    )

    fireEvent.click(screen.getByRole("combobox", { name: "Urgencia" }))

    expect(screen.getAllByRole("option")).toHaveLength(3)
    expect(screen.queryByRole("textbox", { name: "Buscar en opciones" })).not.toBeInTheDocument()
  })

  it("prefers the children of SelectValue over the selected option's label", () => {
    render(
      <Select value="miper-5x5">
        <SelectTrigger aria-label="Metodología">
          <SelectValue placeholder="Selecciona metodología">MIPER-5X5 · 2026.1</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="miper-5x5">Matriz de probabilidad y consecuencia 5×5 · 2026.1</SelectItem>
        </SelectContent>
      </Select>,
    )

    const trigger = screen.getByRole("combobox", { name: "Metodología" })

    expect(trigger).toHaveTextContent("MIPER-5X5 · 2026.1")
    expect(trigger).not.toHaveTextContent("Matriz de probabilidad")
  })
})

/*
 * F92 (ronda 4 de fricción): Radix pinta un `<select>` nativo oculto que sigue al valor. Si el valor llega antes de que las
 * opciones se registren (un borrador que se restaura), el nativo queda en «» y Radix avisa `onValueChange("")`: el formulario
 * se borraba solo. Estas pruebas usan el Select real dentro de un `<form>`, que es cuando Radix pinta el nativo.
 */
describe("Select: un «» espurio del <select> nativo no borra el valor elegido (F92)", () => {
  afterEach(cleanup)

  function Restaura({ onValueChange, inicial = "" }: { onValueChange: (value: string) => void; inicial?: string }) {
    const [value, setValue] = React.useState(inicial)
    // El valor llega en un efecto, como al restaurar un borrador: antes de que las opciones del nativo existan.
    React.useEffect(() => { setValue("b") }, [])
    return (
      <form>
        <Select searchable value={value} onValueChange={(next) => { onValueChange(next); setValue(next) }}>
          <SelectTrigger aria-label="Trabajador"><SelectValue placeholder="Elige" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="a">Ana</SelectItem>
            <SelectItem value="b">Beto</SelectItem>
          </SelectContent>
        </Select>
      </form>
    )
  }

  it("no avisa «» al padre cuando el valor restaurado llega antes que las opciones", async () => {
    const onValueChange = vi.fn()
    render(<Restaura onValueChange={onValueChange} />)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
    expect(onValueChange).not.toHaveBeenCalledWith("")
    expect(screen.getByRole("combobox", { name: "Trabajador" })).toHaveTextContent("Beto")
  })

  it("sigue avisando lo que una persona elige", () => {
    const onValueChange = vi.fn()
    render(
      <form>
        <Select value="a" onValueChange={onValueChange}>
          <SelectTrigger aria-label="Trabajador"><SelectValue placeholder="Elige" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="a">Ana</SelectItem>
            <SelectItem value="b">Beto</SelectItem>
          </SelectContent>
        </Select>
      </form>,
    )
    fireEvent.click(screen.getByRole("combobox", { name: "Trabajador" }))
    // Sin un `pointerdown` previo Radix trata el gesto como táctil y elige con el `click`.
    fireEvent.click(screen.getByRole("option", { name: "Beto" }))
    expect(onValueChange).toHaveBeenCalledWith("b")
  })
})

describe("Select dentro de Field (TIUX-25)", () => {
  afterEach(cleanup)

  it("entrega nombre, descripción e invalidez del Field al trigger", async () => {
    const { Field } = await import("@/components/ui/field")
    render(
      <Field label="Faena" error="Selecciona una faena">
        <Select>
          <SelectTrigger>
            <SelectValue placeholder="Elegir" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">A</SelectItem>
          </SelectContent>
        </Select>
      </Field>,
    )
    const trigger = screen.getByRole("combobox", { name: "Faena" })
    expect(trigger).toHaveAttribute("aria-invalid", "true")
    const describedBy = trigger.getAttribute("aria-describedby")
    expect(describedBy).toBeTruthy()
    expect(document.getElementById(describedBy!)).toHaveTextContent("Selecciona una faena")
  })

  it("el aria-label propio del trigger no se pisa", () => {
    render(
      <Select aria-describedby="x">
        <SelectTrigger aria-label="Propio">
          <SelectValue />
        </SelectTrigger>
      </Select>,
    )
    expect(screen.getByRole("combobox", { name: "Propio" })).toHaveAttribute("aria-describedby", "x")
  })

  it("dentro de un Field con ayuda, el aria-label propio sigue siendo el nombre", async () => {
    const { Field } = await import("@/components/ui/field")
    render(
      <Field label="Objetivo" helper="Filtra las actividades">
        <Select>
          <SelectTrigger aria-label="Seleccionar objetivo">
            <SelectValue />
          </SelectTrigger>
        </Select>
      </Field>,
    )
    const trigger = screen.getByRole("combobox", { name: "Seleccionar objetivo" })
    expect(trigger).not.toHaveAttribute("aria-labelledby")
    expect(trigger.getAttribute("aria-describedby")).toBeTruthy()
  })
})

// Radix escribe el texto elegido recién cuando la opción está montada, y en el servidor no lo está: el trigger llegaba vacío, con
// 52 px, y al crecer empujaba lo que tenía al lado (2026-12-28: «Más filtros» se corría 328 px justo cuando lo pulsaban).
describe("Select: el texto elegido viene en el HTML del servidor", () => {
  afterEach(cleanup)

  function Faena(props: { value?: string; defaultValue?: string; searchable?: boolean }) {
    return (
      <Select {...props}>
        <SelectTrigger aria-label="Faena"><SelectValue placeholder="Elige una faena" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="_all">Todas las faenas</SelectItem>
          {[["ws-1", "Biodiversa"], ["ws-2", "Cholguán"]].map(([value, label]) => (
            <SelectItem key={value} value={value!}>{label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }
  const trigger = (html: string) => new DOMParser().parseFromString(html, "text/html").querySelector('[role="combobox"]')!.textContent

  it("con valor controlado, con valor inicial y con buscador", () => {
    expect(trigger(renderToString(<Faena value="_all" />))).toBe("Todas las faenas")
    expect(trigger(renderToString(<Faena defaultValue="ws-2" />))).toBe("Cholguán")
    expect(trigger(renderToString(<Faena value="ws-1" searchable />))).toBe("Biodiversa")
  })

  it("sin valor sigue mostrando la pista", () => {
    expect(trigger(renderToString(<Faena />))).toBe("Elige una faena")
  })

  it("al tomar React la página el texto no se repite, y después sigue lo que la persona elige", () => {
    const errores = vi.spyOn(console, "error").mockImplementation(() => {})
    const container = document.body.appendChild(document.createElement("div"))
    container.innerHTML = renderToString(<Faena defaultValue="ws-1" />)
    render(<Faena defaultValue="ws-1" />, { container, hydrate: true })

    const combo = screen.getByRole("combobox", { name: "Faena" })
    expect(combo).toHaveTextContent(/^Biodiversa$/)
    fireEvent.click(combo)
    fireEvent.click(screen.getByRole("option", { name: "Cholguán" }))
    expect(combo).toHaveTextContent(/^Cholguán$/)
    expect(errores).not.toHaveBeenCalled()
    errores.mockRestore()
    container.remove()
  })
})
