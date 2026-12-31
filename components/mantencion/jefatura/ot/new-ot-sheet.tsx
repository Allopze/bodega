"use client"

import * as React from "react"
import { useActionState } from "react"
import { useRouter } from "next/navigation"
import { Plus } from "@phosphor-icons/react"
import { createWorkOrderAction } from "@/app/(app)/mantencion/ot/actions"
import {
  Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from "@/components/admin/sheet"
import { Button } from "@/components/ui/button"
import { Combobox } from "@/components/ui/combobox"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { useEnterAdvancesFields } from "@/lib/hooks/use-enter-advances-fields"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { toast } from "@/lib/toast"
import type { WorkOrderEquipmentOption } from "@/lib/services/mantencion/work-orders/query"
import { actionTypeForChecks } from "@/lib/mantencion/action-type"
import { mechanicAppStateText, type MechanicAppState } from "@/lib/mantencion/app-connection"
import { equipmentSystemsOf, type EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import {
  buildCreatePayload, hiddenFieldMessage, OtRequestFields, visibleFieldKeys, type FormValues,
} from "./ot-request-fields"
import { DiscardConfirm, useDiscardGuard } from "./ot-action-dialogs"

// El formulario compartido vive en `ot-request-fields.tsx`; se reexporta por quien ya lo importaba desde aquí.
export { buildCreatePayload }
export type { FormValues }

export interface NewOtSheetProps {
  equipment: WorkOrderEquipmentOption[]
  /** Sólo con `mant:ot:manage`: asignar al crear a cualquier mecánico (opcional). `null` oculta el selector. */
  mechanics: Array<{ id: string; name: string; worksiteNames: string[]; appState?: MechanicAppState }> | null
  /**
   * Los mecánicos de las faenas de quien crea, si no es un rol global.
   * - Con `mechanics` (administrador de contrato, que gestiona sus faenas): al elegir el equipo, el selector parte con el
   *   mecánico de su faena si hay uno solo; se puede cambiar por otro o dejar por asignar.
   * - Sin `mechanics` (sólo `mant:ot:create`): la OT queda asignada al de la faena; si hay varios, se elige entre ellos.
   *   El servidor aplica la misma regla.
   */
  worksiteMechanics?: Array<{ id: string; name: string; worksiteId: string }> | null
  /** Hoy en Chile (`todayInChile()` del servidor): fecha por defecto de la OT. */
  today: string
  /** Nombre de quien crea: SOLICITANTE por defecto, editable. */
  defaultRequesterName: string
  /** Rótulo del botón que abre el formulario (por defecto «Nueva orden»). */
  triggerLabel?: string
  triggerVariant?: "primary" | "secondary"
  /**
   * `ops.mantencion.ot_action_type_required` encendido: el tipo de acción es obligatorio. Sólo marca el campo; quien
   * lo exige es el servidor. La página de Órdenes y la ficha del equipo lo pasan con el valor de la configuración;
   * sin la prop, el campo se ofrece como opcional.
   */
  actionTypeRequired?: boolean
  /** Faenas elegibles como «Faena de ejecución». Sin ellas, el campo no se ofrece. */
  worksites?: Array<{ id: string; name: string }>
  /** Equipo que viene elegido al abrir (la ficha del equipo lo precarga); sin él, se busca uno. */
  defaultVehicleId?: string
  /** Con qué parte el formulario (lo usa la ficha del equipo): lo que se pide, las partes y las mantenciones. */
  preset?: { repair: boolean; maintenance: boolean; affectedSystems?: EquipmentSystem[]; maintenanceItems?: string[] }
  /** Tras crear la orden: si viene, la hoja se cierra y avisa sin navegar; quien lo pasa decide qué hacer con ella. */
  onCreated?: (order: { id: string; folio: string }) => void
}

/** El mecánico con que parte el selector de quien gestiona sus faenas: el de la faena del equipo, si es el único. */
function suggestedMechanic(props: Pick<NewOtSheetProps, "equipment" | "mechanics" | "worksiteMechanics">, vehicleId: string): string {
  if (!props.mechanics || !props.worksiteMechanics) return ""
  const worksiteId = props.equipment.find((item) => item.id === vehicleId)?.worksiteId
  const own = props.worksiteMechanics.filter((mechanic) => mechanic.worksiteId === worksiteId)
  return own.length === 1 ? own[0]!.id : ""
}

/** Parte pidiendo una reparación (lo más común) y con el tipo de acción que eso deduce: correctiva; el `preset` manda si viene. */
function initialValues(props: NewOtSheetProps): FormValues {
  const checks = props.preset
    ? { repair: props.preset.repair, maintenance: props.preset.maintenance }
    : { repair: true, maintenance: false }
  return {
    vehicleId: props.defaultVehicleId ?? "", ...checks, requestDate: props.today, requesterName: props.defaultRequesterName,
    repairDescription: "", observations: "", annexItems: [], maintenanceItems: [...(props.preset?.maintenanceItems ?? [])],
    assignedToUserId: suggestedMechanic(props, props.defaultVehicleId ?? ""),
    actionType: actionTypeForChecks(checks) ?? "", specialties: [], executionWorksiteId: "",
    affectedSystems: equipmentSystemsOf(props.preset?.affectedSystems), canKeepWorking: null,
  }
}

/**
 * Hoja de «Nueva orden» controlada desde fuera. Al abrir (de cerrada a abierta) el formulario parte limpio y con el
 * `preset` de ese momento; la clave de idempotencia nace ahí. Con cambios escritos, cerrar (Esc, clic fuera o
 * «Cancelar») pregunta antes de descartarlos (UI-OT-6).
 */
export function NewWorkOrderSheet({ open, onOpenChange, ...props }: NewOtSheetProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [values, setValues] = React.useState<FormValues>(() => initialValues(props))
  // La clave de idempotencia nace al abrir: un reintento tras un fallo de red no duplica la OT.
  const [clientRequestId, setClientRequestId] = React.useState("")
  const [wasOpen, setWasOpen] = React.useState(false)
  // A quién devolver el foco al cerrar: ya no hay `SheetTrigger` que lo recuerde.
  const opener = React.useRef<HTMLElement | null>(null)
  // Al abrir (de cerrada a abierta) los valores parten limpios y con el `preset` de ese momento.
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setValues(initialValues(props))
  }
  React.useEffect(() => {
    if (open) setClientRequestId(crypto.randomUUID())
  }, [open])
  const dirty = JSON.stringify(values) !== JSON.stringify(initialValues(props))
  const guard = useDiscardGuard(dirty, () => onOpenChange(false), false)

  return (
    <>
      <Sheet open={open} onOpenChange={(next) => { if (next) onOpenChange(true); else guard.requestClose() }}>
        <SheetContent
          className="sm:max-w-xl"
          onOpenAutoFocus={() => {
            // Radix llama aquí antes de mover el foco: se guarda quién lo tenía para devolvérselo al cerrar.
            opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          }}
          onCloseAutoFocus={(event) => {
            const target = opener.current
            opener.current = null
            // Sólo si sigue en el documento: el botón pudo desaparecer mientras la hoja estaba abierta.
            if (!target || !target.isConnected) return
            event.preventDefault()
            target.focus()
          }}
        >
          {/* El formulario se monta al abrir: sus errores y su estado empiezan limpios en cada apertura (UI-OT-15). */}
          {open && (
            <NewOtForm
              {...props}
              values={values}
              setValues={setValues}
              clientRequestId={clientRequestId}
              onCancel={() => guard.requestClose()}
              onDone={() => onOpenChange(false)}
            />
          )}
        </SheetContent>
      </Sheet>
      <DiscardConfirm open={guard.asking} onCancel={() => guard.setAsking(false)} onDiscard={() => { guard.setAsking(false); onOpenChange(false) }} />
    </>
  )
}

/**
 * CTA del encabezado. El botón se construye aquí, en el cliente, y no lo recibe
 * la página: ver la nota de `SheetTrigger` en `@/components/ui/sheet`.
 */
export function NewWorkOrderCta(props: NewOtSheetProps) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      {/* UI-FIC-10: la misma altura que los botones vecinos de la cabecera (`sm`). */}
      <Button
        variant={props.triggerVariant ?? "primary"}
        size="sm"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event) => {
          // En Safari el clic no enfoca el botón: se enfoca aquí para que al cerrar la hoja el foco vuelva a él.
          event.currentTarget.focus()
          setOpen(true)
        }}
      >
        <Plus size={14} className="mr-1.5" aria-hidden /> {props.triggerLabel ?? "Nueva orden"}
      </Button>
      <NewWorkOrderSheet {...props} open={open} onOpenChange={setOpen} />
    </>
  )
}

function NewOtForm({
  values, setValues, clientRequestId, onCancel, onDone, ...props
}: NewOtSheetProps & {
  values: FormValues
  setValues: React.Dispatch<React.SetStateAction<FormValues>>
  clientRequestId: string
  onCancel: () => void
  onDone: () => void
}) {
  const router = useRouter()
  const formRef = React.useRef<HTMLFormElement>(null)
  // Enter avanza de campo y no envía la orden a medias (UI-OT-5); el hook necesita el formulario ya montado.
  useEnterAdvancesFields(formRef)

  const [state, formAction] = useActionState<ActionState & { data?: Record<string, unknown> }, FormData>(async (prev, formData) => {
    const result = await createWorkOrderAction(prev, formData)
    if (result.ok) {
      const id = String(result.data?.id ?? "")
      const folio = String(result.data?.folio ?? "")
      onDone()
      toast.success(folio ? `Orden ${folio} creada` : "Orden creada")
      // Con `onCreated`, quien abrió la hoja decide qué hacer: no se navega a la ficha nueva.
      if (props.onCreated) props.onCreated({ id, folio })
      else if (id) router.push(`/mantencion/ot/${id}`)
    }
    // Los errores se muestran en el formulario, no además en un toast.
    return result
  }, INITIAL_STATE)

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => setValues((current) => ({ ...current, [key]: value }))
  const errors = state.ok ? undefined : state.fieldErrors
  const fieldError = (...keys: string[]) => keys.map((key) => errors?.[key]?.[0]).find(Boolean)

  const equipmentOptions = props.equipment.map((item) => ({
    value: item.id,
    label: item.plate && item.plate !== item.code ? `${item.code} · ${item.plate}` : item.code,
    hint: `${item.typeName} · ${item.worksiteName}`,
  }))
  const chosen = props.equipment.find((item) => item.id === values.vehicleId)
  const mechanicOptions = (props.mechanics ?? []).map((mechanic) => ({
    value: mechanic.id,
    // Además de sus faenas, si la orden le llega a la app o sólo por correo (AV-7, F9): al crearla ya asignada también se dice.
    label: [
      mechanic.worksiteNames.length ? `${mechanic.name} · ${mechanic.worksiteNames.join(", ")}` : mechanic.name,
      mechanicAppStateText(mechanic.appState),
    ].filter(Boolean).join(" · "),
  }))
  const faenaMechanics = props.worksiteMechanics && chosen
    ? props.worksiteMechanics.filter((mechanic) => mechanic.worksiteId === chosen.worksiteId)
    : []
  const executionOptions = (props.worksites ?? [])
    .filter((worksite) => worksite.id !== chosen?.worksiteId)
    .map((worksite) => ({ value: worksite.id, label: worksite.name }))
  const payload = JSON.stringify(buildCreatePayload(values, clientRequestId))
  // Un error de un campo que no se ve (p. ej. una lista de ítems oculta) no puede quedar mudo: va como mensaje general.
  const hasFieldErrors = !!errors && Object.keys(errors).length > 0
  const visibleKeys = visibleFieldKeys(values, {
    create: true,
    executionWorksite: executionOptions.length > 0,
    mechanic: !!props.mechanics || (!!props.worksiteMechanics && faenaMechanics.length > 1),
  })
  const generalMessage = state.ok ? undefined : hasFieldErrors ? hiddenFieldMessage(errors, visibleKeys) : state.message || undefined

  return (
    <form ref={formRef} action={formAction} className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <div>
          <SheetTitle>Nueva orden de trabajo</SheetTitle>
          <SheetDescription>
            Le avisamos a Mantención y la orden queda en tu nombre.
          </SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>

      <SheetBody className="space-y-4">
        {generalMessage && (
          <p role="alert" tabIndex={-1} data-form-alert className="text-sm text-[var(--color-danger-ink)]">{generalMessage}</p>
        )}
        <input type="hidden" name="payload" value={payload} />

        <FieldGroup>
          {/* SIM-OT-7: con el equipo ya dado (la ficha lo precarga) no hay nada que elegir: se muestra como dato, no como buscador. */}
          {props.defaultVehicleId && chosen ? (
            <Field label="Equipo" htmlFor="ot-equipo" error={fieldError("vehicleId")} helper={`${chosen.typeName} · ${chosen.worksiteName}`}>
              <Input id="ot-equipo" value={chosen.plate && chosen.plate !== chosen.code ? `${chosen.code} · ${chosen.plate}` : chosen.code} readOnly />
            </Field>
          ) : (
            <Field
              label="Equipo"
              htmlFor="ot-equipo"
              required
              error={fieldError("vehicleId")}
            >
              <Combobox
                id="ot-equipo"
                options={equipmentOptions}
                value={values.vehicleId}
                onChange={(value) => {
                  // El mecánico elegido es de la faena del equipo anterior: con otro equipo se vuelve a elegir.
                  // La faena de ejecución no puede ser la del equipo: con otro equipo se vuelve a elegir.
                  setValues((current) => ({ ...current, vehicleId: value, executionWorksiteId: "", ...(props.worksiteMechanics ? { assignedToUserId: suggestedMechanic(props, value) } : {}) }))
                }}
                placeholder="Busca por código o patente"
              />
            </Field>
          )}

          <OtRequestFields
            values={values}
            setValues={setValues}
            fieldError={fieldError}
            actionTypeRequired={props.actionTypeRequired}
            executionOptions={executionOptions}
            imputationWorksite={chosen?.worksiteName ?? null}
            equipment={chosen ? { code: chosen.code, drawingKey: chosen.drawingKey, tracked: chosen.tracked } : null}
          />

          {props.mechanics && (
            <Field label="Mecánico (opcional)" htmlFor="ot-mecanico" error={fieldError("assignedToUserId")} helper="Si lo dejas vacío, la orden queda por asignar hasta que la asignes.">
              <OptionSelect
                id="ot-mecanico"
                emptyLabel="Dejar por asignar"
                options={mechanicOptions}
                value={values.assignedToUserId}
                onValueChange={(value) => set("assignedToUserId", value)}
              />
            </Field>
          )}

          {!props.mechanics && props.worksiteMechanics && chosen && (
            faenaMechanics.length > 1 ? (
              <Field label="Mecánico" htmlFor="ot-mecanico" required error={fieldError("assignedToUserId")} helper={`Mecánicos de ${chosen.worksiteName}. El administrador de contrato puede reasignarla.`}>
                <OptionSelect
                  id="ot-mecanico"
                  emptyLabel="Elige un mecánico"
                  options={faenaMechanics.map((mechanic) => ({ value: mechanic.id, label: mechanic.name }))}
                  value={values.assignedToUserId}
                  onValueChange={(value) => set("assignedToUserId", value)}
                />
              </Field>
            ) : (
              <p className="text-sm text-[var(--color-text-muted)]" data-testid="ot-mecanico-faena">
                {faenaMechanics.length === 1
                  ? <>Se asigna a <strong className="font-semibold text-[var(--color-text)]">{faenaMechanics[0]!.name}</strong>, mecánico de {chosen.worksiteName}. El administrador de contrato puede reasignarla.</>
                  : `${chosen.worksiteName} no tiene mecánico: la orden queda por asignar y el administrador de contrato la asigna.`}
              </p>
            )
          )}
        </FieldGroup>
      </SheetBody>

      <SheetFooter>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancelar</Button>
        <SubmitButton label="Crear orden" loadingLabel="Creando…" disabled={!values.vehicleId || !clientRequestId} />
      </SheetFooter>
    </form>
  )
}
