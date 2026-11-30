import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Session } from "next-auth"
import { registry } from "@/modules/registry"

const { auth, toggles } = vi.hoisted(() => ({ auth: vi.fn(), toggles: vi.fn() }))

// `redirect` de Next lanza una excepción de control: aquí se convierte en el destino para leerlo.
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRIGE ${url}`)
  },
}))
vi.mock("@/lib/auth/auth", () => ({ auth }))
vi.mock("@/lib/auth/can", () => ({
  can: (session: Session | null, permission: string) => session?.user?.permissions?.includes(permission) ?? false,
}))
vi.mock("@/lib/services/module-toggles", () => ({ getNavigationToggleState: toggles }))

import MantencionIndexPage from "./page"

function sesion(permissions: string[]): Session {
  return {
    expires: "2026-12-31T00:00:00.000Z",
    user: { id: "u-1", name: "Persona de prueba", email: "prueba@example.test", roles: [], permissions, worksiteIds: [], primaryWorksiteId: null, avatarColor: null, isActive: true, isGlobal: false },
  } as Session
}

const TODOS_ENCENDIDOS = {
  enabledModuleIds: new Set(registry.map((modulo) => modulo.id)),
  disabledSubmoduleHrefs: new Set<string>(),
}

/** Destino de la redirección de `/mantencion` para una sesión con estos permisos (o `null` si la página no redirige). */
async function destinoDe(permissions: string[] | null): Promise<string | null> {
  auth.mockResolvedValueOnce(permissions ? sesion(permissions) : null)
  try {
    await MantencionIndexPage()
    return null
  } catch (error) {
    const mensaje = (error as Error).message
    return mensaje.startsWith("REDIRIGE ") ? mensaje.slice("REDIRIGE ".length) : null
  }
}

describe("/mantencion (UI-NAV-2): la entrada del módulo no manda a «Prohibido» a quien ve un ítem del menú", () => {
  beforeEach(() => {
    auth.mockReset()
    toggles.mockReset()
    toggles.mockResolvedValue(TODOS_ENCENDIDOS)
  })

  it("sin sesión va al ingreso", async () => {
    expect(await destinoDe(null)).toBe("/login")
  })

  it("quien ve todas las faenas va al Panel, como antes", async () => {
    expect(await destinoDe(["mant:records:view_all"])).toBe("/mantencion/panel")
  })

  it("el mecánico (sólo lo propio) va a Registros, como antes", async () => {
    expect(await destinoDe(["mant:records:view_own"])).toBe("/mantencion/registros")
  })

  it("administración de contrato, que sólo ve OT, va a Órdenes de trabajo, como antes", async () => {
    expect(await destinoDe(["mant:ot:view_worksite"])).toBe("/mantencion/ot")
  })

  it("con Registros y ejecución de OT sigue ganando Registros: el orden de prioridad no cambia", async () => {
    expect(await destinoDe(["mant:records:view_own", "mant:ot:execute"])).toBe("/mantencion/registros")
  })

  it.each([
    ["ejecutar OT", "mant:ot:execute", "/mantencion/ot"],
    ["resolver notas de pedido", "mant:np:manage", "/mantencion/notas-pedido"],
    ["comprar notas de pedido", "mant:np:purchase", "/mantencion/notas-pedido"],
    ["catálogo de repuestos", "repuestos:catalog", "/mantencion/repuestos"],
    ["equipos (sólo gestión)", "mant:equipment:manage", "/mantencion/equipos"],
    ["pautas, dentro de Configuración", "mant:schedules:manage", "/mantencion/pautas"],
    ["app del mecánico, dentro de Configuración", "mant:devices:manage", "/mantencion/dispositivos"],
  ])("quien sólo tiene %s va a su ítem del menú", async (_nombre, permiso, esperado) => {
    const destino = await destinoDe([permiso])
    expect(destino).toBe(esperado)
    expect(destino).not.toBe("/forbidden")
  })

  it("sin ningún permiso de Mantención va a Prohibido", async () => {
    expect(await destinoDe(["flota:view"])).toBe("/forbidden")
  })

  it("un módulo apagado no se ofrece: el catálogo de repuestos con `repuestos` apagado va a Prohibido", async () => {
    toggles.mockResolvedValue({
      enabledModuleIds: new Set(registry.map((modulo) => modulo.id).filter((id) => id !== "repuestos")),
      disabledSubmoduleHrefs: new Set<string>(),
    })
    expect(await destinoDe(["repuestos:catalog"])).toBe("/forbidden")
  })

  it("si no se puede leer el estado de los módulos, el menú se toma completo, como en el layout", async () => {
    toggles.mockRejectedValueOnce(new Error("lectura caída"))
    expect(await destinoDe(["repuestos:catalog"])).toBe("/mantencion/repuestos")
  })
})
