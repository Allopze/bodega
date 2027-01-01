"use client"

import * as React from "react"
import { CaretRight } from "@phosphor-icons/react"
import { EquipmentStage, SystemToggles, type SystemMark, type SystemMarks } from "@/components/fleet/equipment-stage"
import { Checkbox } from "@/components/ui/checkbox"
import { ChoiceCardGroup } from "@/components/ui/choice-card-group"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Textarea } from "@/components/ui/textarea"
import { DRAWING_ASPECT } from "@/lib/fleet/equipment-drawing"
import type { EquipmentDrawingKey } from "@/lib/fleet/equipment-drawings"
import { useEquipmentDrawing } from "@/lib/hooks/use-equipment-drawing"
import {
  ACTION_TYPES, ACTION_TYPE_LABELS, SPECIALTIES, SPECIALTY_LABELS, actionTypeForChecks, type ActionType, type Specialty,
} from "@/lib/mantencion/action-type"
import { EQUIPMENT_SYSTEMS, equipmentSystemsText, type EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import { formatDate } from "@/lib/utils"
import { OtItemListEditor } from "./ot-item-list-editor"

/**
 * Los campos de la solicitud de una OT, compartidos por «Nueva orden» (`new-ot-sheet.tsx`) y «Editar
 * orden» (`edit-ot-sheet.tsx`): el mismo formulario, con lo guardado precargado al editar. Lo que sólo
 * existe al crear (equipo y mecánico) queda en cada hoja.
 */

export interface FormValues {
  vehicleId: string
  repair: boolean
  maintenance: boolean
  requestDate: string
  requesterName: string
  repairDescription: string
  observations: string
  annexItems: string[]
  maintenanceItems: string[]
  assignedToUserId: string
  actionType: ActionType | ""
  specialties: Specialty[]
  executionWorksiteId: string
  affectedSystems: EquipmentSystem[]
  canKeepWorking: boolean | null
}

/** Lo que pide la OT, en la única pregunta de clasificación que queda a la vista (crítica 2026-12-01, P2). */
export type RequestKind = "reparacion" | "mantencion" | "ambas"

const REQUEST_KINDS: Array<{ value: RequestKind; label: string }> = [
  { value: "reparacion", label: "Reparación" },
  { value: "mantencion", label: "Mantención" },
  { value: "ambas", label: "Las dos" },
]

/** «Reparación», «Mantención» o «Las dos» según las casillas del talonario; `null` sin ninguna marcada. */
export function requestKindOf(checks: { repair: boolean; maintenance: boolean }): RequestKind | null {
  if (checks.repair && checks.maintenance) return "ambas"
  if (checks.repair) return "reparacion"
  if (checks.maintenance) return "mantencion"
  return null
}

function checksForKind(kind: RequestKind): { repair: boolean; maintenance: boolean } {
  return { repair: kind !== "mantencion", maintenance: kind !== "reparacion" }
}

/**
 * Cambia lo que se pide y, con eso, las casillas del talonario. El tipo de acción lo sigue con la regla de siempre
 * (`actionTypeForChecks`: reparación = correctiva, mantención = preventiva, las dos = sin deducir) mientras nadie
 * haya elegido otro a mano: uno elegido en «Más opciones» (p. ej. predictiva) no se pisa. Un tipo vacío, o igual al
 * que dicen las casillas, cuenta como «sigue a lo que se pide».
 */
export function withRequestKind<T extends Pick<FormValues, "repair" | "maintenance" | "actionType">>(current: T, kind: RequestKind): T {
  const checks = checksForKind(kind)
  const follows = current.actionType === "" || current.actionType === actionTypeForChecks(current)
  return { ...current, ...checks, ...(follows ? { actionType: actionTypeForChecks(checks) ?? "" } : {}) }
}

/** Líneas sin texto fuera: la lista guarda también las que se están escribiendo. */
function cleanItems(items: string[]): string[] {
  return items.map((item) => item.trim()).filter(Boolean)
}

export interface DiscardNotices {
  /** Qué se borra al guardar porque Reparación quedó desmarcada; `null` si no hay nada que perder. */
  repair: string | null
  /** Idem para Mantención. */
  maintenance: string | null
}

/**
 * Lo que `requestPayload` descarta al guardar y el formulario ya no muestra: la descripción y los trabajos anexos
 * de una Reparación desmarcada, las mantenciones solicitadas de una Mantención desmarcada (OT4-6). Se dice junto
 * a la casilla, antes de guardar: quien la desmarca a mano sabe qué pierde, sin un diálogo de confirmación.
 */
export function discardNotices(values: Pick<FormValues, "repair" | "maintenance" | "repairDescription" | "annexItems" | "maintenanceItems">): DiscardNotices {
  let repair: string | null = null
  if (!values.repair) {
    const annex = cleanItems(values.annexItems).length
    const parts = [
      values.repairDescription.trim() ? "la descripción" : null,
      annex === 1 ? "1 trabajo anexo" : annex > 1 ? `${annex} trabajos anexos` : null,
    ].filter((part): part is string => part !== null)
    if (parts.length > 0) repair = `Al guardar se ${parts.length > 1 || annex > 1 ? "borran" : "borra"} ${parts.join(" y ")}.`
  }
  let maintenance: string | null = null
  if (!values.maintenance) {
    const lines = cleanItems(values.maintenanceItems).length
    if (lines > 0) maintenance = `Al guardar se ${lines > 1 ? "borran" : "borra"} ${lines === 1 ? "1 mantención solicitada" : `${lines} mantenciones solicitadas`}.`
  }
  return { repair, maintenance }
}

/**
 * Lo que comparten el alta y la edición. Los ítems de un tipo desmarcado NO viajan (OT-5): su lista
 * queda oculta en el formulario, y mandarla dejaba ítems que nadie ve (y errores de un campo invisible).
 */
function requestPayload(values: FormValues) {
  return {
    repair: values.repair,
    maintenance: values.maintenance,
    requestDate: values.requestDate,
    requesterName: values.requesterName.trim(),
    repairDescription: values.repair ? values.repairDescription.trim() || null : null,
    observations: values.observations.trim() || null,
    annexItems: values.repair ? cleanItems(values.annexItems) : [],
    maintenanceItems: values.maintenance ? cleanItems(values.maintenanceItems) : [],
    actionType: values.actionType || null,
    specialties: values.specialties,
    executionWorksiteId: values.executionWorksiteId || null,
    affectedSystems: values.affectedSystems,
    // Sólo se envía con reparación: sin ella no se pregunta y la base lo rechaza.
    canKeepWorking: values.repair ? values.canKeepWorking : null,
  }
}

/** Lo que viaja en el campo `payload` del alta: el `createWorkOrderSchema`. */
export function buildCreatePayload(values: FormValues, clientRequestId: string) {
  return {
    clientRequestId,
    vehicleId: values.vehicleId,
    ...requestPayload(values),
    assignedToUserId: values.assignedToUserId || null,
  }
}

/** Lo que recibe `editWorkOrderAction`: el `editWorkOrderSchema`, con la versión que el formulario vio al abrirse. */
export function buildEditPayload(values: FormValues, base: { workOrderId: string; expectedVersion: number }) {
  return { ...base, ...requestPayload(values) }
}

/** Los campos que el formulario dibuja ahora: un error de otro campo no se vería (OT-5). */
export function visibleFieldKeys(values: Pick<FormValues, "repair" | "maintenance">, options: { create: boolean; executionWorksite: boolean; mechanic: boolean }): Set<string> {
  const keys = ["actionType", "specialties", "repair", "maintenance", "requestDate", "requesterName", "observations", "affectedSystems"]
  if (values.repair) keys.push("repairDescription", "annexItems", "canKeepWorking")
  if (values.maintenance) keys.push("maintenanceItems")
  if (options.executionWorksite) keys.push("executionWorksiteId")
  if (options.create) keys.push("vehicleId")
  if (options.create && options.mechanic) keys.push("assignedToUserId")
  return new Set(keys)
}

/**
 * Mensaje de un error por campo que apunta a un campo que NO se ve (una lista oculta, un campo que este
 * formulario no tiene): si sólo se pintara «bajo su campo» el envío fallaría sin una sola pista. `undefined`
 * si todos los errores caen en campos visibles.
 */
export function hiddenFieldMessage(errors: Record<string, string[]> | undefined, visible: ReadonlySet<string>): string | undefined {
  if (!errors) return undefined
  for (const [key, messages] of Object.entries(errors)) {
    if (!visible.has(key) && messages[0]) return messages[0]
  }
  return undefined
}

export interface OtRequestFieldsProps {
  values: FormValues
  setValues: React.Dispatch<React.SetStateAction<FormValues>>
  /** Primer mensaje de error de alguno de esos campos. */
  fieldError: (...keys: string[]) => string | undefined
  /** `ops.mantencion.ot_action_type_required` encendido: sólo marca el campo; lo exige el servidor. */
  actionTypeRequired?: boolean
  /** Faenas elegibles como «Faena de ejecución» (sin la del equipo). Sin ellas, el campo no se ofrece. */
  executionOptions: Array<{ value: string; label: string }>
  /**
   * «Editar orden»: cambiar lo que se pide con contenido ya escrito avisa qué se pierde al guardar (OT4-6), sin
   * diálogo. En el alta no hay nada guardado que perder.
   */
  editing?: boolean
  /**
   * Faena a la que se carga el costo de la orden (la del equipo): se muestra de sólo lectura dentro de «Más datos de la
   * orden». Sin ella (aún no hay equipo elegido) no se dibuja.
   */
  imputationWorksite?: string | null
  /** El equipo elegido, para señalar en su dibujo la parte que falla; `null`/ausente = todavía no hay. */
  equipment?: { code: string; drawingKey: EquipmentDrawingKey | null; tracked: boolean } | null
}

/**
 * De «¿Qué se pide?» a «Observaciones», en el orden del talonario, y «Más opciones» al final. Una sola pregunta de
 * clasificación queda a la vista: el tipo de acción se deduce de ella (`withRequestKind`) y se corrige, junto con las
 * especialidades y la faena de ejecución, en «Más opciones», que se abre sola si hay que elegir el tipo o si uno de sus
 * campos trae un error.
 */
export function OtRequestFields({ values, setValues, fieldError, actionTypeRequired, executionOptions, editing = false, imputationWorksite = null, equipment = null }: OtRequestFieldsProps) {
  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((current) => ({ ...current, [key]: value }))
  const toggleSpecialty = (specialty: Specialty, checked: boolean) => setValues((current) => ({
    ...current,
    specialties: SPECIALTIES.filter((value) => (value === specialty ? checked : current.specialties.includes(value))),
  }))

  const notices = editing ? discardNotices(values) : { repair: null, maintenance: null }
  const discardText = [notices.repair, notices.maintenance].filter((text): text is string => text !== null)
  const kind = requestKindOf(values)
  const kindError = fieldError("repair", "maintenance")

  return (
    <>
      <AffectedSystemsField
        value={values.affectedSystems}
        repair={values.repair}
        canKeepWorking={values.canKeepWorking}
        equipment={equipment}
        error={fieldError("affectedSystems")}
        onChange={(affectedSystems) => setValues((current) => ({ ...current, affectedSystems }))}
      />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-[var(--color-text)]">¿Qué se pide? <span aria-hidden className="text-[var(--color-danger)]">*</span></legend>
        <SegmentedControl
          variant="segmented"
          ariaLabel="Qué se pide"
          items={REQUEST_KINDS.map((option) => ({
            key: option.value,
            label: option.label,
            active: kind === option.value,
            onClick: () => setValues((current) => withRequestKind(current, option.value)),
          }))}
        />
        {kindError && <p role="alert" className="text-xs text-[var(--color-danger)]">{kindError}</p>}
        {/* Región viva siempre presente: el aviso aparece al cambiar lo que se pide y un lector de pantalla lo anuncia. */}
        <div role="status" className="flex flex-col gap-1 empty:hidden">
          {discardText.map((text) => <p key={text} className="text-xs text-[var(--color-warning-ink)]">{text}</p>)}
        </div>
      </fieldset>

      {values.repair && (
        <Field label="Reparación" htmlFor="ot-reparacion-desc" required error={fieldError("repairDescription")}>
          <Textarea
            id="ot-reparacion-desc"
            value={values.repairDescription}
            maxLength={2000}
            rows={3}
            placeholder="Ej. Pierde aceite por el cárter y hace ruido al frenar."
            onChange={(event) => set("repairDescription", event.target.value)}
          />
        </Field>
      )}

      {values.repair && (
        <CanKeepWorkingField
          value={values.canKeepWorking}
          required={!editing}
          error={fieldError("canKeepWorking")}
          onChange={(canKeepWorking) => setValues((current) => ({ ...current, canKeepWorking }))}
        />
      )}

      {values.repair && (
        <OtItemListEditor
          idPrefix="ot-anexo"
          legend="Trabajos anexos (reparación)"
          helper="Opcional."
          placeholder="Ej. Cambiar pastillas de freno"
          items={values.annexItems}
          onChange={(next) => set("annexItems", next)}
          error={fieldError("annexItems")}
        />
      )}

      {values.maintenance && (
        <OtItemListEditor
          idPrefix="ot-mant"
          legend="Mantenciones solicitadas o asignadas en taller"
          helper="El mecánico marca Sí o No al terminar."
          placeholder="Ej. Cambio de aceite y filtros"
          items={values.maintenanceItems}
          onChange={(next) => set("maintenanceItems", next)}
          error={fieldError("maintenanceItems")}
        />
      )}

      <MoreOptions
        values={values}
        setValues={setValues}
        fieldError={fieldError}
        actionTypeRequired={actionTypeRequired}
        executionOptions={executionOptions}
        toggleSpecialty={toggleSpecialty}
      />

      <MoreData values={values} set={set} fieldError={fieldError} imputationWorksite={imputationWorksite} />
    </>
  )
}

export interface AffectedSystemsFieldProps {
  value: EquipmentSystem[]
  onChange: (value: EquipmentSystem[]) => void
  /** Con reparación se pregunta qué parte falla; sin ella, en qué parte se trabaja. */
  repair: boolean
  error?: string
  /** Respuesta vigente: con «No, queda detenido» las partes se pintan detenidas; cambia al contestarla. */
  canKeepWorking?: boolean | null
  /** El equipo elegido, para señalar en su dibujo la parte que falla; `null`/ausente = sin dibujo. */
  equipment?: { code: string; drawingKey: EquipmentDrawingKey | null; tracked: boolean } | null
}

/**
 * Las partes del equipo elegido: el dibujo (si el modelo tiene uno) y los botones, que sirven al tacto, al teclado y al
 * lector de pantalla. Es opcional y admite varias: quien no la sabe la deja en blanco. Lo comparten la solicitud de la
 * OT y «Corregir tipo de acción».
 */
export function AffectedSystemsField({
  value, onChange, repair, error, canKeepWorking = null, equipment = null,
}: AffectedSystemsFieldProps) {
  const labelId = React.useId()
  const helpId = React.useId()
  const label = repair ? "¿Qué parte falla?" : "¿En qué parte se trabaja?"
  const drawingKey = equipment?.drawingKey ?? null
  const drawing = useEquipmentDrawing(drawingKey)
  // La primera frase sólo tiene sentido si hay un camión que tocar.
  const help = [drawingKey ? "Tócala en el dibujo." : null, "Pueden ser varias. Si no lo sabes, déjalo en blanco."].filter(Boolean).join(" ")
  // Si la falla detiene el equipo, las partes se pintan detenidas; el color sigue la respuesta y cambia al contestarla.
  const mark: SystemMark = repair && canKeepWorking === false ? "stopped" : "working"
  const marks: SystemMarks = new Map(value.map((system) => [system, mark]))
  const toggle = (system: EquipmentSystem) => onChange(
    EQUIPMENT_SYSTEMS.filter((item) => (item === system ? !value.includes(item) : value.includes(item))),
  )

  return (
    <div className="flex flex-col gap-2">
      {/* No es `Field`: son varios controles (el dibujo y sus botones) sin un único input que rotular. */}
      <p id={labelId} className="text-sm font-medium leading-tight text-[var(--color-text)]">{label}</p>
      <p id={helpId} className="text-xs text-[var(--color-text-subtle)]">{help}</p>
      {drawingKey && (
        <div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--color-border)]">
          {drawing && equipment ? (
            <EquipmentStage
              drawing={drawing}
              code={equipment.code}
              tracked={equipment.tracked}
              alt={value.length
                ? `Partes elegidas: ${equipmentSystemsText(value, { tracked: equipment.tracked })}.`
                : "Ninguna parte elegida."}
              marks={marks}
              labels={false}
              hint="tócala para marcarla"
              onSelect={(system) => { if (system) toggle(system) }}
            />
          ) : (
            // Mientras llega el dibujo: el recuadro guarda su proporción para que el formulario no salte.
            <div className="bg-[var(--color-surface-2)]" style={{ aspectRatio: DRAWING_ASPECT }} />
          )}
        </div>
      )}
      <SystemToggles label={label} pressed={new Set(value)} onToggle={toggle} tracked={equipment?.tracked} describedBy={helpId} />
      {error && <p role="alert" className="text-xs text-[var(--color-danger)]">{error}</p>}
    </div>
  )
}

const CAN_KEEP_WORKING_OPTIONS = [
  { value: "yes", title: "Sí, sigue trabajando", tone: "neutral" },
  { value: "no", title: "No, queda detenido", tone: "negative" },
] as const

export interface CanKeepWorkingFieldProps {
  value: boolean | null
  onChange: (value: boolean) => void
  /** Primer mensaje de error del campo: sólo se pinta si todavía no se responde. */
  error?: string
  /** En el alta la respuesta es obligatoria y lleva asterisco; al editar o corregir se precarga y no lo es. */
  required?: boolean
}

/** «¿Puede seguir trabajando?»: se pregunta sólo por una reparación. Lo comparten la solicitud de la OT y «Corregir tipo de acción». */
export function CanKeepWorkingField({ value, onChange, error, required = true }: CanKeepWorkingFieldProps) {
  const labelId = React.useId()
  const errorId = React.useId()
  // El aviso pide responder: respondida, sobra aunque todavía no se reenvíe.
  const shown = value === null ? error : undefined
  const answer = value === null ? null : value ? "yes" : "no"

  return (
    <div className="flex flex-col gap-2">
      <p id={labelId} className="text-sm font-medium leading-tight text-[var(--color-text)]">
        ¿Puede seguir trabajando?{required && <> <span aria-hidden className="text-[var(--color-danger)]">*</span></>}
      </p>
      <ChoiceCardGroup
        variant="compact"
        className="grid-cols-1 sm:grid-cols-2"
        aria-labelledby={labelId}
        aria-describedby={shown ? errorId : undefined}
        required={required}
        options={CAN_KEEP_WORKING_OPTIONS}
        value={answer}
        onChange={(next) => onChange(next === "yes")}
      />
      {shown && <p id={errorId} role="alert" className="text-xs text-[var(--color-danger)]">{shown}</p>}
    </div>
  )
}

/** Ayuda del tipo de acción: de dónde sale el que está elegido, sin explicar casillas que ya no se ven. */
function actionTypeHelper(values: Pick<FormValues, "repair" | "maintenance" | "actionType">, required: boolean): string {
  const derived = actionTypeForChecks(values)
  if (derived === null) return required ? "Con reparación y mantención no se deduce: elígelo." : "Con reparación y mantención no se deduce: elígelo si lo sabes."
  if (values.actionType === derived) return "Sale de lo que se pide. Cámbialo sólo si no corresponde."
  return `Por lo que se pide sería ${ACTION_TYPE_LABELS[derived].toLowerCase()}.`
}

/**
 * «Más opciones»: tipo de acción, especialidades y faena de ejecución, plegados. El rótulo dice lo vigente sin abrirlo
 * («Tipo de acción: Correctiva · Mecánica»), igual que «Más opciones · Origen» de las inspecciones. Se abre solo
 * cuando hay algo que decidir aquí: el tipo es obligatorio y no se dedujo, o el servidor devolvió un error de uno de
 * estos campos (un error dentro de un pliegue cerrado no se vería).
 */
function MoreOptions({
  values, setValues, fieldError, actionTypeRequired = false, executionOptions, toggleSpecialty,
}: Pick<OtRequestFieldsProps, "values" | "setValues" | "fieldError" | "actionTypeRequired" | "executionOptions"> & {
  toggleSpecialty: (specialty: Specialty, checked: boolean) => void
}) {
  const insideError = fieldError("actionType") ?? fieldError("specialties") ?? fieldError("executionWorksiteId")
  const mustOpen = (actionTypeRequired && values.actionType === "") || !!insideError

  const executionName = executionOptions.find((option) => option.value === values.executionWorksiteId)?.label
  const summary = [
    `Tipo de acción: ${values.actionType ? ACTION_TYPE_LABELS[values.actionType] : "Sin clasificar"}`,
    values.specialties.length ? values.specialties.map((specialty) => SPECIALTY_LABELS[specialty]).join(", ") : null,
    executionName ? `Se ejecuta en ${executionName}` : null,
  ].filter(Boolean).join(" · ")

  return (
    <Fold title="Más opciones" summary={summary} forceOpen={mustOpen}>
        <Field
          label="Tipo de acción"
          htmlFor="ot-tipo-accion"
          required={actionTypeRequired}
          error={fieldError("actionType")}
          helper={actionTypeHelper(values, actionTypeRequired)}
        >
          <OptionSelect
            id="ot-tipo-accion"
            emptyLabel={actionTypeRequired ? undefined : "Sin clasificar"}
            placeholder="Elige el tipo de acción"
            options={ACTION_TYPES.map((type) => ({ value: type, label: ACTION_TYPE_LABELS[type] }))}
            value={values.actionType}
            // Elegirlo no toca lo que se pide: hacerlo borraba, al guardar, la descripción y los anexos de una OT ya pedida (OT4-6).
            onValueChange={(value) => setValues((current) => ({
              ...current,
              actionType: (ACTION_TYPES as readonly string[]).includes(value) ? (value as ActionType) : "",
            }))}
          />
        </Field>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-[var(--color-text)]">Especialidades</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {SPECIALTIES.map((specialty) => (
              <Checkbox
                key={specialty}
                id={`ot-esp-${specialty}`}
                label={SPECIALTY_LABELS[specialty]}
                checked={values.specialties.includes(specialty)}
                onChange={(event) => toggleSpecialty(specialty, event.target.checked)}
              />
            ))}
          </div>
          {fieldError("specialties") && <p role="alert" className="text-xs text-[var(--color-danger)]">{fieldError("specialties")}</p>}
        </fieldset>

        {executionOptions.length > 0 && (
          <Field label="Faena de ejecución (opcional)" htmlFor="ot-faena-ejecucion" error={fieldError("executionWorksiteId")} helper="Sólo si el trabajo se hará en el taller de otra faena. Si lo dejas vacío, se hace en la del equipo.">
            <OptionSelect
              id="ot-faena-ejecucion"
              emptyLabel="La misma del equipo"
              options={executionOptions}
              value={values.executionWorksiteId}
              onValueChange={(value) => setValues((current) => ({ ...current, executionWorksiteId: value }))}
            />
          </Field>
        )}
    </Fold>
  )
}

/** Un pliegue con su rótulo y lo vigente en el resumen; `forceOpen` lo abre cuando hay algo que decidir o un error que mostrar. */
function Fold({ title, summary, forceOpen, children }: { title: string; summary: string; forceOpen: boolean; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  return (
    <details
      open={open || forceOpen}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group rounded-[var(--radius-lg)] border border-[var(--color-border)]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] sm:min-h-9 [&::-webkit-details-marker]:hidden">
        <CaretRight size={14} aria-hidden className="shrink-0 group-open:rotate-90" />
        <span>{title} <span className="font-normal">· {summary}</span></span>
      </summary>
      <div className="flex flex-col gap-4 border-t border-[var(--color-border)] px-3 py-3">
        {children}
      </div>
    </details>
  )
}

/**
 * «Más datos de la orden» (SIM-OT-12): fecha, solicitante, observaciones y la faena que paga, plegados. Fecha y
 * solicitante vienen precargados y casi nunca se tocan; el rótulo los dice sin abrirlo. Se abre solo si falta uno de
 * los dos obligatorios o si el servidor devolvió un error de alguno de estos campos.
 */
function MoreData({ values, set, fieldError, imputationWorksite }: {
  values: FormValues
  set: <K extends keyof FormValues>(key: K, value: FormValues[K]) => void
  fieldError: (...keys: string[]) => string | undefined
  imputationWorksite: string | null
}) {
  const insideError = fieldError("requestDate") ?? fieldError("requesterName") ?? fieldError("observations")
  const missing = !values.requestDate || !values.requesterName.trim()
  const summary = [
    values.requestDate ? formatDate(values.requestDate) : "sin fecha",
    values.requesterName.trim() ? `Pide ${values.requesterName.trim()}` : "sin solicitante",
    values.observations.trim() ? "con observaciones" : null,
  ].filter(Boolean).join(" · ")
  return (
    <Fold title="Más datos de la orden" summary={summary} forceOpen={missing || !!insideError}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Fecha de la orden" htmlFor="ot-fecha" required error={fieldError("requestDate")}>
          <DatePicker id="ot-fecha" value={values.requestDate} onChange={(iso) => set("requestDate", iso)} ariaLabel="Fecha de la orden" />
        </Field>
        <Field label="Solicitante" htmlFor="ot-solicitante" required error={fieldError("requesterName")}>
          <Input id="ot-solicitante" value={values.requesterName} maxLength={120} onChange={(event) => set("requesterName", event.target.value)} />
        </Field>
      </div>
      <Field label="Observaciones" htmlFor="ot-observaciones" error={fieldError("observations")}>
        <Textarea id="ot-observaciones" value={values.observations} maxLength={2000} rows={2} onChange={(event) => set("observations", event.target.value)} />
      </Field>
      {imputationWorksite && (
        <Field label="Faena que paga la orden" htmlFor="ot-faena-imputacion" helper="Es la faena del equipo y no se cambia aquí: a ella se carga el costo de la orden.">
          <Input id="ot-faena-imputacion" value={imputationWorksite} readOnly />
        </Field>
      )}
    </Fold>
  )
}
