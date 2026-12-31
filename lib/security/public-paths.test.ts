import { describe, expect, it } from "vitest"
import { isPublicPath } from "./public-paths"

describe("rutas públicas del proxy", () => {
  // PRV-15 (auditoría 2026-09-28): el canal de reporte de incidentes es sin sesión.
  it("deja pasar el reporte público de incidentes", () => {
    expect(isPublicPath("/reportar-incidente")).toBe(true)
    expect(isPublicPath("/reportar-incidente/gracias")).toBe(true)
  })

  it("no abre el módulo de incidentes autenticado", () => {
    expect(isPublicPath("/prevencion/incidentes")).toBe(false)
    expect(isPublicPath("/reportar-incidentes-admin")).toBe(false)
  })

  // El shell offline RE-20 es estático: descifra en el cliente y no consulta
  // datos al servidor. Abrirlo no puede abrir el resto de /prevencion/incidentes.
  // La app del mecánico es una PWA con login propio: sólo su pantalla de entrar
  // es pública; la app misma, sus registros y su API de jefatura exigen sesión.
  it("abre sólo el login de la app del mecánico, no la app", () => {
    expect(isPublicPath("/m/mantencion/entrar")).toBe(true)
    expect(isPublicPath("/m/mantencion")).toBe(false)
    expect(isPublicPath("/m/mantencion/entrar-x")).toBe(false)
    expect(isPublicPath("/mantencion/registros")).toBe(false)
  })

  it("abre sólo el ingreso de «Mi Chome», no lo de cada persona", () => {
    expect(isPublicPath("/mi/entrar")).toBe(true)
    for (const path of ["/mi", "/mi/entrar-x", "/mi/datos", "/mi/solicitudes/a-1"]) expect(isPublicPath(path), path).toBe(false)
  })

  // La consulta de versión de la app del mecánico se autentica con Bearer dentro del handler, como el resto de /sync.
  it("abre la consulta de versión de la app del mecánico y nada más de /api/mantencion", () => {
    expect(isPublicPath("/api/mantencion/sync/version")).toBe(true)
    expect(isPublicPath("/api/mantencion/sync/version-x")).toBe(false)
    expect(isPublicPath("/api/mantencion/dispositivo")).toBe(false)
    expect(isPublicPath("/api/mantencion")).toBe(false)
  })

  // M11: la renovación deslizante de la credencial se autentica con Bearer dentro del handler, como el resto de /sync.
  it("abre la renovación de la credencial del dispositivo, sin abrir rutas vecinas", () => {
    expect(isPublicPath("/api/mantencion/sync/renovar")).toBe(true)
    expect(isPublicPath("/api/mantencion/sync/renovar-x")).toBe(false)
    expect(isPublicPath("/api/mantencion/sync")).toBe(false)
  })

  // AV-5: las suscripciones push de la app del mecánico se autentican con Bearer dentro del handler.
  it("abre el alta y la baja de avisos al teléfono de la app del mecánico, sin abrir rutas vecinas", () => {
    expect(isPublicPath("/api/mantencion/push")).toBe(true)
    expect(isPublicPath("/api/mantencion/push-x")).toBe(false)
    expect(isPublicPath("/api/push")).toBe(false)
    expect(isPublicPath("/push-sw.js")).toBe(false)
  })

  // MEC-OT-REQ: el pedido de OT del mecánico se autentica con Bearer dentro del handler, como el resto de /sync.
  it("abre el envío de pedidos del mecánico a su jefatura y nada que cuelgue de él por error", () => {
    expect(isPublicPath("/api/mantencion/sync/solicitudes")).toBe(true)
    expect(isPublicPath("/api/mantencion/sync/solicitudes-x")).toBe(false)
  })

  // MEC-COR-4: anular el propio pedido de repuestos cuelga del envío de notas de pedido (se autentica con Bearer dentro del handler).
  it("abre la anulación del pedido propio, que cuelga de las notas de pedido, y no un hermano que no existe", () => {
    expect(isPublicPath("/api/mantencion/sync/notas-pedido/anular")).toBe(true)
    expect(isPublicPath("/api/mantencion/sync/notas-pedido-x/anular")).toBe(false)
  })

  it("abre sólo el shell offline RE-20, no los expedientes", () => {
    expect(isPublicPath("/prevencion/incidentes/re20-offline")).toBe(true)
    expect(isPublicPath("/prevencion/incidentes/re20-offline-x")).toBe(false)
    expect(isPublicPath("/prevencion/incidentes/inc-123")).toBe(false)
    expect(isPublicPath("/prevencion/incidentes/inc-123/re20/print")).toBe(false)
  })

  it("abre sólo la configuración de respaldos, no el resto de /api/backups", () => {
    expect(isPublicPath("/api/backups/config")).toBe(true)
    expect(isPublicPath("/api/backups/status")).toBe(false)
  })
})
