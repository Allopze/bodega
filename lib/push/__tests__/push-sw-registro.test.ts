import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"

/**
 * El service worker de avisos de la plataforma (alcance «/») no puede bloquearse ni chocar con los otros (AV-6):
 *  1. Su descarga: `proxy.ts` reescribe la CSP de cada página, pero su matcher excluye los archivos con extensión, así
 *     que `/push-sw.js` se sirve estático, sin sesión y sin CSP propia.
 *  2. Su registro: la CSP de las páginas no define `worker-src` ni `child-src`; un worker cae bajo `script-src 'self'`.
 *  3. Su alcance: es el más general, y cada worker de una ruta propia (PPA, TAE, RE-20, la app del mecánico) manda en
 *     la suya porque el navegador elige el de alcance más específico.
 */

// `proxy.ts` ejecuta `auth(handler)` al cargarse: se simula para leer sólo su configuración (`config.matcher`).
vi.mock("@/lib/auth/auth", () => ({ auth: (handler: unknown) => handler }))
vi.mock("@/lib/services/module-toggles", () => ({
  getNavigationToggleState: vi.fn(),
  MODULE_TOGGLE_RECOVERY_PATH: "/admin/modulos",
  resolveModuleRoute: vi.fn(),
  routeIsEnabled: vi.fn(),
}))

const { config } = await import("@/proxy")
const { createCspHeader } = await import("@/lib/security/csp")
const { PLATFORM_PUSH_SW_SCOPE, PLATFORM_PUSH_SW_URL } = await import("@/lib/push/client")
const { SW_SCOPE: MANT_SCOPE, SW_URL: MANT_URL } = await import("@/lib/mantencion/client/pwa")
const { RE20_SW_SCOPE } = await import("@/components/pwa/re20-pwa-register")

/** Un patrón de `config.matcher` como expresión: Next lo compila con path-to-regexp; para estos patrones basta anclarlo. */
const asRegex = (pattern: string) => new RegExp(`^${pattern}$`)
const matcherCovers = (pathname: string) => config.matcher.some((pattern) => asRegex(pattern.replace(/:path\*/, ".*")).test(pathname))

describe("descarga del service worker de avisos", () => {
  it("el proxy no intercepta los workers: se sirven estáticos, sin redirigir al login ni reescribir la CSP", () => {
    for (const worker of [PLATFORM_PUSH_SW_URL, MANT_URL, "/sw.js", "/re20-sw.js", "/tae-sw.js"]) {
      expect(matcherCovers(worker)).toBe(false)
    }
    // Y sí intercepta las páginas, para que el control de abajo tenga sentido.
    for (const page of ["/dashboard", "/prevencion/ppa/ppa-1", "/m/mantencion"]) expect(matcherCovers(page)).toBe(true)
  })

  it("el archivo existe donde se registra", () => {
    expect(PLATFORM_PUSH_SW_URL).toBe("/push-sw.js")
    expect(readFileSync(join(process.cwd(), "public", PLATFORM_PUSH_SW_URL), "utf8")).toContain("showNotification")
  })
})

describe("registro del service worker de avisos bajo la CSP", () => {
  const csp = createCspHeader("nonce-de-prueba", { isDev: false, sentryDsn: "", mapStyleUrl: null })
  const directive = (name: string) => csp.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `))

  it("no define `worker-src` ni `child-src`: el worker cae bajo `script-src`, que admite el propio origen", () => {
    expect(directive("worker-src")).toBeUndefined()
    expect(directive("child-src")).toBeUndefined()
    expect(directive("script-src")).toContain("'self'")
    expect(directive("default-src")).toBe("default-src 'self'")
  })

  it("el aviso push no necesita `connect-src`: lo entrega el servicio de push del navegador, no la página", () => {
    expect(directive("connect-src")).not.toMatch(/googleapis|mozilla|apple|windows/)
  })
})

describe("alcance frente a los demás workers", () => {
  it("el de avisos es «/»: lo más general, y el único con ese alcance", () => {
    expect(PLATFORM_PUSH_SW_SCOPE).toBe("/")
    const others = [MANT_SCOPE, RE20_SW_SCOPE]
    for (const file of ["components/pwa/pwa-register.tsx", "components/pwa/tae-pwa-register.tsx"]) {
      const scope = /scope:\s*"([^"]+)"/.exec(readFileSync(join(process.cwd(), file), "utf8"))?.[1]
      expect(scope, file).toBeTruthy()
      others.push(scope!)
    }
    expect(others.sort()).toEqual(["/m/mantencion", "/ppa", "/prevencion/incidentes/", "/tae"])
    for (const scope of others) {
      // Más específicos que «/»: el navegador les asigna sus páginas.
      expect(scope.startsWith(PLATFORM_PUSH_SW_SCOPE) && scope !== PLATFORM_PUSH_SW_SCOPE).toBe(true)
    }
  })

  it("nada de lo que hay en la plataforma retira registros de otros workers por nombre de archivo ajeno", () => {
    // RE-20 sólo retira SU worker cuando quedó registrado con alcance «/»: el de avisos no se llama así.
    const re20 = readFileSync(join(process.cwd(), "components/pwa/re20-pwa-register.tsx"), "utf8")
    expect(re20).toContain('endsWith("/re20-sw.js")')
    expect(PLATFORM_PUSH_SW_URL.endsWith("/re20-sw.js")).toBe(false)
  })
})
