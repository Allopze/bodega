import { describe, expect, it } from "vitest"

import { keptValues, withKeptValues, type ActionStateKeepingValues } from "./action-values"

function formData(fields: Record<string, string>) {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

describe("withKeptValues", () => {
  it("un envío aceptado no se toca", () => {
    const aceptado = { ok: true, message: "Ajuste registrado." }
    expect(withKeptValues(aceptado, formData({ reason: "x" }), ["reason"])).toBe(aceptado)
  })
  /*
   * React 19 reinicia los campos no controlados de un `<form action>` al terminar
   * la acción, aunque rechace: sin `data.values` el motivo tecleado volvía a su
   * valor inicial y había que escribirlo de nuevo.
   */
  it("un rechazo conserva lo escrito en los campos de texto nombrados", () => {
    const rechazo = { ok: false, message: "Stock insuficiente", fieldErrors: { quantity: ["Máximo 40"] } }
    const resultado = withKeptValues(rechazo, formData({ reason: "Quedó sin stock", notes: "Se revisó el estante", file: "binario" }), ["reason", "notes"])

    expect(resultado).toEqual({
      ok: false,
      message: "Stock insuficiente",
      fieldErrors: { quantity: ["Máximo 40"] },
      data: { values: { reason: "Quedó sin stock", notes: "Se revisó el estante" } },
    })
  })
  it("no conserva archivos ni nombres que la acción no listó", () => {
    const resultado = withKeptValues({ ok: false }, formData({ file: "binario", other: "x" }), ["file"])
    expect(resultado.data?.values).toEqual({ file: "binario" })
  })
  it("respeta el `data` que ya venía del servidor", () => {
    const resultado = withKeptValues({ ok: false, data: { version: 7 } }, formData({ reason: "x" }), ["reason"])
    expect(resultado.data).toEqual({ version: 7, values: { reason: "x" } })
  })
})

describe("keptValues", () => {
  it("devuelve lo conservado por campo y nada más", () => {
    const state: ActionStateKeepingValues = {
      ok: false,
      data: { values: { reason: "Quedó sin stock", resolution: "" } },
    }
    const kept = keptValues(state)
    expect(kept("reason")).toBe("Quedó sin stock")
    expect(kept("resolution")).toBe("")
  })
  it("mientras el envío no se rechace no hay nada que restaurar", () => {
    expect(keptValues({ ok: true, data: { values: { reason: "x" } } })("reason")).toBeUndefined()
    expect(keptValues({ ok: false })("reason")).toBeUndefined()
    expect(keptValues({ ok: false, data: { other: 1 } })("reason")).toBeUndefined()
  })
})
