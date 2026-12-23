"use client"

import * as React from "react"
import { Plus } from "@phosphor-icons/react"
import { VehicleIdentity } from "@/components/fleet/vehicle-identity"
import { Button } from "@/components/ui/button"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { Breadcrumbs, PageHeader } from "@/components/ui/page-header"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { SubmitButton } from "@/components/ui/submit-button"
import { Table, TableBody, TableCaption, TableCell, TableCellNum, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { categories } from "@/lib/fleet/tolls/options"
import type { ProfileSuggestion } from "@/lib/fleet/tolls/suggestions"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import { toast } from "@/lib/toast"
import { formatDate } from "@/lib/utils"
import type { ActionState } from "@/lib/validation/masters"
import { registerSuggested, saveProfile } from "../actions"

type Profile = { since: string; category: string; payment: string }
export type ProfileVehicle = { id: string; code: string | null; plate: string; profiles: Profile[] }
/** El perfil que rige hoy, o el que parte más adelante si todavía no rige ninguno. */
export type ProfileRow = Profile & { id: string; code: string | null; plate: string }

const COLUMNS: ColumnDef<ProfileRow>[] = [
  { key: "plate", label: "Vehículo", sortable: true, accessor: (row) => row.code ?? row.plate },
  { key: "category", label: "Categoría", sortable: true },
  { key: "payment", label: "Modalidad", sortable: true },
  { key: "since", label: "Vigente desde", sortable: true },
]
const SEARCH: (keyof ProfileRow)[] = ["code", "plate", "category", "payment"]

/** Con qué categoría y modalidad se estima cada vehículo. La hoja de alta y la cabecera comparten estado. */
export function ProfilesView({ rows, vehicles, suggestions, today, selected }: { rows: ProfileRow[]; vehicles: ProfileVehicle[]; suggestions: ProfileSuggestion[]; today: string; selected: string }) {
  // Quien llega desde la ficha de un vehículo viene a registrar el suyo.
  const [open, setOpen] = React.useState(selected !== "")
  return (
    <>
      <PageHeader
        title="Perfiles de los vehículos"
        breadcrumb={<Breadcrumbs items={[{ label: "Control operacional", href: "/control-operacional" }, { label: "Peajes", href: "/peajes" }, { label: "Perfiles" }]} />}
        description="Categoría y forma de pago con que se estima cada pasada del GPS. Sin perfil, la pasada queda sin costo estimado."
        actions={<Button type="button" onClick={() => setOpen(true)}><Plus size={14} aria-hidden /> Registrar perfil</Button>}
      />
      <div className="space-y-8">
        <Suggestions items={suggestions} />
        <section className="space-y-3">
          {/* Con sugerencias arriba hay dos tablas: cada una dice cuál es. */}
          {suggestions.length > 0 && <h2 className="text-h2">Perfiles registrados</h2>}
          <DataTable
            caption="Perfiles registrados"
            columns={COLUMNS}
            rows={rows}
            searchKeys={SEARCH}
            explainEmptySearch
            emptyTitle="Ningún vehículo tiene perfil"
            emptyDescription="Regístralos para comparar los cobros de las concesionarias con las pasadas del GPS."
            renderMobileCard={(row) => (
              <ResponsiveDataListCard key={row.id} title={<VehicleIdentity code={row.code} plate={row.plate} href={vehicleFichaHref(row.id)} />}>
                <ResponsiveDataListField label="Categoría">{row.category}</ResponsiveDataListField>
                <ResponsiveDataListField label="Modalidad">{row.payment}, desde el {formatDate(row.since)}</ResponsiveDataListField>
              </ResponsiveDataListCard>
            )}
            renderRow={(row) => (
              <TableRow key={row.id}>
                <TableCell><VehicleIdentity code={row.code} plate={row.plate} href={vehicleFichaHref(row.id)} /></TableCell>
                <TableCell>{row.category}</TableCell>
                <TableCell>{row.payment}</TableCell>
                <TableCell nowrap>{formatDate(row.since)}</TableCell>
              </TableRow>
            )}
          />
        </section>
      </div>
      {open && <ProfileDialog vehicles={vehicles} today={today} selected={selected} onClose={() => setOpen(false)} />}
    </>
  )
}

const options = (items: readonly string[]) => items.map((value) => ({ label: value, value }))

/** Perfiles que se deducen de lo ya cobrado: se registran todos de una vez. */
function Suggestions({ items }: { items: ProfileSuggestion[] }) {
  const [state, action, pending, , done] = useFormAction(registerSuggested)
  const clear = items.filter((s) => s.clear)
  const mixed = items.filter((s) => !s.clear)
  if (!items.length && !done) return null
  return (
    <section className="space-y-3">
      <h2 className="text-h2">Según los cobros recibidos</h2>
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
    </section>
  )
}

/** Un perfil nuevo rige desde su fecha y no cambia lo anterior. */
function ProfileDialog({ vehicles, today, selected, onClose }: { vehicles: ProfileVehicle[]; today: string; selected: string; onClose: () => void }) {
  const save = React.useCallback(
    async (prev: ActionState, data: FormData) => {
      const result = await saveProfile(prev, data)
      if (result.ok) {
        toast.success("Perfil registrado")
        onClose()
      }
      return result
    },
    [onClose],
  )
  const [state, action, pending] = useFormAction(save)
  const [id, setId] = React.useState(selected)
  const vehicle = vehicles.find((v) => v.id === id)
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !pending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar perfil</DialogTitle>
          <DialogDescription>Rige desde la fecha que elijas y no cambia lo anterior.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Vehículo" htmlFor="vehicleId">
              <OptionSelect
                id="vehicleId"
                name="vehicleId"
                options={vehicles.map((v) => ({ value: v.id, label: v.code ? `${v.code} · ${v.plate}` : v.plate }))}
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
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>Cancelar</Button>
            <SubmitButton label="Guardar perfil" pending={pending} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
