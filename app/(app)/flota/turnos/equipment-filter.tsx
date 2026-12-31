"use client"

import * as React from "react"
import { Combobox } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

/**
 * Filtro de equipo del ranking de operadores (`?equipo=`): un filtro estructurado de la página, no un buscador
 * de texto.
 */
export function EquipmentFilter({ vehicleId, vehicles }: { vehicleId: string; vehicles: Array<{ id: string; code: string }> }) {
  const { setFilter } = useUrlFilters()
  const options = React.useMemo(() => vehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.code })), [vehicles])

  return (
    // La barra va sobre las cifras y no dentro de la tabla: el equipo también las recorta.
    <ListingToolbar className="mb-0">
      <Field label="Equipo" htmlFor="turnos-filtro-equipo" className="w-full sm:w-64">
        <Combobox
          id="turnos-filtro-equipo"
          options={options}
          value={vehicleId}
          onChange={(next) => setFilter("equipo", next)}
          placeholder="Todos los equipos"
          clearLabel="Todos los equipos"
        />
      </Field>
    </ListingToolbar>
  )
}
