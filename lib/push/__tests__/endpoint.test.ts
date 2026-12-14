import { describe, expect, it } from "vitest"
import { isAllowedPushEndpoint, pushEndpointHost } from "@/lib/push/endpoint"

describe("lista blanca de endpoints de push (SSRF)", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:APA91bE",
    "https://web.push.apple.com/QGxhbG8",
    "https://api.push.apple.com/3/device/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
    "https://FCM.GoogleAPIs.com/fcm/send/x",
  ])("acepta %s", (endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(true)
  })

  it.each([
    ["http en vez de https", "http://fcm.googleapis.com/fcm/send/x"],
    ["un host interno", "https://localhost/push"],
    ["la metadata de la nube", "https://169.254.169.254/latest/meta-data"],
    ["una IP privada", "https://10.0.0.5/x"],
    ["un host cualquiera", "https://evil.example/fcm/send/x"],
    ["un host que sólo contiene el nombre", "https://fcm.googleapis.com.evil.example/x"],
    ["un prefijo pegado al dominio", "https://evilpush.apple.com/x"],
    ["el dominio base sin subdominio", "https://push.apple.com/x"],
    ["otro dominio de Windows", "https://notify.windows.com.evil.example/x"],
    ["credenciales en la URL", "https://user:pass@fcm.googleapis.com/fcm/send/x"],
    ["un puerto distinto de 443", "https://fcm.googleapis.com:8443/fcm/send/x"],
    ["un esquema que no es web", "ftp://fcm.googleapis.com/x"],
    ["texto que no es una URL", "no-es-una-url"],
    ["vacío", ""],
  ])("rechaza %s", (_name, endpoint) => {
    expect(isAllowedPushEndpoint(endpoint)).toBe(false)
  })

  it("rechaza lo que no es texto y lo demasiado largo", () => {
    expect(isAllowedPushEndpoint(undefined)).toBe(false)
    expect(isAllowedPushEndpoint(42)).toBe(false)
    expect(isAllowedPushEndpoint(`https://fcm.googleapis.com/fcm/send/${"a".repeat(3000)}`)).toBe(false)
  })

  it("para el log entrega sólo el host, nunca el resto del endpoint", () => {
    expect(pushEndpointHost("https://fcm.googleapis.com/fcm/send/secreto")).toBe("fcm.googleapis.com")
    expect(pushEndpointHost("basura")).toBe("(endpoint inválido)")
  })
})
