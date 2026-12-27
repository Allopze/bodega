// @vitest-environment jsdom
import * as React from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"

const save = vi.hoisted(() => vi.fn())
vi.mock("../actions", () => ({ updateMyContactAction: save }))

import { ContactForm } from "./contact-form"

const contact = { mobile: "+56911111111", phone: null, address: null, commune: "Chillán" }
const versionsSent = () => save.mock.calls.map(([, data]) => (data as FormData).get("expectedVersion"))

beforeEach(() => save.mockReset())

it("tras un choque no toma la versión nueva: guardar otra vez no pisa lo que cambió otra persona", async () => {
  save.mockResolvedValue({ ok: false, message: "Alguien cambió estos datos.", data: { refreshed: true } })
  const { rerender } = render(<ContactForm contact={contact} version={3} />)
  fireEvent.change(screen.getByLabelText("Dirección"), { target: { value: "Los Robles 5" } })
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
  expect(await screen.findByText("Alguien cambió estos datos.")).toBeInTheDocument()

  // La pantalla se pone al día con lo que guardó la otra persona, pero lo escrito sigue siendo lo de antes.
  rerender(<ContactForm contact={{ ...contact, mobile: "+56922222222" }} version={4} />)
  expect(screen.getByLabelText("Celular")).toHaveValue("+56911111111")
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(versionsSent()).toEqual(["3", "3"]))
})

it("se puede guardar dos veces seguidas sin salir de la pantalla", async () => {
  save.mockResolvedValue({ ok: true, data: { version: 4 } })
  const { container } = render(<ContactForm contact={contact} version={3} />)
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(container.querySelector("[name=expectedVersion]")).toHaveValue("4"))
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
  await waitFor(() => expect(versionsSent()).toEqual(["3", "4"]))
})
