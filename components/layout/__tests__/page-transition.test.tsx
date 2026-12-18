// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PageTransition } from "../page-transition"
import { navTransition } from "@/lib/navigation/transition-types"

describe("PageTransition", () => {
  it("sin la API de React canary (jsdom, react instalado) deja pasar el contenido tal cual", () => {
    render(<PageTransition><p>Contenido de la página</p></PageTransition>)
    expect(screen.getByText("Contenido de la página")).toBeTruthy()
  })
})

describe("navTransition", () => {
  it("devuelve un arreglo nuevo cada vez (transitionTypes es mutable)", () => {
    const a = navTransition("avanzar")
    a.push("x")
    expect(navTransition("avanzar")).toEqual(["avanzar"])
  })
})
