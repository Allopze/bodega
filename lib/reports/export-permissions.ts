import type { Session } from "next-auth"
import { can, canAny } from "@/lib/auth/can"
import { canViewDteDocuments } from "@/lib/purchasing/dte-access"
import type { Permission } from "@/modules/permissions"

/**
 * Quién puede bajar cada tipo de `/api/reportes/export`. Vive acá, y no en la
 * ruta, para que el menú «Exportar Excel» de Reportes ofrezca sólo lo que la
 * ruta va a entregar: listaba «Valorización» y «Rotación» a quien no tiene
 * `warehouse:export`, que al bajar recibía un 403 (revisión UI/UX 2026-12-08).
 *
 * Each export type requires one of the listed permissions. Report types
 * stay behind reports:view; the on-screen Adquisiciones list exports are
 * gated by the same permission needed to see the list ("si lo ves, lo
 * puedes exportar").
 */
export const TYPE_PERMISSIONS: Record<string, Permission[]> = {
  analitica_resumen: ["analytics:export", "analytics:view"],
  gasto_faena:   ["reports:view"],
  items_sin_oc:  ["reports:view"],
  oc_por_estado: ["reports:view"],
  solicitudes:   ["requests:view_own", "requests:view_all"],
  compras:       ["purchasing:view", "purchasing:create_order"],
  oc_cerradas_sin_factura: ["purchasing:view", "purchasing:create_order"],
  recepcion:     ["receiving:view", "receiving:register_office", "receiving:register_faena"],
  dte_libro_compras:   ["purchasing:view"],
  dte_conciliacion:    ["purchasing:view"],
  dte_facturas_sin_oc: ["purchasing:view"],
  facturacion_cobranza: ["billing:view", "billing:export"],
  bodega_valorizacion: ["warehouse:view_stock", "warehouse:export"],
  bodega_rotacion:     ["warehouse:view_stock", "warehouse:export"],
}

/**
 * Tipos que exigen TODOS los permisos listados, no uno cualquiera.
 *
 * - `facturacion_cobranza`: la cartera se descarga por dos puertas
 *   (`/api/facturacion/facturas/export` y ésta) y la otra ya exige
 *   `billing:view` + `billing:export`: la puerta más laxa era la que decidía.
 * - `bodega_valorizacion` y `bodega_rotacion` (UIUX-41): son el inventario
 *   valorizado (cantidad × precio). El opt-in `warehouse:export` existía para
 *   eso en `/api/bodega/**` —que exige `view_stock` **y** `export`— y esta
 *   puerta genérica lo esquivaba: bastaba `reports:view` o `view_stock` para
 *   descargar lo que la revocación del opt-in debía impedir.
 */
export const TYPE_REQUIRES_ALL_PERMISSIONS = new Set([
  "facturacion_cobranza",
  "bodega_valorizacion",
  "bodega_rotacion",
])

/** Documentos tributarios de toda la empresa, sin faena: además del permiso piden un rol global. */
const DTE_REPORT_TYPES = new Set(["dte_libro_compras", "dte_conciliacion", "dte_facturas_sin_oc"])

/** El tipo existe. `hasOwn` y no `TYPE_PERMISSIONS[tipo]`: `?tipo=constructor` no es un tipo. */
export function isReportType(tipo: string): boolean {
  return Object.hasOwn(TYPE_PERMISSIONS, tipo)
}

/** `true` si el tipo existe y la sesión puede bajarlo. Es la regla que aplica la ruta. */
export function canExportReportType(session: Session | null, tipo: string): boolean {
  if (!isReportType(tipo)) return false
  if (DTE_REPORT_TYPES.has(tipo) && !canViewDteDocuments(session)) return false
  const required = TYPE_PERMISSIONS[tipo]!
  return TYPE_REQUIRES_ALL_PERMISSIONS.has(tipo)
    ? required.every((permission) => can(session, permission))
    : canAny(session, ...required)
}

/** Los tipos que la sesión puede bajar, para que la interfaz no ofrezca los demás. */
export function exportableReportTypes(session: Session | null): string[] {
  return Object.keys(TYPE_PERMISSIONS).filter((tipo) => canExportReportType(session, tipo))
}
