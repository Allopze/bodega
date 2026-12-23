"use client"

import * as React from "react"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { Table, TableBody, TableCaption, TableCell, TableCellNum, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { categories } from "@/lib/fleet/tolls/options"
import type { ProfileSuggestion } from "@/lib/fleet/tolls/suggestions"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { formatDate } from "@/lib/utils"
import { configureTolls } from "../actions"

const options = (items: readonly string[]) => items.map((value) => ({ label: value, value }))

/** Perfiles que se deducen de lo ya cobrado: se registran todos de una vez. */
export function Suggestions({ items }: { items: ProfileSuggestion[] }) {
  const [state, action, pending, , done] = useFormAction(configureTolls)
  const clear = items.filter((s) => s.clear)
  const mixed = items.filter((s) => !s.clear)
  if (!items.length && !done) return null
  return (
    <div className="space-y-3">
      <h3 className="font-semibold">Según los cobros recibidos</h3>
      {clear.length > 0 && (
        <>
          <p className="text-sm text-[var(--color-text-muted)]">
            {clear.length === 1 ? "Un vehículo sin perfil fue cobrado" : clear.length + " vehículos sin perfil fueron cobrados"} casi
            siempre en la misma categoría. Quedan con TAG desde su primer cobro.
          </p>
          <TableRoot className="max-h-80">
            <Table>
              <TableCaption className="sr-only">Perfiles sugeridos</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Patente</TableHead>
                  <TableHead>Categoría</TableHead>
                  <TableHead className="text-right">Cobros que coinciden</TableHead>
                  <TableHead>Desde</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {clear.map((s) => (
                  <TableRow key={s.vehicleId}>
                    <TableCell nowrap className="font-mono">{s.plate}</TableCell>
                    <TableCell>{s.category}</TableCell>
                    <TableCellNum>
                      {s.matches} de {s.total}
                    </TableCellNum>
                    <TableCell nowrap>{formatDate(s.since)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableRoot>
        </>
      )}
      <form action={action} className="space-y-3">
        <input name="kind" type="hidden" value="suggested" />
        {!state.ok && state.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{state.message}</p>}
        {(clear.length > 0 || done) && (
          <SubmitButton label={clear.length === 1 ? "Registrar 1 perfil" : "Registrar " + clear.length + " perfiles"} pending={pending} done={done} />
        )}
      </form>
      {mixed.length > 0 && (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
            {mixed.length === 1 ? "1 vehículo por definir a mano" : mixed.length + " vehículos por definir a mano"}: pocos cobros o categorías
            mezcladas
          </summary>
          <ul className="mt-2 space-y-1">
            {mixed.map((s) => (
              <li key={s.vehicleId}>
                <span className="font-mono">{s.plate}</span> · {s.breakdown.map((b) => b.category + " (" + b.count + ")").join(", ")}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

export type ProfileVehicle = { id: string; plate: string; profiles: { since: string; category: string; payment: string }[] }

export function ProfileForm({ vehicles, today, selected }: { vehicles: ProfileVehicle[]; today: string; selected: string }) {
  const [state, action, pending, , done] = useFormAction(configureTolls)
  const [id, setId] = React.useState(selected)
  const vehicle = vehicles.find((v) => v.id === id)
  return (
    <form action={action} className="space-y-4">
      <input name="kind" type="hidden" value="profile" />
      <h3 className="font-semibold">Registrar uno a mano</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Patente" htmlFor="vehicleId">
          <OptionSelect
            id="vehicleId"
            name="vehicleId"
            options={vehicles.map((v) => ({ value: v.id, label: v.plate }))}
            value={id}
            onValueChange={setId}
            placeholder="Selecciona un vehículo"
          />
        </Field>
        <Field label="Categoría" htmlFor="category">
          <OptionSelect id="category" name="category" options={options(categories)} placeholder="Selecciona la categoría" />
        </Field>
        <Field label="Modalidad" htmlFor="payment">
          <OptionSelect id="payment" name="payment" options={options(["TAG", "Manual"])} placeholder="Selecciona la modalidad" />
        </Field>
        <Field label="Vigente desde" htmlFor="since">
          <DatePicker id="since" name="since" defaultValue={today} />
        </Field>
      </div>
      {vehicle && (
        <p className="text-sm text-[var(--color-text-muted)]">
          {vehicle.profiles.length
            ? "Registrado: " + vehicle.profiles.map((p) => `${p.category}, ${p.payment}, desde el ${formatDate(p.since)}`).join("; ") + "."
            : "Este vehículo todavía no tiene perfil."}
        </p>
      )}
      {!state.ok && state.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{state.message}</p>}
      <SubmitButton label="Guardar perfil" variant="secondary" pending={pending} done={done} />
    </form>
  )
}
