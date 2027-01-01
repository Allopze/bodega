import type { Session } from "next-auth"
import type { NewOtSheetProps } from "@/components/mantencion/jefatura/ot/new-ot-sheet"
import { can } from "@/lib/auth/can"
import { viewerFromSession } from "@/lib/services/mantencion/access"
import { listAssignableMechanics, listExecutionWorksiteOptions, listWorkOrderEquipmentOptions, listWorksiteMechanics } from "@/lib/services/mantencion/work-orders/query"
import { getOperationalSettings } from "@/lib/services/system-settings"
import { todayInChile } from "@/lib/utils"

/**
 * Lo que necesita «Nueva orden» con este equipo ya elegido (Resumen y pestaña Mantención). `null` si quien mira no puede pedir órdenes, si el
 * equipo está dado de baja o si no está en Mantención. Las mismas reglas que el alta de la lista de órdenes (quien gestiona asigna a cualquier
 * mecánico y, si no es global, parte con el de la faena del equipo); `createWorkOrder` las vuelve a validar.
 */
export async function loadNewOrderProps(session: Session, vehicleId: string, vehicle: { operationalStatus: string; isActive: boolean }): Promise<NewOtSheetProps | null> {
  if (!can(session, "mant:ot:create") || !vehicle.isActive || vehicle.operationalStatus === "baja") return null
  const viewer = viewerFromSession(session)
  const canManage = can(session, "mant:ot:manage")
  const [equipment, mechanics, worksiteMechanics, worksites, settings] = await Promise.all([
    // Sólo el equipo de esta ficha, con el filtro en SQL: no se cargan todos los asignables para elegir uno (UI-FIC-12).
    listWorkOrderEquipmentOptions(viewer, { vehicleId }),
    canManage ? listAssignableMechanics() : Promise.resolve(null),
    canManage && viewer.isGlobal ? Promise.resolve(null) : listWorksiteMechanics(viewer),
    listExecutionWorksiteOptions(),
    getOperationalSettings(),
  ])
  if (equipment.length === 0) return null
  return {
    equipment, mechanics, worksiteMechanics, worksites, actionTypeRequired: settings.mantencionActionTypeRequired === 1,
    today: todayInChile(), defaultRequesterName: session.user.name ?? "", defaultVehicleId: vehicleId,
  }
}
