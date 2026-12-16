import type { BreadcrumbItem } from "@/components/ui/page-header"
import { Badge } from "@/components/ui/badge"
import { SectionNav } from "@/components/ui/section-nav"
import { StateBadge, fleetStateKey } from "@/components/states/state-badge"
import type { PersonalUsePeriod } from "@/lib/fleet/personal-use"
import { FUEL_PERIOD_PARAMS } from "@/lib/combustibles/period/types"
import { VEHICLE_FICHA_TAB_LABELS, vehicleFichaHref, type VehicleFichaTab } from "@/lib/routing/vehicle-ficha"
import type { VehicleFichaContext } from "@/lib/services/vehicle-ficha"
import { todayInChile } from "@/lib/utils"
import { VehicleFichaMoreActions } from "./vehicle-ficha-more-actions"
import { MapPin } from "@phosphor-icons/react/dist/ssr"
import { vehicleIdentityParts } from "@/components/fleet/vehicle-identity"
import { Callout } from "@/components/ui/callout"
import { DetailItem } from "@/components/ui/detail-item"
import { ConfirmVehicleLocation } from "./vehicle-ownership-button"

/**
 * Lo común a las cuatro pestañas de la ficha del vehículo: el nombre, la línea que lo
 * describe y la barra de pestañas. Cada pestaña pinta su propio `PageHeader` (sus acciones
 * son suyas: «Crear orden de trabajo» en Mantención, el período en Combustible) con estas
 * piezas, así que el título y la descripción son los mismos en todas.
 */

/** El código ya es el título. El estado y la faena necesitan espacio incluso en una cabecera estrecha. */
export function vehicleFichaDescription({ vehicle }: VehicleFichaContext): string {
  if (vehicle.noPlate) return `${vehicle.typeName} · Sin patente`
  return vehicleIdentityParts({ code: vehicle.code, plate: vehicle.plate, type: vehicle.typeName }).secondary ?? ""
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

/** Datos comunes a las cuatro pestañas. La faena registrada no acredita la ubicación física. */
export function VehicleFichaIdentity({ ctx }: { ctx: VehicleFichaContext }) {
  const { vehicle, label } = ctx
  return (
    <>
      <dl className="mb-3 flex flex-wrap items-start gap-x-7 gap-y-2 text-sm [overflow-wrap:anywhere]">
        <DetailItem layout="stacked" label="Estado" value={<StateBadge entity="fleet" state={fleetStateKey(vehicle)} />} />
        <DetailItem layout="stacked" label="Faena registrada" value={vehicle.worksiteName} />
        {vehicle.ownerName && <DetailItem layout="stacked" label="Propietario" value={vehicle.ownerName} />}
        {vehicle.contractName && <DetailItem layout="stacked" label="Contrato" value={vehicle.contractName} />}
      </dl>
      {vehicle.locationPendingConfirmation && (
        <Callout tone="warning" className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-start gap-2">
            <MapPin size={18} className="mt-0.5 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">Ubicación por confirmar</p>
              <p>Falta verificar si el equipo está en {vehicle.worksiteName}.</p>
            </div>
          </div>
          {ctx.canEditVehicle && (
            <ConfirmVehicleLocation vehicleId={vehicle.id} label={label} worksiteId={vehicle.worksiteId} worksiteName={vehicle.worksiteName} />
          )}
        </Callout>
      )}
    </>
  )
}
