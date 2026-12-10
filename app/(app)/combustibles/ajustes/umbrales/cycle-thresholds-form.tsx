"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { runFormAction } from "@/lib/hooks/use-form-action"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { toast } from "@/lib/toast"
import { saveCycleThresholdsAction, saveWorksiteCycleThresholdsAction } from "./actions"

/**
 * Tolerancia de la cuadratura de ciclo: porcentaje de diferencia aceptado
 * entre lo recibido en los estanques y lo entregado a los equipos.
 *
 * - **Global**: el par que usa toda faena sin fila propia.
 * - **Por faena**: una fila con «usar global» en cada umbral. Vacío = hereda el
 *   global de ese umbral (así se puede afinar sólo la advertencia).
 *
 * Los valores llegan resueltos del servidor; este componente no lee ajustes ni
 * base. El rango (0–100 %) es el mismo que valida el servidor.
 */

export interface WorksiteCycleDraftRow {
  id: string
  name: string
  normalPct: number | null
  warningPct: number | null
}

const text = (value: number) => String(value).replace(".", ",")

export function CycleThresholdsForm({
  global,
  worksites,
}: {
  global: { normalPct: number; warningPct: number }
  worksites: WorksiteCycleDraftRow[]
}) {
  const [globalState, globalAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(saveCycleThresholdsAction, prev, formData)
      if (result.ok) toast.success(result.message ?? "Tolerancia global guardada")
      else if (result.message) toast.error(result.message)
      return result
    },
    INITIAL_STATE,
  )

  const [rowsState, rowsAction] = useActionState<ActionState, FormData>(
    async (prev, formData) => {
      const result = await runFormAction(saveWorksiteCycleThresholdsAction, prev, formData)
      if (result.ok) toast.success(result.message ?? "Tolerancias por faena guardadas")
      else if (result.message) toast.error(result.message)
      return result
    },
    INITIAL_STATE,
  )

  const [drafts, setDrafts] = useState<Record<string, { normal: string; warning: string }>>(() =>
    Object.fromEntries(worksites.map((worksite) => [
      worksite.id,
      {
        normal: worksite.normalPct === null ? "" : text(worksite.normalPct),
        warning: worksite.warningPct === null ? "" : text(worksite.warningPct),
      },
    ])),
  )

  const setField = (id: string, field: "normal" | "warning", value: string) => {
    setDrafts((current) => ({
      ...current,
      [id]: { normal: current[id]?.normal ?? "", warning: current[id]?.warning ?? "", [field]: value },
    }))
  }
  const clearOverride = (id: string) => setDrafts((current) => ({ ...current, [id]: { normal: "", warning: "" } }))
  const usesGlobal = (id: string) => {
    const draft = drafts[id]
    return !draft || (draft.normal.trim() === "" && draft.warning.trim() === "")
  }

  return (
    <div className="max-w-3xl space-y-8">
      <Card className="p-5">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Tolerancia global de la cuadratura</h2>
        <p className="mb-4 mt-1 text-xs text-[var(--color-text-muted)]">
          La diferencia entre lo recibido y lo entregado se lee así: hasta el umbral normal, «normal»;
          sobre él y hasta la advertencia, «advertencia»; más allá, «crítico». Aplica a las faenas sin
          tolerancia propia.
        </p>
        <form action={globalAction} className="space-y-4">
          <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
            <Field
              label="Diferencia normal hasta (%)"
              htmlFor="cycle-normal-pct"
              helper="Predeterminado: 2. Rango: 0 a 100."
              error={globalState.fieldErrors?.normalPct?.[0]}
            >
              <Input
                id="cycle-normal-pct"
                name="normalPct"
                inputMode="decimal"
                defaultValue={text(global.normalPct)}
                error={!!globalState.fieldErrors?.normalPct?.[0]}
                className="max-w-32 font-mono tabular-nums"
              />
            </Field>
            <Field
              label="Diferencia de advertencia hasta (%)"
              htmlFor="cycle-warning-pct"
              helper="Predeterminado: 5. No puede ser menor que el normal."
              error={globalState.fieldErrors?.warningPct?.[0]}
            >
              <Input
                id="cycle-warning-pct"
                name="warningPct"
                inputMode="decimal"
                defaultValue={text(global.warningPct)}
                error={!!globalState.fieldErrors?.warningPct?.[0]}
                className="max-w-32 font-mono tabular-nums"
              />
            </Field>
          </div>
          {globalState.message && !globalState.ok ? (
            <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{globalState.message}</p>
          ) : null}
          <div className="flex justify-end">
            <SubmitButton label="Guardar tolerancia global" loadingLabel="Guardando…" />
          </div>
        </form>
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Tolerancia por faena</h2>
        <p className="mb-4 mt-1 text-xs text-[var(--color-text-muted)]">
          Una faena con estanque propio no se cuadra igual que una que sólo recibe camión aljibe.
          Deja un campo vacío para usar el valor global de ese umbral, o «Usar global» para heredar
          los dos. Los valores de esta tabla sólo afectan a la faena de su fila.
        </p>
        {worksites.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">No hay faenas activas a tu alcance.</p>
        ) : (
          <form action={rowsAction} className="space-y-4">
            <TableRoot aria-label="Tolerancia de la cuadratura por faena">
              <Table className="min-w-[640px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Faena</TableHead>
                    <TableHead>Normal hasta (%)</TableHead>
                    <TableHead>Advertencia hasta (%)</TableHead>
                    <TableHead className="text-right">Hereda</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {worksites.map((worksite) => {
                    const draft = drafts[worksite.id] ?? { normal: "", warning: "" }
                    return (
                      <TableRow key={worksite.id}>
                        <TableCell className="font-medium">{worksite.name}</TableCell>
                        <TableCell>
                          <Input
                            name={`normal:${worksite.id}`}
                            aria-label={`Diferencia normal de ${worksite.name} (%)`}
                            inputMode="decimal"
                            placeholder={`Global: ${text(global.normalPct)}`}
                            value={draft.normal}
                            onChange={(event) => setField(worksite.id, "normal", event.target.value)}
                            className="max-w-32 font-mono tabular-nums"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            name={`warning:${worksite.id}`}
                            aria-label={`Diferencia de advertencia de ${worksite.name} (%)`}
                            inputMode="decimal"
                            placeholder={`Global: ${text(global.warningPct)}`}
                            value={draft.warning}
                            onChange={(event) => setField(worksite.id, "warning", event.target.value)}
                            className="max-w-32 font-mono tabular-nums"
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          {usesGlobal(worksite.id) ? (
                            <span className="text-xs text-[var(--color-text-muted)]">Global</span>
                          ) : (
                            <Button type="button" variant="ghost" size="sm" onClick={() => clearOverride(worksite.id)}>
                              Usar global
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableRoot>
            {rowsState.message && !rowsState.ok ? (
              <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{rowsState.message}</p>
            ) : null}
            <p className="text-xs text-[var(--color-text-subtle)]">
              Se guardan todas las faenas de la tabla en un solo envío. La fila que queda en «Global»
              no guarda nada propio: si tenía una tolerancia, se borra.
            </p>
            <div className="flex justify-end">
              <SubmitButton label="Guardar tolerancias por faena" loadingLabel="Guardando…" />
            </div>
          </form>
        )}
      </Card>
    </div>
  )
}
