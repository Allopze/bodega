/**
 * Rutas que el proxy deja pasar sin sesión. Vive fuera de `proxy.ts` para que
 * la lista se pueda probar sin levantar Auth.js.
 *
 * NOTE: se lista "/api/backups/config" y NO "/api/backups". El cotejo es por
 * prefijo, así que el prefijo corto habría abierto también `/status`, que se
 * protege por sesión y permiso. Sólo `config` se
 * autentica con CRON_SECRET —la consume el backup-scheduler—, así que sólo
 * ella puede prescindir de la sesión.
 */
export const PUBLIC_PATHS = [
  "/login", "/registro", "/recuperar", "/api/auth", "/api/health",
  "/api/cron",
  "/api/backups/config",
  "/ppa",
  "/tae", "/api/tae/access", "/api/tae/submit", "/api/tae/identity",
  // CAP-002/PER-002: "/acuse" es la vía de acuse sin cuenta (capacitación y
  // AST de permiso). La credencial es el token HMAC de la propia URL, que el
  // servicio verifica; el panel autenticado sigue viviendo bajo /prevencion.
  "/acuse",
  // PRV-15 (auditoría 2026-09-28): el canal público de reporte de incidentes
  // (INC-001) se diseñó sin sesión, con cuota por IP, para que un trabajador
  // sin cuenta pueda reportar un cuasi accidente. Faltaba aquí y el proxy lo
  // mandaba al login.
  "/reportar-incidente",
  // Shell estático del trabajo sin conexión RE-20: sin sesión no puede traer
  // nada del servidor; sólo muestra lo que ya guardó este equipo (IndexedDB).
  "/prevencion/incidentes/re20-offline",
  // App del mecánico: la sincronización autentica con la credencial de
  // dispositivo (Bearer) dentro de cada handler, porque la cola de una tablet
  // compartida se envía con la credencial de su autor aunque la sesión del
  // navegador sea de otra persona o haya expirado. Sólo estas rutas: el
  // resto de /api/mantencion exige sesión en el proxy.
  "/api/mantencion/sync/catalogo", "/api/mantencion/sync/fotos", "/api/mantencion/sync/registros",
  "/api/mantencion/sync/taller", "/api/mantencion/sync/observaciones", "/api/mantencion/sync/ot",
  "/api/mantencion/sync/historial", "/api/mantencion/sync/notas-pedido", "/api/mantencion/sync/solicitudes",
  // Versión publicada: la app la compara con la suya y se actualiza sola (Bearer, como el resto de /sync).
  "/api/mantencion/sync/version",
  // Renovación deslizante de la credencial del dispositivo (M11): también Bearer dentro del handler.
  "/api/mantencion/sync/renovar",
  // Avisos al teléfono de la app del mecánico (web push): alta y baja de la suscripción con la credencial de
  // dispositivo (Bearer) dentro del handler, igual que /sync. La suscripción nace y muere con esa credencial.
  "/api/mantencion/push",
  // Login propio de la app del mecánico: la app instalada en el teléfono entra
  // por aquí y no por el login de escritorio. Sólo el formulario, sin datos.
  "/m/mantencion/entrar",
  // Lo mismo para `/mi`, la app de vacaciones y permisos: sólo el formulario.
  "/mi/entrar",
  // Aviso de estado de las apps del teléfono (PPA, Mantención, TAE): PPA y TAE
  // no tienen sesión. El cotejo es por prefijo (cubre también `/api/pwa/aviso/…`,
  // que no existe). La ruta lleva cuota por IP y por teléfono, rechazo de
  // peticiones de otro sitio, esquema estricto y cuerpo acotado; no devuelve datos.
  "/api/pwa/aviso",
] as const

export function matchesRoutePrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((prefix) => matchesRoutePrefix(pathname, prefix))
}
