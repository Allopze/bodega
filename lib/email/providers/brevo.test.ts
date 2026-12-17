import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { brevoProvider } from "./brevo"
import type { OutboundEmail } from "./types"

const API_KEY = "xkeysib-clave-secreta-de-prueba"

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function email(overrides: Partial<OutboundEmail> = {}): OutboundEmail {
  return {
    to: "ana@chome.cl",
    subject: "Hola",
    text: "Texto plano",
    html: "<p>Hola</p>",
    ...overrides,
  }
}

function respond(status: number, body?: unknown) {
  const payload = body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body)
  fetchMock.mockResolvedValueOnce(new Response(payload, { status }))
}

/** Última llamada a fetch, con el cuerpo ya parseado. */
function lastCall() {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit]
  return { url, init, body: JSON.parse(init.body as string) as Record<string, unknown> }
}

describe("brevoProvider.send", () => {
  it("manda el cuerpo y los headers que pide la API v3", async () => {
    respond(201, { messageId: "<1@relay>" })

    const result = await brevoProvider.send(API_KEY, email())

    expect(result).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const { url, init, body } = lastCall()
    expect(url).toBe("https://api.brevo.com/v3/smtp/email")
    expect(init.method).toBe("POST")
    expect(init.headers).toEqual({
      "api-key": API_KEY,
      "content-type": "application/json",
      accept: "application/json",
    })
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(body).toEqual({
      sender: { email: "plataforma@portalchome.cl", name: "Plataforma Chome" },
      to: [{ email: "ana@chome.cl" }],
      subject: "Hola",
      htmlContent: "<p>Hola</p>",
      textContent: "Texto plano",
    })
  })

  it("no manda la clave `attachment` si no hay adjuntos", async () => {
    respond(201)
    await brevoProvider.send(API_KEY, email({ attachments: [] }))
    expect(lastCall().body).not.toHaveProperty("attachment")
  })

  it("omite textContent cuando el texto viene vacío", async () => {
    respond(201)
    await brevoProvider.send(API_KEY, email({ text: "  " }))
    expect(lastCall().body).not.toHaveProperty("textContent")
  })

  it("manda un adjunto normal en base64", async () => {
    respond(201)
    await brevoProvider.send(
      API_KEY,
      email({ attachments: [{ filename: "informe.pdf", content: Buffer.from("contenido pdf") }] }),
    )
    expect(lastCall().body.attachment).toEqual([
      { content: Buffer.from("contenido pdf").toString("base64"), name: "informe.pdf" },
    ])
  })

  it("con CID y publicUrl reemplaza el cid: del HTML y no manda el adjunto", async () => {
    respond(201)
    await brevoProvider.send(
      API_KEY,
      email({
        html: '<img src="cid:logo"><p style="background:url(cid:logo)">x</p><img src="cid:logo-oscuro">',
        attachments: [
          {
            filename: "logo.png",
            content: Buffer.from("png"),
            contentId: "logo",
            publicUrl: "https://app.portalchome.cl/logo.png?a=1&b=$&",
          },
        ],
      }),
    )
    const { body } = lastCall()
    expect(body.htmlContent).toBe(
      '<img src="https://app.portalchome.cl/logo.png?a=1&b=$&"><p style="background:url(https://app.portalchome.cl/logo.png?a=1&b=$&)">x</p><img src="cid:logo-oscuro">',
    )
    expect(body).not.toHaveProperty("attachment")
  })

  it("escapa los caracteres especiales del contentId al buscarlo en el HTML", async () => {
    respond(201)
    await brevoProvider.send(
      API_KEY,
      email({
        html: '<img src="cid:logo.v2+(a)@chome"><img src="cid:logoXv2+(a)@chome">',
        attachments: [
          {
            filename: "logo.png",
            content: Buffer.from("png"),
            contentId: "logo.v2+(a)@chome",
            publicUrl: "https://app.portalchome.cl/logo.png",
          },
        ],
      }),
    )
    expect(lastCall().body.htmlContent).toBe(
      '<img src="https://app.portalchome.cl/logo.png"><img src="cid:logoXv2+(a)@chome">',
    )
  })

  it("con CID y sin publicUrl quita la <img> que lo usa y no manda el adjunto", async () => {
    respond(201)
    await brevoProvider.send(
      API_KEY,
      email({
        html:
          '<p>Hola</p><img alt="Logo" src="cid:logo" width="120"><img src=\'cid:logo\'/>' +
          '<img data-src="cid:logo" src="https://x.cl/otra.png"><img src="cid:otra"><p>Fin</p>',
        attachments: [{ filename: "logo.png", content: Buffer.from("png"), contentId: "logo" }],
      }),
    )
    const { body } = lastCall()
    expect(body.htmlContent).toBe(
      '<p>Hola</p><img data-src="cid:logo" src="https://x.cl/otra.png"><img src="cid:otra"><p>Fin</p>',
    )
    expect(body).not.toHaveProperty("attachment")
  })

  it("mezcla un adjunto inline con uno normal: sólo el normal viaja como adjunto", async () => {
    respond(201)
    await brevoProvider.send(
      API_KEY,
      email({
        html: '<img src="cid:logo">',
        attachments: [
          {
            filename: "logo.png",
            content: Buffer.from("png"),
            contentId: "logo",
            publicUrl: "https://app.portalchome.cl/logo.png",
          },
          { filename: "planilla.xlsx", content: Buffer.from("xlsx") },
        ],
      }),
    )
    const { body } = lastCall()
    expect(body.htmlContent).toBe('<img src="https://app.portalchome.cl/logo.png">')
    expect(body.attachment).toEqual([
      { content: Buffer.from("xlsx").toString("base64"), name: "planilla.xlsx" },
    ])
  })
})

describe("brevoProvider.sendBatch", () => {
  it("manda 3 mensajes en un solo request con 3 messageVersions", async () => {
    respond(201, { messageIds: ["a", "b", "c"] })
    const messages = [
      email({ to: "a@chome.cl", subject: "Asunto A", text: "Texto A", html: "<p>A</p>" }),
      email({ to: "b@chome.cl", subject: "Asunto B", text: "Texto B", html: "<p>B</p>" }),
      email({ to: "c@chome.cl", subject: "Asunto C", text: "Texto C", html: "<p>C</p>" }),
    ]

    const result = await brevoProvider.sendBatch(API_KEY, messages)

    expect(result).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const { url, init, body } = lastCall()
    expect(url).toBe("https://api.brevo.com/v3/smtp/email")
    expect(init.headers).toEqual({
      "api-key": API_KEY,
      "content-type": "application/json",
      accept: "application/json",
    })
    expect(body).toEqual({
      sender: { email: "plataforma@portalchome.cl", name: "Plataforma Chome" },
      subject: "Asunto A",
      htmlContent: "<p>A</p>",
      messageVersions: [
        { to: [{ email: "a@chome.cl" }], subject: "Asunto A", htmlContent: "<p>A</p>", textContent: "Texto A" },
        { to: [{ email: "b@chome.cl" }], subject: "Asunto B", htmlContent: "<p>B</p>", textContent: "Texto B" },
        { to: [{ email: "c@chome.cl" }], subject: "Asunto C", htmlContent: "<p>C</p>", textContent: "Texto C" },
      ],
    })
    // Con messageVersions Brevo ignora el `to` exterior: no se manda.
    expect(body).not.toHaveProperty("to")
  })

  it("una versión sin texto no hereda el texto de otro destinatario", async () => {
    respond(201, { messageIds: ["<1@relay>", "<2@relay>"] })
    await brevoProvider.sendBatch(API_KEY, [
      { to: "a@chome.cl", subject: "A", text: "Texto privado de A", html: "<p>A</p>" },
      { to: "b@chome.cl", subject: "B", text: "", html: "<p>B</p>" },
    ])
    const { body } = lastCall()
    expect(body).not.toHaveProperty("textContent")
    expect((body.messageVersions as Record<string, unknown>[])[1]).not.toHaveProperty("textContent")
  })

  it("con la lista vacía devuelve ok sin llamar a fetch", async () => {
    expect(await brevoProvider.sendBatch(API_KEY, [])).toEqual({ ok: true })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("ignora los adjuntos de los mensajes del lote", async () => {
    respond(201)
    await brevoProvider.sendBatch(API_KEY, [
      email({ attachments: [{ filename: "a.pdf", content: Buffer.from("x") }] }),
      email({ to: "b@chome.cl" }),
    ])
    const { body } = lastCall()
    expect(body).not.toHaveProperty("attachment")
    expect(JSON.stringify(body)).not.toContain("a.pdf")
  })

  it("traduce los errores igual que send", async () => {
    respond(429, { code: "too_many_requests", message: "Rate limit exceeded" })
    const result = await brevoProvider.sendBatch(API_KEY, [email(), email({ to: "b@chome.cl" })])
    expect(result).toEqual({
      ok: false,
      kind: "transient",
      reason: "Brevo no pudo procesar el envío ahora (429): Rate limit exceeded",
    })
  })
})

describe("brevoProvider: errores", () => {
  it.each([
    [401, "config"],
    [403, "config"],
    [429, "transient"],
    [500, "transient"],
    [503, "transient"],
    [400, "rejected"],
    [404, "rejected"],
    [422, "rejected"],
  ] as const)("el status %i se clasifica como %s", async (status, kind) => {
    respond(status, { code: "x", message: "detalle" })
    const result = await brevoProvider.send(API_KEY, email())
    expect(result).toMatchObject({ ok: false, kind })
  })

  it("incluye el message de Brevo en el reason de un 400", async () => {
    respond(400, { code: "invalid_parameter", message: "Invalid email address in to" })
    expect(await brevoProvider.send(API_KEY, email())).toEqual({
      ok: false,
      kind: "rejected",
      reason: "Brevo rechazó el envío (400): Invalid email address in to",
    })
  })

  it("un 401 habla de la clave de API", async () => {
    respond(401, { code: "unauthorized", message: "Key not found" })
    expect(await brevoProvider.send(API_KEY, email())).toEqual({
      ok: false,
      kind: "config",
      reason: "Brevo no aceptó la clave de API (401): Key not found",
    })
  })

  it("si el cuerpo no es JSON usa sólo el status y no vuelca el cuerpo", async () => {
    respond(502, "<html>Bad Gateway</html>")
    const result = await brevoProvider.send(API_KEY, email())
    expect(result).toEqual({
      ok: false,
      kind: "transient",
      reason: "Brevo no pudo procesar el envío ahora (502)",
    })
  })

  it("si el cuerpo viene vacío usa sólo el status", async () => {
    respond(400)
    const result = await brevoProvider.send(API_KEY, email())
    expect(result).toEqual({ ok: false, kind: "rejected", reason: "Brevo rechazó el envío (400)" })
  })

  it("un error de red es transitorio y no lanza", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"))
    const result = await brevoProvider.send(API_KEY, email())
    expect(result).toEqual({
      ok: false,
      kind: "transient",
      reason: "No se pudo conectar con Brevo: fetch failed",
    })
  })

  it.each(["TimeoutError", "AbortError"])("%s es transitorio y habla de tiempo de espera", async (name) => {
    fetchMock.mockRejectedValueOnce(new DOMException("The operation timed out", name))
    const result = await brevoProvider.send(API_KEY, email())
    expect(result).toEqual({
      ok: false,
      kind: "transient",
      reason: "Brevo no respondió en 15 s (tiempo de espera agotado)",
    })
  })

  it("tolera un rechazo que no es un Error", async () => {
    fetchMock.mockRejectedValueOnce("caído")
    const result = await brevoProvider.send(API_KEY, email())
    expect(result).toEqual({ ok: false, kind: "transient", reason: "No se pudo conectar con Brevo" })
  })

  it("el reason nunca contiene la clave, ni aunque Brevo o el fetch la repitan", async () => {
    respond(401, { code: "unauthorized", message: `Key ${API_KEY} is invalid` })
    const porStatus = await brevoProvider.send(API_KEY, email())

    fetchMock.mockRejectedValueOnce(new Error(`request to https://api.brevo.com failed (api-key: ${API_KEY})`))
    const porRed = await brevoProvider.send(API_KEY, email())

    respond(400, { code: "x", message: `Rechazo con ${API_KEY}` })
    const porLote = await brevoProvider.sendBatch(API_KEY, [email()])

    for (const result of [porStatus, porRed, porLote]) {
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.reason).not.toContain(API_KEY)
        expect(result.reason).not.toContain("xkeysib")
      }
    }
    expect(porStatus).toMatchObject({ reason: "Brevo no aceptó la clave de API (401): Key [clave] is invalid" })
  })
})
