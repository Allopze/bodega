"use client"

import * as React from "react"
import Link from "next/link"
import { navTransition } from "@/lib/navigation/transition-types"
import { DataTable } from "@/components/ui/data-table"
import { ExpiryStatus } from "@/components/ui/expiry-status"
import { TableCell, TableRow } from "@/components/ui/table"
import { StateBadge, fleetStateKey } from "@/components/states/state-badge"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { EquipmentThumbnail } from "@/components/fleet/equipment-thumbnail"
import { meterSourceLabel } from "@/lib/combustibles/meter-source"
import { expiryState } from "@/lib/expiry"
import { formatCLP } from "@/lib/utils"
import type { getFleetOverview } from "@/lib/services/fleet"
import { fleetExpirySubject } from "./fleet-expiry-subject"
import { FleetMeterReading } from "./fleet-meter-reading"
import { Button } from "@/components/ui/button"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import type { FleetSort } from "@/lib/fleet-overview-filters"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"

/**
 * Propietario y marca «ubicación por confirmar» (Trinorma): los trae `getFleetOverview`; son opcionales
 * aquí para que la tabla siga dibujándose con filas que aún no los llevan.
 */
type VehicleRow = Awaited<ReturnType<typeof getFleetOverview>>[number] & {
  ownerName?: string | null
  locationPendingConfirmation?: boolean
  /** Slug del tipo de equipo y dibujo de su modelo: los trae `getFleetOverviewPage`; opcionales como los de arriba. */
  typeSlug?: string | null
  drawingKey?: string | null
}

/** La marca no es una ubicación: avisa que la faena de origen está, pero dónde está el equipo hoy no se sabe. */
function LocationPendingTag({ vehicle }: { vehicle: VehicleRow }) {
  if (!vehicle.locationPendingConfirmation) return null
  return (
    <span className="block text-xs text-[var(--color-warning-ink)]" title="La faena de origen es la registrada, pero falta confirmar dónde está el equipo hoy.">
      Ubicación por confirmar
    </span>
  )
}

/** Gasto del proveedor por km o por hora, con un decimal: no es un monto CLP entero. */
function formatUnitCost(value: number | null, label: string | null): string {
  if (value == null || label == null) return "—"
  const unit = label === "CLP/km" ? "km" : "h"
  return `$${value.toLocaleString("es-CL", { maximumFractionDigits: 1 })}/${unit}`
}

/** El estado que `StateBadge entity="fleet"` entiende: un equipo dado de baja se ve «Dado de baja»; cualquier otro inactivo, «Inactivo» (2026-12-02). */
function fleetState(vehicle: VehicleRow): string {
  return fleetStateKey(vehicle)
}

/**
 * Hay gasto de combustible que mostrar cuando el proveedor trajo algo del equipo en
 * los 12 meses. El servicio suma con `COALESCE(…, 0)`: sin movimientos el monto es 0,
 * y un «$0» se leía como «no gastó» cuando en realidad es «sin dato».
 */
function hasFuelData(vehicle: VehicleRow): boolean {
  return (vehicle.totalLiters ?? 0) > 0 || (vehicle.loadCount ?? 0) > 0 || (vehicle.totalFuelAmount ?? 0) > 0
}

function meterSourceTooltip(source: string | null): string | undefined {
  const label = meterSourceLabel(source)
  return label ? `Lectura ${label}` : undefined
}

/** De dónde sale el costo por km u hora y cuándo el recorrido es una cota inferior. */
function unitCostTooltip(vehicle: VehicleRow): string | undefined {
  return [
    "Costo por km u hora en 12 meses.",
    meterSourceTooltip(vehicle.meterSource),
    vehicle.meterSeriesIncomplete ? "El recorrido es una cota inferior: parte de la serie se descartó por lecturas inválidas." : null,
  ].filter(Boolean).join(" ") || undefined
}

/**
 * «Próximo vencimiento»: el documento, su estado y cuánto falta, no solo una fecha. Sin ninguna fecha
 * registrada dice lo que falta con texto apagado y sin pastilla: con pastilla, una flota recién cargada
 * pintaría una columna entera de «Sin fecha».
 */
function NextExpiry({ vehicle, today, warningDays }: { vehicle: VehicleRow; today: string; warningDays: number }) {
  if (!vehicle.nextExpiryDate) {
    return <span className="text-xs text-[var(--color-text-subtle)]">Sin fecha registrada</span>
  }
  return (
    <ExpiryStatus
      status={expiryState(vehicle.nextExpiryDate, today, warningDays)}
      warningDays={warningDays}
      subject={fleetExpirySubject(vehicle.nextExpiryDocumentType)}
    />
  )
}

/** Título de una columna de cifras que puede partirse en dos líneas. */
const TWO_LINE_HEADER = "whitespace-normal text-balance [&_button]:text-right"

export function FleetTable({ toolbar, sort, vehicles, hasAnyVehicle, canViewCosts, canViewFuel, today, warningDays }: {
  /** La barra de filtros de la lista (`FleetFilters`): la tabla le entrega la densidad. */
  toolbar?: React.ReactNode
  /** El orden que aplicó el servidor a toda la lista. */
  sort?: FleetSort
  vehicles: VehicleRow[]
  hasAnyVehicle: boolean
  canViewCosts: boolean
  canViewFuel: boolean
  /** Hoy en Chile (`todayInChile()` del servidor) y la ventana de aviso de los ajustes de flota. */
  today: string
  warningDays: number
}) {
  const { setFilters } = useUrlFilters()
  // `openWorkOrders` es null sin `mant:ot:view_*`: sin la capacidad no hay columna, no un 0 engañoso.
  const showWorkOrders = vehicles.some((v) => v.openWorkOrders != null)
  const showMeterReading = canViewFuel && vehicles.some((v) => v.lastOdometerReading != null || v.lastHourMeterReading != null)
  // Una columna entera de «—» no dice nada: «Responsable» aparece cuando algún vehículo lo tiene (crítica 2026-11-15).
  const showResponsible = sort?.key === "responsibleName" || vehicles.some((v) => v.responsibleName != null)
  // Igual que «Responsable»: sin ningún propietario informado la columna sería una fila de «—».
  const showOwner = sort?.key === "ownerName" || vehicles.some((v) => v.ownerName != null)
  const showFuel = canViewCosts && canViewFuel

  const columns = React.useMemo(() => [
    { key: "plate", label: "Vehículo", sortable: true },
    { key: "worksiteName", label: "Faena", sortable: true },
    { key: "operationalStatus", label: "Estado", sortable: true },
    ...(showOwner ? [{ key: "ownerName", label: "Propietario", sortable: true }] : []),
    ...(showResponsible ? [{ key: "responsibleName", label: "Responsable", sortable: true }] : []),
    { key: "nextExpiryDate", label: "Próximo vencimiento", sortable: true },
    // El gasto y su costo por km u hora van en una celda (el costo debajo, con su unidad): en dos
    // columnas la tabla no cabía a 1440 px y cortaba la lectura (crítica 2026-11-15). Se ordena por el
    // gasto: el costo es un ratio de dos unidades (CLP/km y CLP/h) que no se comparan entre sí.
    // Estos títulos van en dos líneas: en una miden el doble que sus cifras y, con la miniatura, la última columna quedaba fuera de la pantalla.
    ...(showFuel ? [{ key: "totalFuelAmount", label: "Gasto combustible (12 m)", sortable: true, numeric: true, width: `min-w-42 ${TWO_LINE_HEADER}` }] : []),
    ...(showWorkOrders ? [{ key: "openWorkOrders", label: "OT abiertas", sortable: true, numeric: true, width: TWO_LINE_HEADER }] : []),
    ...(showMeterReading ? [{ key: "_meterReading", label: "Lectura (km u h)", sortable: false, numeric: true }] : []),
  ], [showOwner, showResponsible, showFuel, showWorkOrders, showMeterReading])

  return (
    <DataTable
      toolbar={toolbar}
      caption="Vehículos de la flota"
      columns={columns}
      rows={vehicles}
      searchKeys={["code", "plate", "brand", "model", "worksiteName", "responsibleName", "ownerName"]}
      disableInternalSearch
      serverSort={{ key: sort?.key ?? null, dir: sort?.dir ?? null, onChange: (key, dir) => setFilters({ orden: key, dir: dir === "desc" ? dir : null }) }}
      tableClassName="min-w-[760px]"
      pageSize={25}
      emptyTitle={hasAnyVehicle ? "Sin coincidencias" : "Sin vehículos visibles"}
      emptyDescription={hasAnyVehicle ? "No hay vehículos que coincidan con los filtros." : "No hay vehículos visibles para tu alcance."}
      renderMobileCard={(vehicle) => (
        <article className="rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
          <div className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2 min-[390px]:gap-3">
              {/* Más chica en teléfonos angostos: «Retroexcavadora · BVCX-63» quedaba bajo la etiqueta de estado. */}
              <EquipmentThumbnail drawingKey={vehicle.drawingKey} typeSlug={vehicle.typeSlug} className="w-16 min-[390px]:w-20" />
              <VehicleIdentity code={vehicle.code} plate={vehicle.plate} type={vehicle.type} />
            </span>
            <StateBadge entity="fleet" state={fleetState(vehicle)} />
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
            <div><dt className="text-[var(--color-text-subtle)]">Faena</dt><dd>{vehicle.worksiteName}<LocationPendingTag vehicle={vehicle} /></dd></div>
            {vehicle.ownerName ? <div><dt className="text-[var(--color-text-subtle)]">Propietario</dt><dd>{vehicle.ownerName}</dd></div> : null}
            {vehicle.responsibleName ? <div><dt className="text-[var(--color-text-subtle)]">Responsable</dt><dd>{vehicle.responsibleName}</dd></div> : null}
            <div className="col-span-2"><dt className="text-[var(--color-text-subtle)]">Próximo vencimiento</dt><dd className="mt-0.5"><NextExpiry vehicle={vehicle} today={today} warningDays={warningDays} /></dd></div>
            {canViewCosts && canViewFuel && vehicle.fuelCostPerUnit != null && (
              <div><dt className="text-[var(--color-text-subtle)]">Costo por km u hora</dt><dd className="font-mono">{formatUnitCost(vehicle.fuelCostPerUnit, vehicle.fuelCostPerUnitLabel)}</dd></div>
            )}
            {vehicle.openWorkOrders != null && <div><dt className="text-[var(--color-text-subtle)]">OT abiertas</dt><dd>{vehicle.openWorkOrders}{vehicle.inWorkshopNow ? " · en taller" : ""}</dd></div>}
            {/* P-9: la misma celda que la columna «Lectura (km u h)» de la tabla (valor y aviso de lectura objetada), con la misma condición de columna. */}
            {showMeterReading && <div><dt className="text-[var(--color-text-subtle)]">Lectura (km u h)</dt><dd className="font-mono"><FleetMeterReading vehicle={vehicle} /></dd></div>}
          </dl>
          <Button asChild size="sm" variant="secondary" className="mt-3 w-full">
            <Link href={vehicleFichaHref(vehicle.id)} transitionTypes={navTransition("avanzar")} aria-label={`Ver ficha de ${vehicle.code || vehicle.plate}`}>Ver ficha</Link>
          </Button>
        </article>
      )}
      renderRow={(vehicle) => {
        return (
          <TableRow key={vehicle.id}>
            <TableCell>
              <span className="flex items-center gap-2.5">
                {/* No es un enlace: el enlace es el de `VehicleIdentity`. Se oculta en compacto, que es para ver más filas, y donde
                    obligaría a desplazar la tabla de lado: bajo 1440 px, o bajo 1536 px si además está «Responsable». */}
                <EquipmentThumbnail drawingKey={vehicle.drawingKey} typeSlug={vehicle.typeSlug}
                  className={showResponsible
                    ? "hidden min-[1536px]:inline-flex min-[1536px]:in-data-[density=compact]:hidden"
                    : "hidden min-[1440px]:inline-flex min-[1440px]:in-data-[density=compact]:hidden"} />
                {/* El enlace es real (clic medio, «abrir en pestaña»); antes la fila entera era un `role="link"`. */}
                <VehicleIdentity code={vehicle.code} plate={vehicle.plate} type={vehicle.type} href={vehicleFichaHref(vehicle.id)} />
              </span>
            </TableCell>
            <TableCell>{vehicle.worksiteName}<LocationPendingTag vehicle={vehicle} /></TableCell>
            <TableCell>
              <StateBadge entity="fleet" state={fleetState(vehicle)} />
            </TableCell>
            {showOwner && <TableCell>{vehicle.ownerName ?? "—"}</TableCell>}
            {showResponsible && <TableCell>{vehicle.responsibleName ?? "—"}</TableCell>}
            <TableCell><NextExpiry vehicle={vehicle} today={today} warningDays={warningDays} /></TableCell>
            {showFuel && (
              <TableCell className="text-right font-mono">
                {hasFuelData(vehicle) ? (
                  <>
                    <span className="block" title={vehicle.fuelCostPerUnit == null && vehicle.meterSeriesCovered === false ? "Costo por km u hora no calculado: la serie de lecturas no cubre los 12 meses." : undefined}>{formatCLP(vehicle.totalFuelAmount ?? 0)}</span>
                    {vehicle.fuelCostPerUnit != null && vehicle.fuelCostPerUnitLabel != null ? (
                      <span className="block text-xs text-[var(--color-text-muted)]" title={unitCostTooltip(vehicle)}>
                        {formatUnitCost(vehicle.fuelCostPerUnit, vehicle.fuelCostPerUnitLabel)}
                      </span>
                    ) : null}
                  </>
                ) : "—"}
              </TableCell>
            )}
            {showWorkOrders && <TableCell className="text-right font-mono">
              {vehicle.openWorkOrders ?? 0}
              {vehicle.inWorkshopNow && <span className="ml-1 font-sans text-xs text-[var(--color-warning-ink)]">en taller</span>}
            </TableCell>}
            {showMeterReading && <TableCell className="text-right font-mono"><FleetMeterReading vehicle={vehicle} /></TableCell>}
          </TableRow>
        )
      }}
    />
  )
}
