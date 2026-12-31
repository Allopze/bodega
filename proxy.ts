import { auth } from "@/lib/auth/auth"
import { CLIENT_PORTAL_HOME, isClientPortalPath, isClientPortalSession } from "@/lib/auth/client-portal"
import { dropEarlyRenewal } from "@/lib/auth/session-renewal"
import { isPublicPath, matchesRoutePrefix } from "@/lib/security/public-paths"
import type { NextAuthRequest } from "next-auth"
import { NextResponse, type NextRequest } from "next/server"
import { createCspHeader } from "@/lib/security/csp"
import { getNavigationToggleState, MODULE_TOGGLE_RECOVERY_PATH, resolveModuleRoute, routeIsEnabled } from "@/lib/services/module-toggles"
import { validOtParam } from "@/lib/mantencion/app-links"
import { verifyCronSecret } from "@/lib/security/cron-auth"
import { isCrossOriginMutation } from "@/lib/security/same-origin"

function withSecurityHeaders(response: NextResponse, csp: string) {
  response.headers.set("Content-Security-Policy", csp)
  // Cloudflare guarda por extensión (`/api/…/foto.jpg`) lo que no se le prohíba, y nada de lo que pasa por aquí es para todos.
  response.headers.set("CDN-Cache-Control", "no-store")
  return response
}

async function route(req: NextAuthRequest) {
  const { pathname } = req.nextUrl
  const isLoggedIn = !!req.auth
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64")
  // Sólo dos endpoints de archivos se incrustan, y sólo en el propio origen: el
  // detalle del documento SST (UIUX-64) y la inspección (planilla de origen)
  // previsualizan su PDF con un `<iframe>`. Las subrutas (`/version/...`,
  // `/expediente`, descargas en lote) siguen con `frame-ancestors 'none'`.
  const isFrameableDocument = /^\/api\/prevencion\/documentacion\/[^/]+$/.test(pathname)
    || /^\/api\/prevencion\/inspecciones\/documento\/[^/]+$/.test(pathname)
  const csp = createCspHeader(nonce, isFrameableDocument ? { frameAncestors: "'self'" } : {})
  const requestHeaders = new Headers(req.headers)
  requestHeaders.set("x-nonce", nonce)
  // Cabecera interna upstream: permite que layouts y Server Actions apliquen
  // el toggle de la ruta exacta sin confiar en un valor enviado por el cliente.
  requestHeaders.set("x-chome-pathname", pathname)
  requestHeaders.set("Content-Security-Policy", csp)

  // Public paths — no auth required
  // NOTE: "/ppa" es el formulario público del trabajador (sin login). El panel
  // autenticado vive en "/prevencion/ppa" y NO calza con este prefijo.
  // NOTE: "/tae" es la PWA pública de carga TAE (sin login, acceso por QR/token).
  // El panel autenticado vive en "/combustibles/tae" y NO calza con este prefijo.
  // Las rutas API públicas del formulario se listan explícitas (no "/api/tae"
  // completo) para que "/api/tae/evidence/[id]" —lectura privada de fotos—
  // siga exigiendo sesión también a nivel de proxy, no solo dentro del handler.
  // NOTE: "/api/cron" es público *para este proxy*, no para el mundo: cada una
  // de las rutas bajo ese prefijo empieza verificando CRON_SECRET con
  // comparación en tiempo constante (lib/security/cron-auth.ts) y responde 401
  // sin él. Sin esta línea el proxy las redirige al login con un 307 antes de
  // que el handler corra, y como un 307 no es error para `curl --fail` ni para
  // `wget` con redirecciones, los schedulers reportaban éxito sin ejecutar
  // nada. Al agregar una ruta nueva bajo /api/cron, verificar el secreto es
  // obligatorio: acá ya no hay sesión que la proteja.
  // La lista y su criterio viven en `lib/security/public-paths.ts`.
  if (isPublicPath(pathname)) {
    // Con sesión no hay nada que hacer en el login: `/` elige el destino según el rol. Con el enlace de una invitación
    // decide la página: en un equipo compartido, la sesión abierta puede ser de otra persona.
    if (isLoggedIn && (pathname === "/login" || (pathname === "/registro" && !req.nextUrl.searchParams.has("token")))) {
      return withSecurityHeaders(NextResponse.redirect(new URL("/", req.url)), csp)
    }
    // Los jobs son públicos sólo para que alcancen su verificador de secreto.
    // Consultar el toggle antes del secreto convertiría el 401 uniforme en un
    // oráculo de configuración; con secreto válido sí se bloquea centralmente.
    const isSecretProtectedAutomation = pathname.startsWith("/api/cron/") || pathname === "/api/backups/config"
    if (isSecretProtectedAutomation) {
      const secret = process.env.CRON_SECRET
      const secretIsValid = !!secret && verifyCronSecret(req.headers.get("authorization"), secret)
      if (secretIsValid && resolveModuleRoute(pathname)) {
        try {
          const state = await getNavigationToggleState()
          if (!routeIsEnabled(pathname, state)) {
            return withSecurityHeaders(NextResponse.json({ error: "Módulo inactivo" }, { status: 503 }), csp)
          }
        } catch {
          return withSecurityHeaders(NextResponse.json({ error: "No se pudo verificar el estado del módulo" }, { status: 503 }), csp)
        }
      }
    }
    return withSecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }), csp)
  }

  // All other paths require authentication
  if (!isLoggedIn) {
    // Las apps instalables tienen su propio login, dentro de su alcance: quien
    // las abre desde el teléfono no debe caer en el de la plataforma.
    const isMechanicApp = matchesRoutePrefix(pathname, "/m/mantencion")
    const loginUrl = new URL(isMechanicApp ? "/m/mantencion/entrar" : matchesRoutePrefix(pathname, "/mi") ? "/mi/entrar" : "/login", req.url)
    loginUrl.searchParams.set("callbackUrl", pathname)
    // El enlace profundo a una OT (`?ot=<id>`) sobrevive al login de la app del mecánico.
    const ot = isMechanicApp ? validOtParam(req.nextUrl.searchParams.get("ot")) : null
    if (ot) loginUrl.searchParams.set("ot", ot)
    return withSecurityHeaders(NextResponse.redirect(loginUrl), csp)
  }

  // M-02: una mutación a un route handler autenticado tiene que venir de la
  // propia plataforma. Las Server Actions ya verifican su origen en Next; los
  // handlers de `/api` no. Criterio en `lib/security/same-origin.ts`.
  if (pathname.startsWith("/api/") && isCrossOriginMutation({
    method: req.method,
    headers: req.headers,
    configuredOrigin: process.env.AUTH_URL ?? process.env.NEXTAUTH_URL,
  })) {
    return withSecurityHeaders(NextResponse.json({ error: "Origen no permitido" }, { status: 403 }), csp)
  }

  // Portal de mandantes: una persona de otra empresa sólo llega a lo suyo, pida lo que pida. El módulo apagado se lo
  // dice el propio portal: `/modulo-inactivo` vive en el marco interno.
  if (isClientPortalSession(req.auth)) {
    if (isClientPortalPath(pathname)) {
      return withSecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }), csp)
    }
    return withSecurityHeaders(pathname.startsWith("/api/")
      ? NextResponse.json({ error: "Sin permisos" }, { status: 403 })
      : NextResponse.redirect(new URL(CLIENT_PORTAL_HOME, req.url)), csp)
  }

  // Punto único de aplicación para TODO lo autenticado, páginas incluidas.
  //
  // No basta con hacerlo en app/(app)/layout.tsx: Next no vuelve a ejecutar un
  // layout compartido en una navegación RSC parcial, así que quien ya está
  // dentro de la app podía abrir la página de un módulo apagado sin recargar.
  // Tampoco basta con `/api/*`: los grupos (print) y (public) tienen su propio
  // layout. El proxy sí corre en cada request, incluidas las de RSC y las
  // Server Actions. Crons y APIs públicas se guardan dentro de cada handler,
  // después de su secreto/token.
  const recoveryDoor = matchesRoutePrefix(pathname, MODULE_TOGGLE_RECOVERY_PATH)
  if (!recoveryDoor && resolveModuleRoute(pathname)) {
    const isApi = pathname.startsWith("/api/")
    try {
      const state = await getNavigationToggleState()
      if (!routeIsEnabled(pathname, state)) {
        return withSecurityHeaders(isApi
          ? NextResponse.json({ error: "Módulo inactivo" }, { status: 503 })
          : NextResponse.redirect(new URL(`/modulo-inactivo?desde=${encodeURIComponent(pathname)}`, req.url)), csp)
      }
    } catch {
      // Fail-closed, pero recuperable: la puerta de recuperación quedó exenta
      // arriba, así que un fallo de lectura no deja la plataforma sin salida.
      return withSecurityHeaders(isApi
        ? NextResponse.json({ error: "No se pudo verificar el estado del módulo" }, { status: 503 })
        : NextResponse.redirect(new URL("/modulo-inactivo?estado=desconocido", req.url)), csp)
    }
  }

  return withSecurityHeaders(NextResponse.next({ request: { headers: requestHeaders } }), csp)
}

export default async function proxy(request: NextRequest) {
  let renewedAt: number | undefined
  const response = await auth((req) => {
    renewedAt = req.auth?.user.sessionRenewedAt
    return route(req)
  })(request, { params: Promise.resolve({}) })
  if (response) dropEarlyRenewal(response, renewedAt)
  return response
}

export const config = {
  matcher: [
    // Las descargas API pueden terminar en `.pdf`/`.jpg`; deben atravesar el
    // proxy aunque el matcher general excluya archivos estáticos.
    "/api/:path*",
    /*
     * Match all request paths except:
     * - _next internals (static files, image optimization, HMR)
     * - favicon.ico
     * - public folder files
     */
    "/((?!_next|favicon.ico|.*\\..*).*)",
  ],
}
