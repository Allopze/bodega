import type { BreadcrumbItem } from "@/components/ui/page-header"
import { Badge } from "@/components/ui/badge"
import { SectionNav } from "@/components/ui/section-nav"
import { FLEET_STATE_META, fleetStateKey } from "@/components/states/state-badge"
import type { PersonalUsePeriod } from "@/lib/fleet/personal-use"
import { FUEL_PERIOD_PARAMS } from "@/lib/combustibles/period/types"
import { VEHICLE_FICHA_TAB_LABELS, vehicleFichaHref, type VehicleFichaTab } from "@/lib/routing/vehicle-ficha"
import type { VehicleFichaContext } from "@/lib/services/vehicle-ficha"
import { todayInChile } from "@/lib/utils"
import { VehicleFichaMoreActions } from "./vehicle-ficha-more-actions"
import { eq } from "drizzle-orm"
import { db } from "@/db"
import { fleetOwners, fuelVehicles } from "@/db/schema"

/**
 * Lo común a las cuatro pestañas de la ficha del vehículo: el nombre, la línea que lo
 * describe y la barra de pestañas. Cada pestaña pinta su propio `PageHeader` (sus acciones
 * son suyas: «Crear orden de trabajo» en Mantención, el período en Combustible) con estas
 * piezas, así que el título y la descripción son los mismos en todas.
 */

/** «Camión · DZTH-66 · Santa Fe · Residuos · Operativo». El contrato sólo si tiene uno. La patente sólo si no es ya el título. */
export function vehicleFichaDescription({ vehicle }: VehicleFichaContext): string {
  const plate = vehicle.noPlate
    ? "Sin patente"
    : vehicle.code && vehicle.plate !== vehicle.code ? vehicle.plate : null
  const state = FLEET_STATE_META[fleetStateKey(vehicle)]?.label ?? null
  return [vehicle.typeName, plate, vehicle.worksiteName, vehicle.contractName, state].filter(Boolean).join(" · ")
}

/**
 * Miga de pan de Resumen y Flota: la lista de Vehículos. Mantención y Combustible usan la de su
 * área (Equipos, Consumo), que es de donde se llega a esas pestañas.
 */
export function vehicleFichaBreadcrumb(ctx: VehicleFichaContext, tab: "resumen" | "flota" | "mantencion"): BreadcrumbItem[] {
  if (tab === "mantencion") {
    return [
      { label: "Control operacional", href: "/control-operacional" },
      { label: "Mantención" },
      { label: "Equipos", href: "/mantencion/equipos" },
      { label: ctx.label },
    ]
  }
  return [
    { label: "Control operacional", href: "/control-operacional" },
    // Sin `flota:view` la lista de Vehículos no se abre: el rótulo queda, sin enlace.
    { label: "Vehículos", href: ctx.permittedAreas.includes("flota") ? "/flota" : undefined },
    { label: ctx.label },
  ]
}

/**
 * Pestañas de la ficha. Con una sola área visible `SectionNav` no dibuja nada: la ficha es esa
 * área y nada más. El período de Combustible viaja al cambiar de pestaña (el Resumen lo usa
 * para su línea de rendimiento).
 */
export function VehicleFichaTabs({ ctx, active }: { ctx: VehicleFichaContext; active: VehicleFichaTab }) {
  return (
    <SectionNav
      ariaLabel={`Ficha de ${ctx.label}`}
      activeKey={active}
      carryParams={FUEL_PERIOD_PARAMS}
      items={ctx.tabs.map((tab) => ({ key: tab, href: vehicleFichaHref(ctx.vehicle.id, tab), label: VEHICLE_FICHA_TAB_LABELS[tab] }))}
    />
  )
}

/**
 * «Más acciones» en la cabecera de todas las pestañas (UIUX-198): «Editar vehículo» —el padrón, único lugar donde
 * se edita la identidad del vehículo (crítica 2026-11-15, paso 4b)—, «Propietario y ubicación» y «Dar de baja» o
 * «Reactivar equipo». Cada ítem sale de `VehicleFichaContext`, con el permiso y el alcance que exige su acción. Sin
 * ninguno, nada. La pestaña Mantención con plan dibuja su propio «Más acciones» (`EquipmentDetailView`).
 */
export function VehicleFichaEditAction({ ctx }: { ctx: VehicleFichaContext }) {
  if (!ctx.canEditVehicle && !ctx.canDecommission && !ctx.canReactivate) return null
  return (
    <VehicleFichaMoreActions
      vehicleId={ctx.vehicle.id}
      code={ctx.label}
      today={todayInChile()}
      canEditVehicle={ctx.canEditVehicle}
      canDecommission={ctx.canDecommission}
      canReactivate={ctx.canReactivate}
    />
  )
}

/**
 * «En uso personal», en la cabecera de la ficha: el equipo está hoy con el dueño (hay un período
 * abierto) y por eso no suma costos ni consumo en las cifras de gestión. Un período ya cerrado
 * no dice nada aquí: está en la tarjeta «Uso personal». Sin período abierto, nada.
 *
 * Recibe los períodos y no los carga: este archivo lo importan las cuatro pestañas y sus pruebas, y
 * leer de la base aquí se lo llevaría a todas. `Badge variant="warning"` ya pinta el texto con el
 * token `-ink`.
 */
export function VehicleFichaPersonalUseBadge({ periods }: { periods: ReadonlyArray<Pick<PersonalUsePeriod, "endedOn">> }) {
  return periods.some((period) => period.endedOn === null) ? <Badge variant="warning">En uso personal</Badge> : null
}

/**
 * Propietario y marca «Ubicación por confirmar» del equipo (Trinorma), a la vista bajo la cabecera de
 * todas las pestañas y no sólo dentro del diálogo que los edita. Sin ninguno de los dos, no dibuja nada.
 * La marca avisa que la faena de origen está registrada pero falta confirmar dónde está el equipo hoy.
 */
export async function VehicleFichaOwnership({ vehicleId }: { vehicleId: string }) {
  const [row] = await db.select({
    ownerName: fleetOwners.name,
    pending: fuelVehicles.locationPendingConfirmation,
  })
    .from(fuelVehicles)
    .leftJoin(fleetOwners, eq(fleetOwners.id, fuelVehicles.ownerId))
    .where(eq(fuelVehicles.id, vehicleId))
    .limit(1)
  if (!row || (!row.ownerName && !row.pending)) return null
  return (
    <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--color-text-muted)]">
      {row.ownerName ? <span>Propietario: <span className="font-medium text-[var(--color-text)]">{row.ownerName}</span></span> : null}
      {row.pending ? (
        <span className="font-medium text-[var(--color-warning-ink)]" title="La faena de origen es la registrada, pero falta confirmar dónde está el equipo hoy.">
          Ubicación por confirmar
        </span>
      ) : null}
    </p>
  )
}
