import { redirect } from "next/navigation"
import type { Session } from "next-auth"
import { can } from "@/lib/auth/can"
import { auth } from "@/lib/auth/auth"
import { getVisibleAreas } from "@/components/layout/nav-items"
import { getNavigationToggleState, type NavigationToggleState } from "@/lib/services/module-toggles"
import { registry } from "@/modules/registry"

export const dynamic = "force-dynamic"

/**
 * Primer ítem de Mantención que la barra lateral muestra a esta persona (con los mismos interruptores de módulo
 * que el layout). Su `href` ya es un destino permitido: un contenedor como «Configuración» lleva a su primer hijo visible.
 */
async function primerDestinoDelMenu(session: Session): Promise<string | null> {
  let toggles: NavigationToggleState
  try {
    toggles = await getNavigationToggleState()
  } catch {
    // Mismo criterio que el layout: si no se puede leer el estado, el menú se pinta completo.
    toggles = { enabledModuleIds: new Set(registry.map((modulo) => modulo.id)), disabledSubmoduleHrefs: new Set() }
  }
  const control = getVisibleAreas(session, toggles.enabledModuleIds, toggles.disabledSubmoduleHrefs)
    .find((area) => area.id === "control-operacional")
  return control?.items.find((item) => item.group === "Mantención")?.href ?? null
}

/**
 * Entrada del módulo: lleva al Panel a quien puede verlo, a Registros al mecánico (que sólo ve lo propio) y a
 * Órdenes de trabajo a quien sólo ve OT (la administración de contrato). Si no cae en ninguna de esas, va al
 * primer ítem del menú de Mantención que la persona sí ve (ejecutar OT, notas de pedido, catálogo de repuestos,
 * equipos o configuración), para que quien tiene un ítem no reciba «Prohibido» (UI-NAV-2).
 * Redirigir no es autorización: cada destino vuelve a pedir su permiso.
 */
export default async function MantencionIndexPage() {
  const session = await auth()
  if (!session) redirect("/login")
  if (can(session, "mant:records:view_worksite") || can(session, "mant:records:view_all")) redirect("/mantencion/panel")
  if (can(session, "mant:records:view_own")) redirect("/mantencion/registros")
  if (can(session, "mant:ot:view_worksite") || can(session, "mant:ot:view_all")) redirect("/mantencion/ot")
  const destino = await primerDestinoDelMenu(session)
  redirect(destino ?? "/forbidden")
}
