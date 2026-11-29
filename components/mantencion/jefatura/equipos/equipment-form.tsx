"use client"

import * as React from "react"
import Link from "next/link"
import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { toast } from "@/lib/toast"
import { unitName } from "@/lib/mantencion/format"
import type { MantUnit } from "@/lib/mantencion/types"
import type { ActionState } from "@/lib/validation/operations"
import type { FleetCalceLookup, FleetCalceMatch } from "@/lib/services/mantencion/equipment"
import { EquipmentPlanFields } from "./equipment-plan-fields"
import type { EquipmentFormCatalogs, EquipmentFormValues } from "./equipment-form-types"

const SELECT = "h-11 w-full sm:h-9"

/** ¿Hay al menos un error por campo? Un `{}` no cuenta: el mensaje general tiene que verse. */
const hasFieldErrors = (state: ActionState) => Object.keys(state.fieldErrors ?? {}).length > 0

/** Lo que dice la ayuda de la unidad: la del tipo y, si se eligió otra, la del equipo. */
function unitHelper(typeUnit: MantUnit | null, unit: MantUnit | null): string {
  if (!typeUnit || !unit) return "Elige primero el tipo de equipo."
  if (unit === typeUnit) return `El tipo se mide en ${unitName(typeUnit)}. Cámbiala si este equipo se mide distinto.`
  return `El tipo se mide en ${unitName(typeUnit)}; este equipo se mide en ${unitName(unit)}.`
}

type FormAction = (prev: ActionState, formData: FormData) => Promise<ActionState>

/** Lo que la consulta de calce compara con la flota: código, patente, tipo, faena, modelo y año. */
type CalceInput = Pick<EquipmentFormValues, "code" | "plate" | "noPlate" | "equipmentTypeId" | "worksiteId" | "model" | "year">

const calceInput = (values: EquipmentFormValues): CalceInput => ({
  code: values.code,
  plate: values.plate,
  noPlate: values.noPlate,
  equipmentTypeId: values.equipmentTypeId,
  worksiteId: values.worksiteId,
  model: values.model,
  year: values.year,
})

/** La identidad tal como la escribió la persona, antes de que una respuesta de calce la complete. */
type IdentitySnapshot = Pick<EquipmentFormValues, "code" | "plate" | "noPlate" | "equipmentTypeId" | "worksiteId" | "model" | "year" | "unit">

const identityOf = (values: EquipmentFormValues): IdentitySnapshot => ({
  code: values.code,
  plate: values.plate,
  noPlate: values.noPlate,
  equipmentTypeId: values.equipmentTypeId,
  worksiteId: values.worksiteId,
  model: values.model,
  year: values.year,
  unit: values.unit,
})

/**
 * Lo que un calce limpio pone en el formulario. Sólo llena lo vacío: lo que la persona ya escribió no se reemplaza, ni siquiera
 * por otra forma del mismo dato («fh460» frente a «FH 460»). El código no se toca: es lo que se consultó.
 */
function fleetFills(current: EquipmentFormValues, match: FleetCalceMatch): Partial<EquipmentFormValues> {
  const fills: Partial<EquipmentFormValues> = {}
  if (match.noPlate && !current.noPlate) fills.noPlate = true
  if (!match.noPlate && !current.plate.trim()) fills.plate = match.plate
  if (!current.equipmentTypeId) fills.equipmentTypeId = match.equipmentTypeId
  if (!current.worksiteId) fills.worksiteId = match.worksiteId
  if (!current.model.trim() && match.model) fills.model = match.model
  if (!current.year && match.year !== null) fills.year = String(match.year)
  return fills
}

/**
 * El aviso de calce (UI-EQ-1). Si el código o la patente ya están en la flota y calzan en todo, dice que se incorporará a
 * Mantención y que sus datos de flota no cambian. Si algo no calza, dice qué. Fuera de las faenas de quien escribe, sólo
 * el mensaje genérico que manda el servidor.
 */
function FleetCalceNotice({ calce, onUseOtherCode }: { calce: FleetCalceLookup; onUseOtherCode: () => void }) {
  if (calce.kind === "none") return null
  if (calce.kind === "outside") return <Callout tone="danger">{calce.message}</Callout>
  const { match, canTransfer } = calce
  const label = match.code ?? match.plate
  const where = `${match.worksiteName} · ${match.typeName} · ${match.noPlate ? "sin patente" : match.plate}`
  const transfer = canTransfer ? <span className="mt-1 block"><Link href="/flota/traslados" className="font-semibold underline">Trasladar equipos</Link></span> : null
  if (match.conflicts.length === 0) {
    return (
      <Callout tone="info">
        {label} ya está en la flota ({where}). Se incorporará a Mantención; sus datos de flota no cambian.
        {transfer}
        <span className="mt-2 block">
          <Button type="button" variant="secondary" size="sm" onClick={onUseOtherCode}>Usar otro código</Button>
        </span>
      </Callout>
    )
  }
  return (
    <Callout tone="warning">
      {label} ya está en la flota ({where}), pero lo que escribiste no coincide: {match.conflicts.join(" ")}
      {transfer}
    </Callout>
  )
}

/**
 * Formulario de «Nuevo equipo». Los campos están controlados porque unos dependen de otros: el tipo prellena la «Unidad de
 * mantención» (km u horas, que se puede cambiar) y la unidad fija las pautas que se ofrecen. El servidor vuelve a validar
 * todo (la unidad tiene que ser km u horas y la pauta, de esa unidad) y devuelve los errores por campo.
 *
 * Un código o una patente que ya están en la flota se consultan al salir del campo (UI-EQ-1). Si calzan en todo, la
 * identidad y la faena se bloquean con los datos de la flota: el equipo sólo entra a Mantención. Si no calzan, el aviso
 * dice qué y el alta se rechaza sin tocar la flota.
 *
 * Un equipo que ya existe no se edita aquí (crítica 2026-11-15, paso 4b): su identidad se edita
 * en «Editar vehículo» (el padrón, con estas mismas reglas) y su pauta, lectura inicial y baja en
 * «Editar plan de mantención» (`EquipmentPlanForm`, que comparte los campos de la pauta).
 */
export function EquipmentForm({
  action,
  catalogs,
  initial,
  cancelHref,
  submitLabel,
}: {
  action: FormAction
  catalogs: EquipmentFormCatalogs
  initial: EquipmentFormValues
  cancelHref?: string
  submitLabel: string
}) {
  const [state, formAction] = useActionState(action, { ok: false } as ActionState)
  const [values, setValues] = React.useState(initial)
  const set = <K extends keyof EquipmentFormValues>(key: K, value: EquipmentFormValues[K]) => setValues((current) => ({ ...current, [key]: value }))
  const error = (field: string) => state.fieldErrors?.[field]?.[0]

  const type = catalogs.types.find((item) => item.id === values.equipmentTypeId)
  // La unidad que se elige al dar de alta (decisión del usuario, 2026-11-26): el control parte con la del tipo y se puede
  // cambiar. Sin elección propia (`values.unit` vacío) vale la del tipo, y cambiar el tipo la devuelve a la del tipo nuevo.
  const chosenUnit: MantUnit | null = values.unit === "km" || values.unit === "h" ? values.unit : null
  const unit: MantUnit | null = type ? chosenUnit ?? type.unit : null

  // Una pauta elegida antes de cambiar la unidad (o el tipo) ya no sirve: se suelta, no se envía a escondidas.
  React.useEffect(() => {
    if (values.scheduleId && unit && !catalogs.schedules.some((item) => item.id === values.scheduleId && item.unit === unit)) {
      setValues((current) => ({ ...current, scheduleId: "" }))
    }
  }, [unit, catalogs.schedules, values.scheduleId])

  // Consulta de calce (UI-EQ-1). `calceSeq` descarta las respuestas que llegan después de que el usuario cambió algo.
  const [calce, setCalce] = React.useState<FleetCalceLookup | null>(null)
  const calceSeq = React.useRef(0)
  const locked = calce?.kind === "match" && calce.match.conflicts.length === 0
  // Lo último que se pintó: la respuesta de la flota llega después del render, así que completa sobre esto.
  const valuesRef = React.useRef(values)
  React.useEffect(() => {
    valuesRef.current = values
  }, [values])
  // Lo que la persona tenía en la identidad justo antes de que la flota la completara: «Usar otro código» lo devuelve.
  const preFillRef = React.useRef<IdentitySnapshot | null>(null)
  const codeRef = React.useRef<HTMLInputElement>(null)

  const forgetCalce = () => {
    calceSeq.current += 1
    setCalce(null)
  }

  // Lo que la flota dice del vehículo pasa al formulario, sólo a los campos vacíos: lo que la persona ya escribió no se reemplaza.
  const fillFromFleet = (match: FleetCalceMatch) => {
    const current = valuesRef.current
    preFillRef.current = identityOf(current)
    setValues({ ...current, ...fleetFills(current, match) })
  }

  // «Usar otro código»: quita el aviso, deja la identidad editable, devuelve lo completado a lo que la persona había escrito y
  // lleva el foco al código, que es lo que se va a cambiar.
  const useOtherCode = () => {
    const before = preFillRef.current
    preFillRef.current = null
    forgetCalce()
    if (before) setValues((current) => ({ ...current, ...before }))
    codeRef.current?.focus()
  }

  const lookup = async (next: CalceInput) => {
    const seq = ++calceSeq.current
    if (!next.code.trim()) {
      setCalce(null)
      return
    }
    let result: FleetCalceLookup
    try {
      // Import diferido: la acción de servidor sólo se carga cuando hay algo que consultar.
      const { fleetCalceAction } = await import("@/app/(app)/mantencion/equipos/actions")
      result = await fleetCalceAction(next)
    } catch {
      result = { kind: "none" }
    }
    if (seq !== calceSeq.current) return
    setCalce(result)
    if (result.kind === "match" && result.match.conflicts.length === 0) fillFromFleet(result.match)
  }

  // Al salir del código o de la patente se consulta, salvo que el formulario ya esté bloqueado (sus valores no cambian).
  const leaveIdentity = () => {
    if (!locked) lookup(calceInput(values))
  }
  // Modelo y año cambian el resultado sólo si ya hay un vehículo que calza con el código o la patente.
  const leaveDetail = () => {
    if (!locked && calce?.kind === "match") lookup(calceInput(values))
  }

  const reportedRef = React.useRef<ActionState | null>(null)
  React.useEffect(() => {
    if (!state.ok || reportedRef.current === state) return
    reportedRef.current = state
    toast.success(state.message ?? "Cambios guardados.")
  }, [state])

  return (
    <form action={formAction} noValidate className="rounded-[var(--radius-2xl)] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 md:p-6">
      {!state.ok && state.message && !hasFieldErrors(state) && <Callout tone="danger" role="alert" className="mb-4">{state.message}</Callout>}
      <p className="mb-4 text-sub">Los campos con * son obligatorios.</p>
      {calce && calce.kind !== "none" && <div className="mb-4"><FleetCalceNotice calce={calce} onUseOtherCode={useOtherCode} /></div>}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Código interno" required htmlFor="eq-code" error={error("code")}>
          <Input
            ref={codeRef} id="eq-code" name="code" className="font-mono" autoComplete="off" placeholder="Ej: KA-147" value={values.code} readOnly={locked}
            onChange={(e) => { forgetCalce(); set("code", e.target.value) }}
            onBlur={leaveIdentity}
            error={!!error("code")}
          />
        </Field>
        <div>
          <Field label="Patente" required={!values.noPlate} htmlFor="eq-plate" error={error("plate")} helper={values.noPlate ? "Sin patente: la patente será igual al código." : "Formato ABCD-12 o AB-1234."}>
            <Input
              id="eq-plate" name="plate" className="font-mono" autoComplete="off" disabled={values.noPlate} readOnly={locked}
              value={values.noPlate ? "" : values.plate}
              onChange={(e) => { forgetCalce(); set("plate", e.target.value) }}
              onBlur={leaveIdentity}
              error={!!error("plate")}
            />
          </Field>
          <div className="mt-2">
            <Checkbox
              id="eq-noPlate" label="Sin patente" checked={values.noPlate} disabled={locked}
              onChange={(e) => {
                forgetCalce()
                set("noPlate", e.target.checked)
                lookup({ ...calceInput(values), noPlate: e.target.checked })
              }}
            />
            {values.noPlate && <input type="hidden" name="noPlate" value="1" />}
          </div>
        </div>
        <Field label="Tipo de equipo" required htmlFor="eq-type" error={error("equipmentTypeId")}>
          <OptionSelect
            id="eq-type" name="equipmentTypeId" className={SELECT} placeholder="Elige el tipo…" value={values.equipmentTypeId} error={!!error("equipmentTypeId")}
            disabled={locked}
            onValueChange={(v) => {
              setValues((current) => ({ ...current, equipmentTypeId: v, unit: "" }))
              lookup({ ...calceInput(values), equipmentTypeId: v })
            }}
            options={catalogs.types.map((item) => ({ value: item.id, label: item.name }))}
          />
        </Field>
        <Field label="Marca" required htmlFor="eq-brand" error={error("brandId")} helper="Lista cerrada: las pautas dependen de la marca.">
          <OptionSelect id="eq-brand" name="brandId" className={SELECT} placeholder="Elige la marca…" value={values.brandId} error={!!error("brandId")} onValueChange={(v) => set("brandId", v)} options={catalogs.brands.map((item) => ({ value: item.id, label: item.name }))} />
        </Field>
        <Field label="Modelo" htmlFor="eq-model" error={error("model")}>
          <Input
            id="eq-model" name="model" autoComplete="off" readOnly={locked} value={values.model}
            onChange={(e) => { forgetCalce(); set("model", e.target.value) }}
            onBlur={leaveDetail}
            error={!!error("model")}
          />
        </Field>
        <Field label="Año" htmlFor="eq-year" error={error("year")}>
          <Input
            id="eq-year" name="year" inputMode="numeric" maxLength={4} autoComplete="off" readOnly={locked} value={values.year}
            onChange={(e) => { forgetCalce(); set("year", e.target.value.replace(/\D/g, "")) }}
            onBlur={leaveDetail}
            error={!!error("year")}
          />
        </Field>
        {/* Sólo faenas que ya existen: las nuevas se crean en Administración › Faenas, para no duplicarlas (auditoría 2026-11-13, M12). */}
        <Field label="Faena" required htmlFor="eq-worksite" error={error("worksiteId")}>
          <OptionSelect
            id="eq-worksite" name="worksiteId" className={SELECT} placeholder="Elige la faena…" value={values.worksiteId} error={!!error("worksiteId")} disabled={locked}
            onValueChange={(v) => {
              set("worksiteId", v)
              lookup({ ...calceInput(values), worksiteId: v })
            }}
            options={catalogs.worksites.map((item) => ({ value: item.id, label: item.name }))}
          />
        </Field>
        <Field
          label="Unidad de mantención" required htmlFor="eq-unit" error={error("unit")}
          helper={unitHelper(type?.unit ?? null, unit)}
        >
          <OptionSelect
            id="eq-unit" name="unit" className={SELECT} placeholder="Elige la unidad…" disabled={!type} value={unit ?? ""} error={!!error("unit")}
            onValueChange={(v) => set("unit", v)}
            options={[{ value: "km", label: "Kilómetros" }, { value: "h", label: "Horas" }]}
          />
        </Field>
        <EquipmentPlanFields
          unit={unit}
          schedules={catalogs.schedules}
          values={values}
          readingLocked={false}
          error={error}
          onChange={(patch) => setValues((current) => ({ ...current, ...patch }))}
        />
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        <SubmitButton label={submitLabel} loadingLabel="Guardando…" />
        {cancelHref && <Button asChild variant="secondary"><Link href={cancelHref}>Cancelar</Link></Button>}
      </div>
    </form>
  )
}
