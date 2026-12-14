import { describe, expect, it } from "vitest"
import { mechanicAppStateText } from "@/lib/mantencion/app-connection"

describe("mechanicAppStateText (AV-7)", () => {
  const now = new Date("2026-12-14T15:00:00Z")

  it("sin credencial vigente: «Sin app conectada»", () => {
    expect(mechanicAppStateText({ connected: false, lastUsedAt: null }, now)).toBe("Sin app conectada")
    // Una fecha vieja de una credencial que ya no sirve no cambia lo que importa: hoy la orden no le llega a la app.
    expect(mechanicAppStateText({ connected: false, lastUsedAt: "2026-12-01T10:00:00.000Z" }, now)).toBe("Sin app conectada")
  })

  it("con la app conectada, dice la última conexión en días de Chile", () => {
    expect(mechanicAppStateText({ connected: true, lastUsedAt: "2026-12-11T15:00:00.000Z" }, now)).toBe("App conectada · última conexión hace 3 días")
    expect(mechanicAppStateText({ connected: true, lastUsedAt: "2026-12-13T18:00:00.000Z" }, now)).toBe("App conectada · última conexión ayer")
    expect(mechanicAppStateText({ connected: true, lastUsedAt: "2026-12-14T12:00:00.000Z" }, now)).toBe("App conectada · última conexión hoy")
  })

  it("conectada pero sin sincronizar todavía, lo dice; sin el dato, no dice nada", () => {
    expect(mechanicAppStateText({ connected: true, lastUsedAt: null }, now)).toBe("App conectada · todavía no sincroniza")
    expect(mechanicAppStateText(undefined, now)).toBeNull()
  })
})
