"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Field } from "@/components/ui/field"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { WorksiteSelect } from "@/components/ui/worksite-select"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import { FOLDER_MANDANTES } from "@/lib/prevention/legal-folder"

const NO_MANDANTE = "_none"

/**
 * Faena y mandante de la carpeta. Son filtros de la vista: se aplican al
 * cambiar, sin botón «Aplicar», y no apilan una entrada en el historial.
 */
export function CarpetaControls({ worksites, worksiteId, mandante }: {
  worksites: Array<{ id: string; name: string }>
  worksiteId: string
  mandante: string | null
}) {
  useWorksiteFilterPresence()
  const { setFilter } = useUrlFilters()

  return (
    <ListingToolbar className="mb-4">
      {worksites.length === 1 ? (
        <p className="text-sm text-[var(--color-text-muted)]">
          Faena: <span className="font-medium text-[var(--color-text)]">{worksites[0]!.name}</span>
        </p>
      ) : (
        <Field label="Faena" htmlFor="carpeta-faena" className="min-w-56">
          <WorksiteSelect
            id="carpeta-faena"
            aria-label="Faena de la carpeta"
            worksites={worksites}
            value={worksiteId}
            onChange={(value) => setFilter("faena", value)}
            includeAll={false}
            placeholder="Elige la faena"
          />
        </Field>
      )}
      <Field label="Mandante" htmlFor="carpeta-mandante" className="min-w-52" hint="Opcional: suma lo que el mandante pide.">
        <Select value={mandante ?? NO_MANDANTE} onValueChange={(value) => setFilter("mandante", value === NO_MANDANTE ? null : value)}>
          <SelectTrigger id="carpeta-mandante" aria-label="Mandante de la carpeta"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_MANDANTE}>Sin mandante (fiscalización)</SelectItem>
            {FOLDER_MANDANTES.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
    </ListingToolbar>
  )
}
