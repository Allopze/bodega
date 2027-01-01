"use client"

import { useWorksiteFilterPresence } from "@/components/layout/header-context"
import { Field } from "@/components/ui/field"
import { ListingToolbar, type ActiveFilterChip } from "@/components/ui/listing-toolbar"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useUrlNavigation } from "@/lib/hooks/use-url-navigation"
import { MONTH_LABELS } from "@/lib/utils"

const ALL = "__all__"

/** Mes del período (1–12); etiqueta en `MONTH_LABELS[mes - 1]`. */
const PDTP_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const

type Filters = {
  faena?: string
  actividad?: number
  responsable?: string
  estado?: string
  desde?: number
  hasta?: number
}

export function ReporteGestionFilters({
  programId,
  worksites,
  responsibleOptions,
  activityOptions,
  current,
}: {
  programId: string
  worksites: Array<{ id: string; name: string }>
  responsibleOptions: Array<{ value: string; label: string }>
  activityOptions: Array<{ value: number; label: string }>
  current: Filters
}) {
  useWorksiteFilterPresence(worksites.length > 1)
  const { navigateScope } = useUrlNavigation()
  const { faena, actividad, responsable, estado, desde, hasta } = current

  // `current` es lo que resolvió el servidor (la primera faena, el mes en curso), que la dirección puede no decir.
  function navigate(next: Partial<Filters>) {
    navigateScope(`/prevencion/pdtp/${programId}/reporte`, { faena, actividad, responsable, estado, desde, hasta }, next)
  }

  // Lo que se lee en su select va `inBar`; «Responsable» vive en la hoja y su chip es lo que lo nombra.
  const activeChips: ActiveFilterChip[] = []
  if (actividad !== undefined) activeChips.push({ key: "actividad", label: "Actividad", value: String(actividad), displayValue: String(actividad), inBar: true })
  if (estado) activeChips.push({ key: "estado", label: "Estado", value: estado, displayValue: estado, inBar: true })
  if (desde !== undefined) activeChips.push({ key: "desde", label: "Desde", value: String(desde), displayValue: MONTH_LABELS[desde - 1] ?? String(desde), inBar: true })
  if (hasta !== undefined) activeChips.push({ key: "hasta", label: "Hasta", value: String(hasta), displayValue: MONTH_LABELS[hasta - 1] ?? String(hasta), inBar: true })
  if (responsable) activeChips.push({ key: "responsable", label: "Responsable", value: responsable, displayValue: responsibleOptions.find((option) => option.value === responsable)?.label ?? responsable })

  return (
    <ListingToolbar
      className="mt-4 mb-0"
      activeChips={activeChips}
      activeCount={responsable ? 1 : 0}
      onRemoveChip={(key) => navigate({ [key]: undefined })}
      // La faena no es un filtro que se quite: el reporte se calcula por faena.
      onClearAll={() => navigate({ actividad: undefined, responsable: undefined, estado: undefined, desde: undefined, hasta: undefined })}
      overflowTitle="Filtros del reporte"
      overflowFilters={responsibleOptions.length > 0 ? (
        <Field label="Responsable">
          <Select value={current.responsable ?? ALL} onValueChange={(value) => navigate({ responsable: value === ALL ? undefined : value })}>
            <SelectTrigger aria-label="Responsable"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Todos los responsables</SelectItem>
              {responsibleOptions.map((responsible) => <SelectItem key={responsible.value} value={responsible.value}>{responsible.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      ) : undefined}
    >
      {worksites.length > 1 && (
        <Select value={current.faena ?? ALL} onValueChange={(value) => navigate({ faena: value === ALL ? undefined : value })}>
          <SelectTrigger className="w-48" aria-label="Faena"><SelectValue placeholder="Selecciona faena" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL} disabled>Selecciona faena</SelectItem>
            {worksites.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {activityOptions.length > 0 && (
        <Select value={current.actividad !== undefined ? String(current.actividad) : ALL} onValueChange={(value) => navigate({ actividad: value === ALL ? undefined : Number(value) })}>
          <SelectTrigger className="w-56" aria-label="Actividad"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Todas las actividades</SelectItem>
            {activityOptions.map((activity) => <SelectItem key={activity.value} value={String(activity.value)}>{activity.label}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      <Select value={current.estado ?? ALL} onValueChange={(value) => navigate({ estado: value === ALL ? undefined : value })}>
        <SelectTrigger className="w-44" aria-label="Estado"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Todos los estados</SelectItem>
          <SelectItem value="meets">Cumple meta</SelectItem>
          <SelectItem value="deviates">En desviación</SelectItem>
        </SelectContent>
      </Select>
      <Select value={current.desde !== undefined ? String(current.desde) : ALL} onValueChange={(value) => navigate({ desde: value === ALL ? undefined : Number(value) })}>
        <SelectTrigger className="w-32" aria-label="Desde"><SelectValue placeholder="Desde" /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Desde</SelectItem>
          {PDTP_MONTHS.map((month) => <SelectItem key={MONTH_LABELS[month - 1]} value={String(month)}>{MONTH_LABELS[month - 1]}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={current.hasta !== undefined ? String(current.hasta) : ALL} onValueChange={(value) => navigate({ hasta: value === ALL ? undefined : Number(value) })}>
        <SelectTrigger className="w-32" aria-label="Hasta"><SelectValue placeholder="Hasta" /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Hasta</SelectItem>
          {PDTP_MONTHS.map((month) => <SelectItem key={MONTH_LABELS[month - 1]} value={String(month)}>{MONTH_LABELS[month - 1]}</SelectItem>)}
        </SelectContent>
      </Select>
    </ListingToolbar>
  )
}
