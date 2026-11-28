import { describe, expect, it } from "vitest"
import { readJsonBody, SYNC_JSON_MAX_BYTES, SYNC_OT_JSON_MAX_BYTES } from "./sync-http"

/** Cuerpo JSON de un envío: sin `content-length` fijado a mano, como lo manda el teléfono. */
const bodyOf = (text: string) => new Request("http://localhost/api/mantencion/sync/registros", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: text,
})

const padded = (bytes: number) => JSON.stringify({ notes: "x".repeat(bytes) })

describe("lectura acotada del cuerpo de los envíos (APP-5, informe 28-11)", () => {
  it("un cuerpo JSON dentro del tope se parsea", async () => {
    const result = await readJsonBody(bodyOf('{"id":"a1"}'))
    expect(result).toEqual({ ok: true, body: { id: "a1" } })
  })

  it("un cuerpo por encima de 256 KB se contesta 413 sin parsearlo", async () => {
    const result = await readJsonBody(bodyOf(padded(SYNC_JSON_MAX_BYTES + 1024)))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.response.status).toBe(413)
    expect(await result.response.json()).toMatchObject({ ok: false, code: "invalid" })
  })

  it("una OT admite hasta 1 MB: un cuerpo de 600 KB pasa con su tope y se rechaza con el de registros", async () => {
    const text = padded(600 * 1024)
    expect((await readJsonBody(bodyOf(text), { maxBytes: SYNC_OT_JSON_MAX_BYTES })).ok).toBe(true)
    const byRecords = await readJsonBody(bodyOf(text))
    expect(byRecords.ok).toBe(false)
    if (!byRecords.ok) expect(byRecords.response.status).toBe(413)
  })

  it("un Content-Length declarado por encima del tope se rechaza sin leer el cuerpo", async () => {
    const declared = { headers: new Headers({ "content-length": String(SYNC_JSON_MAX_BYTES * 10) }), body: null } as unknown as Request
    const result = await readJsonBody(declared)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(413)
  })

  it("un cuerpo que no es JSON se contesta 422, como antes", async () => {
    const result = await readJsonBody(bodyOf("{no es json"))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(422)
  })
})
