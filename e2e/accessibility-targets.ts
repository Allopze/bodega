import { discoverRoutePatterns } from "../scripts/capture-route-inventory"

/**
 * Alcance y configuración de la auditoría automática de accesibilidad.
 *
 * Vive fuera del `.spec` para que sea verificable sin navegador: el contrato
 * que protege —qué se audita y con qué reglas— es exactamente lo que la
 * auditoría interna encontró roto, y no puede depender de correr Playwright
 * para detectar una regresión (`e2e/accessibility-targets.test.ts`).
 */

export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] as const

/**
 * UX-001 (auditoría 2026-09-14): la suite desactivaba `color-contrast` con el
 * comentario "audited separately in AUDITORIA.md". El contraste es, junto al
 * foco, lo que más se rompe al tocar estilos, y era el único criterio que la
 * suite decidía no mirar: un cambio de token podía degradarlo sin que fallara
 * ninguna prueba.
 *
 * La lista queda **vacía a propósito**. Cualquier excepción futura se escribe
 * acá con su motivo; la prueba de acompañamiento exige que `color-contrast`
 * nunca vuelva a esta lista.
 *
 * La paleta declarada en `app/globals.css` cumple AA en los pares que el
 * sistema realmente usa (texto sobre superficie y cada `*-ink` sobre su
 * `*-tint`), y esa comprobación se automatizó también sin navegador en la
 * misma prueba: los tres tokens sólidos que no alcanzan 4.5:1 contra blanco
 * —`signal`, `warning` y `accent`— no se usan como fondo de texto en ninguna
 * pantalla, sólo como relleno de íconos y bordes.
 */
export const AXE_DISABLED_RULES: readonly string[] = []

export interface AccessibilityTarget {
  /** URL concreta que visita la suite. */
  path: string
  /** Patrón del App Router del que sale (clave de cobertura). */
  pattern: string
  /** Nombre del caso de prueba. */
  name: string
  /** `false` = se visita sin sesión. */
  auth: boolean
}

/**
 * UX-002: rutas que el inventario descubre y la auditoría **no** visita, cada
 * una con su motivo. Es la única lista escrita a mano que queda, y la prueba
 * exige que toda entrada corresponda a una ruta real: una exclusión huérfana
 * es un error, no un comentario que envejece en silencio.
 */
export const EXCLUDED_ROUTES: Record<string, string> = {
  // Redirección pura hacia `/dashboard` o `/login`: no pinta interfaz propia.
  "/": "Redirección de entrada; no renderiza interfaz auditable.",
  // El portal sólo se abre con la cuenta de un mandante. Con la de esta suite, que es de Chome, redirige: se auditaría
  // otra pantalla y el informe diría que la cubierta es ésta.
  "/portal": "La audita `portal-mandantes.spec.ts` con la cuenta de un mandante.",
  "/portal/operacion": "La audita `portal-mandantes.spec.ts` con la cuenta de un mandante.",
  "/portal/personal": "La audita `portal-mandantes.spec.ts` con la cuenta de un mandante.",
  "/portal/seguridad": "La audita `portal-mandantes.spec.ts` con la cuenta de un mandante.",
  "/portal/informes": "La audita `portal-mandantes.spec.ts` con la cuenta de un mandante.",
}

/**
 * URL concreta para los patrones que no se pueden visitar tal cual: rutas
 * dinámicas con su fixture del sembrado E2E, y pantallas que exigen un
 * parámetro de consulta para mostrar contenido.
 *
 * Los ids son los mismos que ya usaba la suite antes de esta corrección, más
 * los del sembrado de `scripts/axe-audit.ts`. No se inventan fixtures nuevos:
 * un patrón dinámico sin entrada acá simplemente no se audita, y la prueba lo
 * reporta como deuda visible en vez de esconderlo.
 */
export const ROUTE_URL_OVERRIDES: Record<string, string> = {
  "/recepcion/nueva": "/recepcion/nueva?oc=po-audit-1",
  "/compras/[id]/print": "/compras/oc-e2e/print",
  "/entregas/[id]/print": "/entregas/del-e2e/print",
  "/sst/[id]/print": "/sst/sst-eval-e2e/print",
  "/prevencion/pdtp/[programId]/habilitacion": "/prevencion/pdtp/pdtp-prog-e2e/habilitacion",
  // MIPER vigente sembrada con un riesgo y dos medidas: la estructura de la
  // matriz. La tarea, el editor y la ficha los recorre `accessibility.spec.ts`
  // aparte, porque son estados de la URL de esta misma ruta (A2, fila 17).
  "/prevencion/miper/[id]": "/prevencion/miper/riskmatrix-controles-e2e",
  // La ficha de una medida: el control sembrado en esa misma MIPER, el que usa
  // `prevencion-miper-controles.spec.ts`.
  "/prevencion/miper/controles/[id]": "/prevencion/miper/controles/riskcontrol-activo-e2e",
  // El equipo de combustible sembrado, en la ficha única del vehículo (crítica 2026-11-15): su
  // Resumen y sus pestañas. `/combustibles/consumo/equipos/[id]` y `/mantencion/equipos/[id]` sólo
  // redirigen ahí. Las demás fichas de Combustible (carga, estado de cuenta, archivo) no tienen
  // registro sembrado: las audita `combustibles-rediseno.spec.ts` con datos propios.
  "/flota/[id]": "/flota/fuel-veh-e2e",
  "/flota/[id]/flota": "/flota/fuel-veh-e2e/flota",
  "/flota/[id]/mantencion": "/flota/fuel-veh-e2e/mantencion",
  "/flota/[id]/combustible": "/flota/fuel-veh-e2e/combustible",
  // Un repuesto del catálogo sembrado, con id fijo (`REPUESTOS_CATALOGO_E2E.vehiclePart` en
  // `e2e/fixtures/repuestos-catalogo-setup.ts`). La prueba lo compara con ese fixture.
  "/mantencion/repuestos/[id]": "/mantencion/repuestos/rpt-e2e-filtro",
}

/**
 * UI-TRV-13e: las seis fichas dinámicas de Mantención y cómo se auditan.
 *
 * - `auditada`: la URL concreta sale de un fixture con id fijo y entra en `ROUTE_URL_OVERRIDES`.
 * - `parcial`: hay URL fija, pero no muestra la ficha con datos de Mantención (ver `motivo`).
 * - `pendiente`: el sembrado E2E no deja ningún id fijo; se queda como deuda visible
 *   (`dynamicRoutesWithoutFixture`). Si alguien le da URL, pasa a `auditada`: la prueba lo exige.
 *
 * No se inventa ningún fixture aquí: el sembrado vive en `e2e/setup-db.ts` y en
 * `e2e/fixtures/mantencion-setup.ts`, fuera de este módulo.
 */
export const FICHAS_MANTENCION: Record<string, { estado: "auditada" | "parcial" | "pendiente"; motivo: string }> = {
  "/mantencion/ot/[id]": {
    estado: "pendiente",
    motivo: "Las OT de las specs nacen con UUID al azar; el sembrado global no deja ninguna.",
  },
  "/mantencion/notas-pedido/[id]": {
    estado: "pendiente",
    motivo: "Las notas de las specs nacen con randomUUID() en sus helpers; el sembrado global no deja ninguna.",
  },
  "/mantencion/registros/[id]": {
    estado: "pendiente",
    motivo: "Los registros de las specs se toman de la propia página o nacen con randomUUID(); no hay id fijo.",
  },
  "/flota/[id]/mantencion": {
    estado: "parcial",
    motivo: "Es la pestaña Mantención de la ficha del vehículo, que `/mantencion/equipos/[id]` redirige. El vehículo fijo (`fuel-veh-e2e`) no tiene perfil de Mantención: audita el estado «no está en el plan de mantención», no la hoja de vida.",
  },
  "/mantencion/pautas/[id]": {
    estado: "pendiente",
    motivo: "La pauta del sembrado recibe un id al azar (`nanoid`); `p-camiones` es la clave del JSON, no el id de la fila.",
  },
  "/mantencion/repuestos/[id]": {
    estado: "auditada",
    motivo: "Producto del catálogo sembrado con id fijo (`seedRepuestosCatalogoE2E`).",
  },
}

/**
 * UX-002 (auditoría 2026-09-14): la suite recorría una lista fija de ~20
 * páginas sobre 207 —"la cobertura declarada como auditoría de accesibilidad
 * es representativa, no exhaustiva"— y, peor, esa lista no crecía sola: cada
 * módulo nuevo nacía fuera del alcance sin que nada avisara.
 *
 * El inventario de rutas ya existía para las capturas
 * (`scripts/capture-route-inventory.ts`); acá se reutiliza. Toda página
 * estática del App Router entra al alcance por el hecho de existir.
 */
export function accessibilityTargets(appDirectory?: string): AccessibilityTarget[] {
  return discoverRoutePatterns(appDirectory)
    .filter((route) => !(route.pattern in EXCLUDED_ROUTES))
    .filter((route) => !route.dynamic || route.pattern in ROUTE_URL_OVERRIDES)
    .map((route) => ({
      path: ROUTE_URL_OVERRIDES[route.pattern] ?? route.pattern,
      pattern: route.pattern,
      name: route.pattern,
      auth: route.auth,
    }))
}

/** Rutas estáticas que no se auditan ni están excluidas con motivo: deben ser cero. */
export function uncoveredStaticRoutes(appDirectory?: string): string[] {
  const covered = new Set(accessibilityTargets(appDirectory).map((target) => target.pattern))
  return discoverRoutePatterns(appDirectory)
    .filter((route) => !route.dynamic)
    .filter((route) => !covered.has(route.pattern) && !(route.pattern in EXCLUDED_ROUTES))
    .map((route) => route.pattern)
}

/** Patrones dinámicos sin fixture: deuda declarada, no cobertura silenciosa. */
export function dynamicRoutesWithoutFixture(appDirectory?: string): string[] {
  return discoverRoutePatterns(appDirectory)
    .filter((route) => route.dynamic && !(route.pattern in ROUTE_URL_OVERRIDES) && !(route.pattern in EXCLUDED_ROUTES))
    .map((route) => route.pattern)
}
