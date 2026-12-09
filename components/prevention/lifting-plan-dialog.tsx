"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { toast } from "@/lib/toast"
import { LIFTING_CRITICAL_NOTE, liftingUtilizationPct, parseDecimal } from "@/lib/prevention/lifting"
import { saveLiftingPlanAction } from "@/app/(app)/prevencion/permisos/izaje/actions"

export interface LiftingPlanFormValues {
  craneDescription: string
  craneIdentifier: string
  loadWeightKg: string
  riggingWeightKg: string
  radiusM: string
  configuration: string
  chartCapacityKg: string
  maxWindKmh: string
  hasAnemometer: boolean
  powerLinesNearby: boolean
  powerLineClearanceM: string
  operatorWorkerId: string
  riggerWorkerId: string
  signalerWorkerId: string
  notes: string
}

export interface LiftingAccessoryChoice {
  id: string
  label: string
  /** Por qué no se puede elegir hoy (null = apto). */
  blockReason: string | null
  selected: boolean
}

export const EMPTY_LIFTING_PLAN_VALUES: LiftingPlanFormValues = {
  craneDescription: "", craneIdentifier: "", loadWeightKg: "", riggingWeightKg: "0", radiusM: "", configuration: "",
  chartCapacityKg: "", maxWindKmh: "", hasAnemometer: false, powerLinesNearby: false, powerLineClearanceM: "",
  operatorWorkerId: "", riggerWorkerId: "", signalerWorkerId: "", notes: "",
}

export function LiftingPlanDialog({ permitId, initial, hasPlan, workers, accessories }: {
  permitId: string
  initial: LiftingPlanFormValues
  hasPlan: boolean
  workers: { id: string; name: string; position: string | null }[]
  accessories: LiftingAccessoryChoice[]
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(saveLiftingPlanAction, {
    keep: ["craneDescription", "craneIdentifier", "loadWeightKg", "riggingWeightKg", "radiusM", "configuration", "chartCapacityKg", "maxWindKmh", "powerLineClearanceM", "notes"],
  })
  const kept = keptValues(state)
  const [load, setLoad] = React.useState(initial.loadWeightKg)
  const [rigging, setRigging] = React.useState(initial.riggingWeightKg)
  const [capacity, setCapacity] = React.useState(initial.chartCapacityKg)
  const [powerLines, setPowerLines] = React.useState(initial.powerLinesNearby)
  const [operator, setOperator] = React.useState(initial.operatorWorkerId)
  const [rigger, setRigger] = React.useState(initial.riggerWorkerId)
  const [signaler, setSignaler] = React.useState(initial.signalerWorkerId)
  const handled = React.useRef<typeof state | null>(null)

  React.useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(state.message ?? "Plan de izaje guardado.")
    setOpen(false)
    router.refresh()
  }, [state, router])

  const loadKg = parseDecimal(load)
  const capacityKg = parseDecimal(capacity)
  const utilization = loadKg !== null && capacityKg !== null && capacityKg > 0
    ? liftingUtilizationPct({ loadWeightKg: loadKg, riggingWeightKg: parseDecimal(rigging) ?? 0, chartCapacityKg: capacityKg })
    : null
  const workerOptions = workers.map((worker) => ({ value: worker.id, label: worker.position ? `${worker.name} · ${worker.position}` : worker.name, textValue: worker.name }))

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={hasPlan ? "secondary" : "primary"} className="min-h-11 sm:min-h-0">{hasPlan ? "Editar plan de izaje" : "Crear plan de izaje"}</Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{hasPlan ? "Editar plan de izaje" : "Plan de izaje"}</DialogTitle>
          <DialogDescription>Sin un plan completo, con operador y rigger asignados y accesorios vigentes, el permiso de izaje no se puede habilitar.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <input type="hidden" name="permitId" value={permitId} />

          <fieldset className="grid gap-4 md:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold">Equipo de izaje</legend>
            <Field label="Equipo" required helper="Por ejemplo: grúa móvil 25 t, grúa pluma, plataforma elevadora." error={fieldError("craneDescription")}>
              <Input name="craneDescription" required maxLength={200} defaultValue={kept("craneDescription") ?? initial.craneDescription} />
            </Field>
            <Field label="Patente o N° interno" helper="Si calza con un equipo de la flota, se muestra su certificación." error={fieldError("craneIdentifier")}>
              <Input name="craneIdentifier" maxLength={60} defaultValue={kept("craneIdentifier") ?? initial.craneIdentifier} />
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 md:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Carga y tabla de carga</legend>
            <Field label="Peso de la carga (kg)" required error={fieldError("loadWeightKg")}>
              <Input name="loadWeightKg" required inputMode="decimal" value={load} onChange={(event) => setLoad(event.target.value)} />
            </Field>
            <Field label="Peso de los accesorios (kg)" helper="Eslingas, grilletes, gancho de la grúa." error={fieldError("riggingWeightKg")}>
              <Input name="riggingWeightKg" inputMode="decimal" value={rigging} onChange={(event) => setRigging(event.target.value)} />
            </Field>
            <Field label="Radio de trabajo (m)" required error={fieldError("radiusM")}>
              <Input name="radiusM" required inputMode="decimal" defaultValue={kept("radiusM") ?? initial.radiusM} />
            </Field>
            <Field label="Capacidad según la tabla (kg)" required helper="La del fabricante para ese radio y esa configuración." error={fieldError("chartCapacityKg")}>
              <Input name="chartCapacityKg" required inputMode="decimal" value={capacity} onChange={(event) => setCapacity(event.target.value)} />
            </Field>
            <Field label="Configuración" required helper="Pluma, contrapeso, estabilizadores." error={fieldError("configuration")} className="md:col-span-2">
              <Input name="configuration" required maxLength={300} defaultValue={kept("configuration") ?? initial.configuration} />
            </Field>
          </fieldset>

          <div role="status" aria-live="polite">
            {utilization === null ? (
              <p className="text-sm text-[var(--color-text-muted)]">Ingresa el peso y la capacidad para ver el porcentaje de utilización.</p>
            ) : utilization > 100 ? (
              <Callout tone="danger" title={`Utilización ${utilization} %: supera la capacidad de la tabla`}>
                Es un bloqueo: con más del 100 % el permiso no se puede habilitar. Reduce la carga, acorta el radio o usa otra grúa.
              </Callout>
            ) : (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                Utilización de la grúa <Badge variant="info" className="font-mono tabular-nums">{utilization} %</Badge>
                <span className="text-xs text-[var(--color-text-muted)]">{LIFTING_CRITICAL_NOTE}</span>
              </p>
            )}
          </div>

          <fieldset className="grid gap-4 md:grid-cols-2">
            <legend className="mb-2 text-sm font-semibold">Condiciones del lugar</legend>
            <Field label="Viento máximo admitido (km/h)" helper="Déjalo vacío sólo si el fabricante no fija un límite." error={fieldError("maxWindKmh")}>
              <Input name="maxWindKmh" inputMode="decimal" defaultValue={kept("maxWindKmh") ?? initial.maxWindKmh} />
            </Field>
            <div className="flex items-end">
              <Checkbox name="hasAnemometer" label="Hay anemómetro en la maniobra" defaultChecked={initial.hasAnemometer} />
            </div>
            <div className="flex items-end">
              <Checkbox name="powerLinesNearby" label="Hay líneas eléctricas cerca" checked={powerLines} onChange={(event) => setPowerLines(event.target.checked)} />
            </div>
            <Field label="Distancia de seguridad a las líneas (m)" required={powerLines} helper={powerLines ? "Obligatoria: la que se respeta durante toda la maniobra." : "Sólo si hay líneas cerca."} error={fieldError("powerLineClearanceM")}>
              <Input name="powerLineClearanceM" inputMode="decimal" disabled={!powerLines} defaultValue={kept("powerLineClearanceM") ?? initial.powerLineClearanceM} />
            </Field>
          </fieldset>

          <fieldset className="grid gap-4 md:grid-cols-3">
            <legend className="mb-2 text-sm font-semibold">Personas de la maniobra</legend>
            <Field label="Operador de la grúa" helper="Obligatorio para habilitar el permiso." error={fieldError("operatorWorkerId")}>
              <OptionSelect name="operatorWorkerId" value={operator} onValueChange={setOperator} emptyLabel="Sin asignar" placeholder="Selecciona" options={workerOptions} />
            </Field>
            <Field label="Rigger (eslingador)" helper="Obligatorio para habilitar el permiso." error={fieldError("riggerWorkerId")}>
              <OptionSelect name="riggerWorkerId" value={rigger} onValueChange={setRigger} emptyLabel="Sin asignar" placeholder="Selecciona" options={workerOptions} />
            </Field>
            <Field label="Señalero" error={fieldError("signalerWorkerId")}>
              <OptionSelect name="signalerWorkerId" value={signaler} onValueChange={setSignaler} emptyLabel="Sin asignar" placeholder="Selecciona" options={workerOptions} />
            </Field>
            <p className="text-xs text-[var(--color-text-muted)] md:col-span-3">Salen de la dotación activa de la faena del permiso. Licencia, curso y certificación del operador y del rigger los fija el mandante [MANDANTE].</p>
          </fieldset>

          <fieldset className="space-y-1">
            <legend className="mb-1 text-sm font-semibold">Accesorios del plan</legend>
            {accessories.length === 0 ? (
              <p className="text-sm text-[var(--color-text-muted)]">La faena no tiene accesorios registrados. Regístralos en «Accesorios de izaje» con su certificado.</p>
            ) : accessories.map((accessory) => (
              <Checkbox
                key={accessory.id}
                name="accessoryId"
                value={accessory.id}
                defaultChecked={accessory.selected}
                disabled={Boolean(accessory.blockReason) && !accessory.selected}
                label={
                  <span>
                    {accessory.label}
                    {accessory.blockReason && <span className="ml-2 text-xs text-[var(--color-danger-ink)]">{accessory.selected ? `Bloquea el permiso: ${accessory.blockReason}` : `No se puede elegir: ${accessory.blockReason}`}</span>}
                  </span>
                }
              />
            ))}
          </fieldset>

          <Field label="Notas" helper="Terreno, estabilizadores y calzado, segregación del área, comunicación." error={fieldError("notes")}>
            <Textarea name="notes" maxLength={1000} defaultValue={kept("notes") ?? initial.notes} />
          </Field>

          <div className="flex justify-end">
            <SubmitButton label="Guardar plan" loadingLabel="Guardando…" pending={pending} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
