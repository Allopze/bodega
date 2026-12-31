/**
 * modules/registry.ts — El único punto de unión del sistema modular
 *
 * Agregar un módulo nuevo = agregar UNA línea de import + una línea en el array.
 * Nada más. El type `Permission`, el seed y la navegación se derivan automáticamente.
 *
 * Orden de registro: módulos base primero (admin), luego operacionales, luego
 * de soporte (reports). Los módulos de prevención de riesgos se agregan al final.
 */

import type { ModuleManifest } from "@/modules/manifest-types"

import { adminModule }        from "@/modules/admin/manifest"
import { requestsModule }     from "@/modules/requests/manifest"
import { approvalsModule }    from "@/modules/approvals/manifest"
import { purchasingModule }   from "@/modules/purchasing/manifest"
import { receivingModule }    from "@/modules/receiving/manifest"
import { warehouseModule }    from "@/modules/warehouse/manifest"
import { deliveriesModule }   from "@/modules/deliveries/manifest"
import { reportsModule }      from "@/modules/reports/manifest"
import { analyticsModule }    from "@/modules/analytics/manifest"
import { repuestosModule }   from "@/modules/repuestos/manifest"
import { serviciosModule }   from "@/modules/servicios/manifest"
import { sstModule }         from "@/modules/sst/manifest"
import { ppaModule }         from "@/modules/ppa/manifest"
import { feedbackModule }    from "@/modules/feedback/manifest"
import { combustiblesModule } from "@/modules/combustibles/manifest"
import { flotaModule }         from "@/modules/flota/manifest"
import { peajesModule }        from "@/modules/peajes/manifest"
import { mantencionEquiposModule } from "@/modules/mantencion-equipos/manifest"
import { preventionModule }    from "@/modules/prevention/manifest"
import { operationsModule }    from "@/modules/operations/manifest"
import { billingModule }       from "@/modules/billing/manifest"
import { mandantesModule }     from "@/modules/mandantes/manifest"
import { rrhhModule }          from "@/modules/rrhh/manifest"
import { tiModule }            from "@/modules/ti/manifest"

/**
 * Registry central — array `as const` de todos los módulos registrados.
 * TypeScript infiere los literal types de cada `permissions` array,
 * permitiendo que `modules/permissions.ts` derive el type `Permission` sin
 * mantener una lista manual.
 */
export const registry = [
  adminModule,
  requestsModule,
  approvalsModule,
  purchasingModule,
  receivingModule,
  warehouseModule,
  deliveriesModule,
  reportsModule,
  analyticsModule,
  serviciosModule,
  operationsModule,
  // ── Facturación y Cobranza (cuentas por cobrar) ─────────────────────────
  billingModule,
  // ── Mandantes: su portal y los informes que se les publican ─────────────
  mandantesModule,
  // ── Prevención de riesgos (próximas entregas) ──────────────────────────
  sstModule,
  ppaModule,
  // ── Soporte ─────────────────────────────────────────────────────────────
  feedbackModule,
  // ── Combustibles ────────────────────────────────────────────────────────
  combustiblesModule,
  // ── Control operacional ─────────────────────────────────────────────────
  flotaModule,
  mantencionEquiposModule,
  // Después de Mantención de equipos: su único ítem de menú («Catálogo de
  // repuestos», grupo Mantención) se coloca junto a Notas de pedido (`PLACED_NEXT_TO`
  // en nav-items.ts); el registro sólo decide su lugar por defecto, no su interruptor.
  repuestosModule,
  peajesModule,
  // ── Prevención ampliada: IPER, incidentes, capacitaciones ────────────────
  preventionModule,
  // ── Recursos Humanos ─────────────────────────────────────────────────────
  rrhhModule,
  // ── TI ───────────────────────────────────────────────────────────────────
  tiModule,
  // incidentesModule,
  // iperModule,
  // capacitacionesModule,
] as const satisfies readonly ModuleManifest[]

export type Registry = typeof registry
