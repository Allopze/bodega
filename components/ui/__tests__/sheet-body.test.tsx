// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetTitle } from "../sheet"

afterEach(cleanup)

describe("SheetBody: ancestro posicionado", () => {
  it("lleva `relative` para que el `<select>` oculto de Radix no se ancle al diálogo", () => {
    render(
      <Sheet open>
        <SheetContent>
          <SheetTitle>Panel</SheetTitle>
          <SheetDescription>Descripción</SheetDescription>
          <SheetBody data-testid="cuerpo"><p>Contenido</p></SheetBody>
        </SheetContent>
      </Sheet>,
    )
    expect(screen.getByTestId("cuerpo").className).toContain("relative")
  })
})
