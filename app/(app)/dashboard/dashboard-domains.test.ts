import { describe, expect, it } from "vitest"
import { SYSTEM_PERMISSIONS, SYSTEM_ROLE_PERMISSIONS, SYSTEM_ROLES } from "@/lib/auth/system-rbac"
import { DASHBOARD_DOMAINS, domainIsVisible, orderDashboardDomains } from "./dashboard-domains"

/**
 * El orden lo decide el **perfil de permisos**, no el slug del rol: los slugs se
 * editan en `/admin/roles` y la pantalla no puede depender de esa lista.
 */

// Permisos reales de `jefa_chome` que tocan el tablero (modules/*/manifest.ts).
const JEFATURA = [
  "requests:view_all", "purchasing:view", "approvals:approve", "receiving:view",
  "warehouse:view_stock", "deliveries:view",
  "prevention:pdtp:view", "prevention:incidents:view", "prevention:capa:view",
  "prevention:indicadores:view", "prevention:legal:view",
  "prevention:docs:view", "prevention:training:view", "ppa:view",
  "combustibles:view", "flota:view",
  "prevention:inspections:view", "prevention:permits:view", "prevention:cphs:view",
]

const PREVENCIONISTA_FAENA = [
  "prevention:pdtp:view", "prevention:capa:view", "prevention:epp:view",
  "prevention:inspections:view", "warehouse:view_stock", "receiving:view",
]

const SOLICITANTE = ["requests:view_own"]

describe("orderDashboardDomains", () => {
  it("a quien mira la plata le abre con gasto: Finanzas y Adquisiciones primero", () => {
    const keys = orderDashboardDomains(JEFATURA).map((domain) => domain.key)
    expect(keys).toEqual(["finanzas", "adquisiciones", "flota", "bodega", "prevencion", "terreno", "gobernanza"])
  })

  it("sin permiso de compras abre por prevención", () => {
    const keys = orderDashboardDomains(PREVENCIONISTA_FAENA).map((domain) => domain.key)
    expect(keys[0]).toBe("prevencion")
    expect(keys).not.toContain("flota")
    expect(keys).not.toContain("finanzas")
  })

  // Ordena, no decide visibilidad: eso ya lo hizo `domainIsVisible`.
  it("omite los dominios que el rol no puede ver", () => {
    const keys = orderDashboardDomains(SOLICITANTE).map((domain) => domain.key)
    expect(keys).toEqual(["adquisiciones"])
  })

  it("sin permisos no hay secciones", () => {
    expect(orderDashboardDomains([])).toEqual([])
  })

  /*
   * `purchasing:view` no sólo reordena: también **hace visible** Finanzas, que
   * lo declara entre sus permisos. Por eso los dos perfiles ya no tienen los
   * mismos dominios, y la comparación se hace sobre el resto.
   */
  it("un permiso de dinero cambia por dónde abre el tablero", () => {
    const base = ["requests:view_all", "prevention:pdtp:view", "combustibles:view", "warehouse:view_stock"]
    const sinPlata = orderDashboardDomains(base).map((d) => d.key)
    const conPlata = orderDashboardDomains([...base, "purchasing:view"]).map((d) => d.key)

    expect(sinPlata[0]).toBe("prevencion")
    expect(conPlata[0]).toBe("finanzas")
    expect(sinPlata).not.toContain("finanzas")
    // Los mismos dominios salvo el que el permiso nuevo destrabó.
    expect([...conPlata].filter((key) => key !== "finanzas").sort()).toEqual([...sinPlata].sort())
  })
})

/**
 * INI-09: los rótulos de Inicio son los del sidebar donde el contenido mapea
 * (ver el cuadro de `dashboard-domains.ts`); los slugs no cambian.
 */
describe("nombres de las vistas por área", () => {
  it("usa el término del sidebar donde existe uno", () => {
    expect(DASHBOARD_DOMAINS.flota.shortTitle).toBe("Control operacional")
    expect(DASHBOARD_DOMAINS.bodega.shortTitle).toBe("Bodega")
    expect(DASHBOARD_DOMAINS.prevencion.shortTitle).toBe("Prevención")
    expect(DASHBOARD_DOMAINS.adquisiciones.shortTitle).toBe("Adquisiciones")
  })

  it("no quedan los nombres del código que ningún menú usa", () => {
    const titles = Object.values(DASHBOARD_DOMAINS).flatMap((d) => [d.title, d.shortTitle])
    for (const legacy of ["Flota", "Terreno", "Gobernanza", "Flota y combustible", "Prevención y SST"]) {
      expect(titles, legacy).not.toContain(legacy)
    }
  })

  it("cada vista trae una descripción de una línea para el menú", () => {
    for (const domain of Object.values(DASHBOARD_DOMAINS)) {
      expect(domain.description.length).toBeGreaterThan(10)
      expect(domain.description).not.toContain("\n")
    }
  })

  it("los rótulos no se repiten", () => {
    const shorts = Object.values(DASHBOARD_DOMAINS).map((d) => d.shortTitle)
    expect(new Set(shorts).size).toBe(shorts.length)
  })
})

describe("domainIsVisible", () => {
  it("basta un permiso del dominio", () => {
    expect(domainIsVisible(DASHBOARD_DOMAINS.flota, ["flota:view"])).toBe(true)
    expect(domainIsVisible(DASHBOARD_DOMAINS.flota, ["requests:view_own"])).toBe(false)
  })

  it("cada dominio declara al menos un permiso, o sería invisible siempre", () => {
    for (const domain of Object.values(DASHBOARD_DOMAINS)) {
      expect(domain.permissions.length).toBeGreaterThan(0)
    }
  })

  it("las anclas son únicas: el índice navega por ellas", () => {
    const anchors = Object.values(DASHBOARD_DOMAINS).map((d) => d.anchor)
    expect(new Set(anchors).size).toBe(anchors.length)
  })
})

/**
 * Finanzas absorbe **las dos direcciones del dinero**: la venta, que sólo vivía
 * en `/facturacion` sin presencia en el tablero, y la compra, repartida hasta
 * ahora entre Adquisiciones y Flota.
 */
describe("dominio Finanzas", () => {
  it("a quien mira la plata le abre por Finanzas, antes que Adquisiciones", () => {
    const keys = orderDashboardDomains([...JEFATURA, "billing:view"]).map((d) => d.key)
    expect(keys[0]).toBe("finanzas")
    expect(keys.indexOf("finanzas")).toBeLessThan(keys.indexOf("adquisiciones"))
  })

  it("`purchasing:view` solo ya abre Finanzas: el gasto también es plata", () => {
    expect(orderDashboardDomains(["purchasing:view"]).map((d) => d.key)).toContain("finanzas")
  })

  it("`billing:view` solo también, sin ningún permiso de compra", () => {
    expect(orderDashboardDomains(["billing:view"]).map((d) => d.key)).toEqual(["finanzas"])
  })

  it("el costo de combustible sólo abre Finanzas junto con el permiso base", () => {
    expect(orderDashboardDomains(["combustibles:view_costs"]).map((d) => d.key)).not.toContain("finanzas")
    expect(orderDashboardDomains(["combustibles:view"]).map((d) => d.key)).not.toContain("finanzas")
    expect(orderDashboardDomains(["combustibles:view", "combustibles:view_costs"]).map((d) => d.key)).toContain("finanzas")
  })

  it("sin ningún permiso de dinero, Finanzas no existe", () => {
    const keys = orderDashboardDomains(["prevention:pdtp:view", "warehouse:view_stock"]).map((d) => d.key)
    expect(keys).not.toContain("finanzas")
  })
})

/**
 * GR-1 (D48, 2026-12-14): la subgerencia de operaciones abre por Control operacional; el resto de los roles de
 * sistema conserva el orden que tenía. El perfil se decide por permiso (flota + combustible + OT de todas las
 * faenas, sin dinero), no por el slug del rol.
 */
describe("perfil de supervisión operacional (OPS_FIRST)", () => {
  const SUBGERENCIA = [
    "flota:view", "combustibles:view", "mant:ot:view_all",
    "prevention:pdtp:view", "prevention:constancias:view", "operations:view_work",
  ]

  it("abre por Control operacional y deja el PDTP después", () => {
    const keys = orderDashboardDomains(SUBGERENCIA).map((domain) => domain.key)
    expect(keys).toEqual(["flota", "prevencion"])
  })

  it("necesita los tres permisos: sin uno cae al orden de prevención", () => {
    for (const faltante of ["flota:view", "combustibles:view", "mant:ot:view_all"]) {
      const keys = orderDashboardDomains(SUBGERENCIA.filter((permission) => permission !== faltante)).map((domain) => domain.key)
      expect(keys[0], faltante).toBe("prevencion")
    }
  })

  it("un permiso de dinero lo devuelve a MONEY_FIRST", () => {
    expect(orderDashboardDomains([...SUBGERENCIA, "purchasing:view"]).map((domain) => domain.key)[0]).toBe("finanzas")
  })

  // No regresión: orden por rol de sistema con los grants por defecto (medido el 2026-12-14 antes de GR-1).
  const ORDEN_POR_ROL: Record<string, string> = {
    administrador: "finanzas,adquisiciones,flota,bodega,prevencion,terreno,gobernanza",
    jefa_chome: "finanzas,adquisiciones,flota,bodega,prevencion,terreno,gobernanza",
    secretaria: "finanzas,adquisiciones,bodega",
    prevencionista: "prevencion,terreno,gobernanza,adquisiciones,bodega",
    solicitante_faena: "adquisiciones,flota,bodega",
    prevencionista_faena: "prevencion,terreno,gobernanza,adquisiciones,flota,bodega",
    jefe_mantencion: "finanzas,adquisiciones,flota,bodega,prevencion,terreno",
    conductor_lider: "",
    admin_contrato: "finanzas,adquisiciones,flota,bodega,prevencion,terreno,gobernanza",
    jefe_terreno: "prevencion,terreno,gobernanza,adquisiciones,bodega",
    supervisor_terreno: "prevencion,terreno,gobernanza,adquisiciones",
    cphs: "prevencion,terreno,gobernanza,bodega",
    gerente_legal_rrhh: "prevencion",
    subgerente_operaciones: "flota,prevencion",
    mecanico: "",
    supervisor_mantencion: "adquisiciones",
    aprobador_np: "",
    tecnico_ti: "",
    trabajador: "",
  }

  it("ningún otro rol de sistema cambia de orden", () => {
    const nombreDe = new Map(SYSTEM_PERMISSIONS.map((permission) => [permission.id, permission.name]))
    const real: Record<string, string> = {}
    for (const role of SYSTEM_ROLES) {
      const permisos = SYSTEM_ROLE_PERMISSIONS.filter((grant) => grant.roleId === role.id).map((grant) => nombreDe.get(grant.permissionId)!)
      real[role.name] = orderDashboardDomains(permisos).map((domain) => domain.key).join(",")
    }
    expect(real).toEqual(ORDEN_POR_ROL)
  })
})
