"use client"

import { OptionSelect } from "@/components/ui/option-select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"

/**
 * Filtro «Contrato» de la tabla de vehículos del Panel operacional (`?contrato=`).
 * Es estado de la vista: se conservan `desde`/`hasta` (y cualquier otro parámetro).
 * «Todos los contratos» quita `contrato`.
 */
export function ContractFilter({
  options,
  value,
}: {
  options: { id: string; label: string }[]
  value: string | null
}) {
  const { setFilter } = useUrlFilters()
  return (
    <OptionSelect
      aria-label="Contrato"
      className="w-full sm:w-72"
      emptyLabel="Todos los contratos"
      placeholder="Todos los contratos"
      value={value ?? ""}
      onValueChange={(next) => setFilter("contrato", next)}
      options={options.map((option) => ({ value: option.id, label: option.label }))}
    />
  )
}
