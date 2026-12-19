"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { OperationMessage } from "@/components/prevention/operation-message"
import { useOperation } from "@/lib/hooks/use-operation"
import { setPtsEquipmentAction } from "./actions/pts"

/**
 * «Equipo o máquina» del procedimiento (GOB-26): enlaza el PTS con un equipo de
 * la flota. Sólo lee la flota; el equipo no cambia por esta tarjeta.
 */
export function PtsEquipmentCard({ documentId, vehicleId, currentLabel, options, canManage }: {
  documentId: string
  vehicleId: string | null
  /** Etiqueta del equipo vinculado, por si no figura entre las opciones (inactivo o fuera de alcance). */
  currentLabel: string | null
  options: Array<{ id: string; label: string }>
  canManage: boolean
}) {
  const router = useRouter()
  // El error se dice junto al botón (`OperationMessage`); el éxito es el check del propio botón.
  const operation = useOperation()
  const [value, setValue] = React.useState(vehicleId ?? "")
  const selectOptions = React.useMemo(() => {
    const base = options.map((option) => ({ value: option.id, label: option.label }))
    if (vehicleId && currentLabel && !base.some((option) => option.value === vehicleId)) base.unshift({ value: vehicleId, label: currentLabel })
    return base
  }, [options, vehicleId, currentLabel])

  return (
    <Card as="section" aria-labelledby="pts-equipment-title" className="mb-4 p-4">
      <h2 id="pts-equipment-title" className="font-semibold">Equipo o máquina</h2>
      <p className="mt-1 max-w-3xl text-sm text-[var(--color-text-muted)]">
        Indica a qué equipo de la flota aplica este procedimiento (art. 10 DS 44: manejo seguro de máquinas y equipos).
      </p>
      {canManage ? (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <Field label="Equipo" htmlFor="pts-equipment" className="min-w-64 flex-1">
            <OptionSelect id="pts-equipment" value={value} onValueChange={setValue} options={selectOptions} emptyLabel="Sin equipo específico" />
          </Field>
          <Button
            type="button"
            className="min-h-11 sm:min-h-0"
            disabled={operation.pending || (value === (vehicleId ?? "") && !operation.justSucceeded)}
            done={operation.justSucceeded}
            onClick={() => operation.run(() => setPtsEquipmentAction({ documentId, vehicleId: value || null }), () => router.refresh())}
          >
            Guardar equipo
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-sm">{currentLabel ?? "Sin equipo específico"}</p>
      )}
      <OperationMessage operation={operation} />
    </Card>
  )
}
