"use client"

import * as React from "react"
import { Combobox } from "@/components/ui/combobox"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { CHILE_REGIONS, isChileRegion } from "@/lib/chile-regions"

/**
 * Región y comuna de una faena. Cada campo lleva su estado dentro del contenido del sheet: al cerrarlo se
 * desmonta y el alta siguiente parte en blanco.
 */

/**
 * Región: se elige de las 16 de Chile. Una faena antigua con otro valor («VIII Región», «Biobio») lo sigue
 * mostrando, seleccionado, como una opción más: no se borra un dato porque no calce con la lista.
 */
export function WorksiteRegionField({ stored, error }: { stored: string | null; error?: string }) {
  const initial = stored?.trim() ? stored : ""
  const options = React.useMemo(() => [
    ...(initial && !isChileRegion(initial) ? [{ value: initial, label: `${initial} (valor actual)`, textValue: initial }] : []),
    ...CHILE_REGIONS.map((name) => ({ value: name, label: name })),
  ], [initial])

  return (
    <Field label="Región" htmlFor="ws-region" error={error}>
      <OptionSelect
        id="ws-region"
        name="region"
        defaultValue={initial}
        options={options}
        emptyLabel="Sin región"
        placeholder="Sin región"
        className="h-9 w-full"
        error={!!error}
      />
    </Field>
  )
}

/**
 * Comuna: sugiere las de Chile mientras se escribe y admite una que no esté en la lista (la lista no trae las
 * 346 y un texto distinto es un dato válido).
 */
export function WorksiteCommuneField({ stored, communes, error }: { stored: string | null; communes: readonly string[]; error?: string }) {
  const [commune, setCommune] = React.useState(stored ?? "")
  const options = React.useMemo(() => communes.map((name) => ({ value: name, label: name })), [communes])

  return (
    <>
      <Field label="Comuna" htmlFor="ws-commune" error={error}>
        <Combobox
          id="ws-commune"
          allowCustomValue
          options={options}
          value={commune}
          onChange={setCommune}
          placeholder="Escribe o elige…"
          maxVisible={Math.max(options.length, 1)}
        />
      </Field>
      <input type="hidden" name="commune" value={commune} />
    </>
  )
}
