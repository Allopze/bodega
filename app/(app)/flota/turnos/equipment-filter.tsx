"use client"

import * as React from "react"
import { Combobox } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

/**
 * Filtro de equipo del ranking de operadores (`?equipo=`): un filtro estructurado de la página, no un buscador
 * de texto.
 */
export function EquipmentFilter({ vehicleId, vehicles }: { vehicleId: string; vehicles: Array<{ id: string; code: string }> }) {
  const { setFilter } = useUrlFilters()
  const options = React.useMemo(() => vehicles.map((vehicle) => ({ value: vehicle.id, label: vehicle.code })), [vehicles])

  return (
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
  )
}
