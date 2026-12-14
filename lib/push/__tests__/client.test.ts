import { describe, expect, it } from "vitest"
import { derivePushUiState, subscribeFailureMessage, urlBase64ToBytes, type PushUiInput } from "@/lib/push/client"

const base: PushUiInput = { browserSupport: true, platform: "android", standalone: false, permission: "default", subscribed: false, online: true }
const state = (patch: Partial<PushUiInput>) => derivePushUiState({ ...base, ...patch })

describe("estado de los avisos al teléfono", () => {
  it("navegador sin soporte: no soportado", () => {
    expect(state({ browserSupport: false })).toBe("unsupported")
    expect(state({ browserSupport: false, platform: "ios", standalone: true })).toBe("unsupported")
  })

  it("iPhone con el navegador en una pestaña: pide instalar la app (iOS sólo entrega push a la app instalada)", () => {
    expect(state({ browserSupport: false, platform: "ios", standalone: false })).toBe("ios-install")
  })

  it("permiso bloqueado en el navegador: bloqueado, aunque haya suscripción", () => {
    expect(state({ permission: "denied" })).toBe("blocked")
    expect(state({ permission: "denied", subscribed: true })).toBe("blocked")
  })

  it("con permiso y suscripción: activado, también sin señal (no hace falta red para saberlo)", () => {
    expect(state({ permission: "granted", subscribed: true })).toBe("on")
    expect(state({ permission: "granted", subscribed: true, online: false })).toBe("on")
  })

  it("sin suscripción: ofrece activar; sin señal, lo dice", () => {
    expect(state({})).toBe("off")
    expect(state({ permission: "granted", subscribed: false })).toBe("off")
    expect(state({ online: false })).toBe("offline")
  })

  it("una suscripción sin permiso no cuenta como activada", () => {
    expect(state({ permission: "default", subscribed: true })).toBe("off")
  })
})

describe("clave pública VAPID", () => {
  it("convierte base64url a bytes, con y sin relleno", () => {
    // «hola» = aG9sYQ==
    expect([...urlBase64ToBytes("aG9sYQ")]).toEqual([104, 111, 108, 97])
    expect([...urlBase64ToBytes("aG9sYQ==")]).toEqual([104, 111, 108, 97])
    // «???>>>» usa «-» y «_» en base64url.
    expect([...urlBase64ToBytes("Pz8_Pj4-")]).toEqual([63, 63, 63, 62, 62, 62])
  })
})

describe("motivos de un alta que no prosperó", () => {
  it("cada uno tiene un texto propio y ninguno es técnico", () => {
    const texts = (["denied", "dismissed", "no-worker", "failed"] as const).map(subscribeFailureMessage)
    expect(new Set(texts).size).toBe(4)
    for (const text of texts) expect(text).not.toMatch(/undefined|Error|exception/i)
  })
})
