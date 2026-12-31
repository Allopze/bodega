"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { editWorkOrderAction } from "@/app/(app)/mantencion/ot/[id]/actions"
import {
  Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from "@/components/admin/sheet"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SubmitButton } from "@/components/ui/submit-button"
import type { EquipmentDrawingKey } from "@/lib/fleet/equipment-drawings"
import type { ActionType, Specialty } from "@/lib/mantencion/action-type"
import type { EquipmentSystem } from "@/lib/mantencion/equipment-systems"
import { useOperation } from "@/lib/hooks/use-operation"
import { useEnterAdvancesFields } from "@/lib/hooks/use-enter-advances-fields"
import { toast } from "@/lib/toast"
import {
  buildEditPayload, hiddenFieldMessage, OtRequestFields, visibleFieldKeys, type FormValues,
} from "./ot-request-fields"
import { DiscardConfirm, useDiscardGuard } from "./ot-action-dialogs"

/** Lo guardado de la solicitud: con esto se precarga el formulario de «Editar orden». */
export interface OtRequestSnapshot {
  equipmentLabel: string
  /** Faena del equipo (la de imputación): no se cambia aquí y no se ofrece como faena de ejecución. */
  worksiteId: string
  worksiteName: string
  repair: boolean
  maintenance: boolean
  requestDate: string
  requesterName: string
  repairDescription: string | null
  observations: string | null
  actionType: ActionType | null
  specialties: Specialty[]
  executionWorksiteId: string | null
  affectedSystems: EquipmentSystem[]
  canKeepWorking: boolean | null
  /** Sólo el código: en «Editar orden» no se muestra el dibujo del equipo, sólo los botones de las partes. */
  equipment: { code: string; drawingKey: EquipmentDrawingKey | null; tracked: boolean }
  /** Ítems de la solicitud (no los que se agregaron en taller), en su orden. */
  annexItems: string[]
  maintenanceItems: string[]
  laborHours: number | null
  workPerformed: string | null
  /** Trinorma (2026-12): el diagnóstico de la falla, que se corrige junto a la clasificación. */
  diagnosis?: string | null
  /** La OT ya pasó por la salida de taller: sólo entonces tiene horas hombre que corregir. */
  hasExit: boolean
}

function toFormValues(request: OtRequestSnapshot): FormValues {
  return {
    vehicleId: "",
    repair: request.repair,
    maintenance: request.maintenance,
    requestDate: request.requestDate,
    requesterName: request.requesterName,
    repairDescription: request.repairDescription ?? "",
    observations: request.observations ?? "",
    annexItems: request.annexItems,
    maintenanceItems: request.maintenanceItems,
    assignedToUserId: "",
    actionType: request.actionType ?? "",
    specialties: request.specialties,
    executionWorksiteId: request.executionWorksiteId ?? "",
    affectedSystems: request.affectedSystems,
    canKeepWorking: request.canKeepWorking,
  }
}

/**
 * «Editar orden»: el formulario de «Nueva orden» con lo guardado precargado, mientras la OT está «Por
 * asignar» o «Asignada» (`canEditRequest`; el servidor lo vuelve a comprobar). Envía la `version` que vio al
 * abrirse: si otra sesión cambió la OT, el error («cambió en otra sesión») queda en el formulario y lo escrito
 * no se pierde ni pisa en silencio lo de la otra sesión; se cierra y se vuelve a abrir para ver lo nuevo.
 * Es un envío imperativo (`useOperation`), no un `<form action>`: la acción recibe un objeto, no `FormData`.
 * Con cambios escritos, cerrar pregunta antes de descartarlos (UI-OT-6).
 */
export function EditOtSheet({
  open, onOpenChange, workOrderId, folio, version, request, executionWorksites, actionTypeRequired,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  workOrderId: string
  folio: string
  version: number
  request: OtRequestSnapshot
  /** Faenas elegibles como «Faena de ejecución»; la del equipo se descarta aquí. */
  executionWorksites: Array<{ id: string; name: string }>
  actionTypeRequired: boolean
}) {
  const router = useRouter()
  const operation = useOperation()
  const [values, setValues] = React.useState<FormValues>(() => toFormValues(request))
  // La versión del momento de abrir: tras un `router.refresh()` por un conflicto, la prop cambia y reenviar con
  // ella pisaría, sin que se vea, lo que la otra sesión guardó.
  const [expectedVersion] = React.useState(version)
  const dirty = JSON.stringify(values) !== JSON.stringify(toFormValues(request))
  const guard = useDiscardGuard(dirty, () => onOpenChange(false), operation.pending)

  const executionOptions = executionWorksites
    .filter((worksite) => worksite.id !== request.worksiteId)
    .map((worksite) => ({ value: worksite.id, label: worksite.name }))
  const fieldError = (...keys: string[]) => keys.map((key) => operation.fieldError(key)).find(Boolean)
  const visibleKeys = visibleFieldKeys(values, { create: false, executionWorksite: executionOptions.length > 0, mechanic: false })
  const hasFieldErrors = Object.keys(operation.fieldErrors).length > 0
  const generalMessage = hasFieldErrors ? hiddenFieldMessage(operation.fieldErrors, visibleKeys) : operation.message || undefined

  function submit(event: React.FormEvent) {
    event.preventDefault()
    operation.run(
      () => editWorkOrderAction(buildEditPayload(values, { workOrderId, expectedVersion })),
      (result) => {
        toast.success(result.message ?? "Orden actualizada")
        onOpenChange(false)
        router.refresh()
      },
      (result) => {
        if (/otra sesi[oó]n/i.test(result.message ?? "")) router.refresh()
      },
    )
  }

  return (
    <>
      <Sheet open={open} onOpenChange={(next) => { if (!operation.pending) { if (next) onOpenChange(next); else guard.requestClose() } }}>
        <SheetContent className="sm:max-w-xl">
          {/* El formulario se monta con la hoja: el atajo de Enter lo encuentra ya en el DOM (UI-OT-5). */}
          <EditOtForm
            folio={folio}
            request={request}
            values={values}
            setValues={setValues}
            fieldError={fieldError}
            generalMessage={generalMessage}
            executionOptions={executionOptions}
            actionTypeRequired={actionTypeRequired}
            pending={operation.pending}
            onCancel={() => guard.requestClose()}
            onSubmit={submit}
          />
        </SheetContent>
      </Sheet>
      <DiscardConfirm open={guard.asking} onCancel={() => guard.setAsking(false)} onDiscard={() => { guard.setAsking(false); onOpenChange(false) }} />
    </>
  )
}

function EditOtForm({
  folio, request, values, setValues, fieldError, generalMessage, executionOptions, actionTypeRequired, pending, onCancel, onSubmit,
}: {
  folio: string
  request: OtRequestSnapshot
  values: FormValues
  setValues: React.Dispatch<React.SetStateAction<FormValues>>
  fieldError: (...keys: string[]) => string | undefined
  generalMessage: string | undefined
  executionOptions: Array<{ value: string; label: string }>
  actionTypeRequired: boolean
  pending: boolean
  onCancel: () => void
  onSubmit: (event: React.FormEvent) => void
}) {
  const formRef = React.useRef<HTMLFormElement>(null)
  useEnterAdvancesFields(formRef)
  return (
    <form ref={formRef} onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
      <SheetHeader>
        <div>
          <SheetTitle>Editar la orden {folio}</SheetTitle>
          <SheetDescription>
            Corrige lo que se pidió mientras la orden no entra a taller. El cambio queda en los movimientos de la orden.
          </SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>

      <SheetBody className="space-y-4">
        {generalMessage && (
          <p role="alert" tabIndex={-1} data-form-alert className="text-sm text-[var(--color-danger-ink)]">{generalMessage}</p>
        )}
        <FieldGroup>
          <Field label="Equipo" htmlFor="ot-equipo-edicion" helper="El equipo no se cambia: para otro equipo, anula la orden y crea una nueva.">
            <Input id="ot-equipo-edicion" value={request.equipmentLabel} readOnly />
          </Field>
          <OtRequestFields
            values={values}
            setValues={setValues}
            fieldError={fieldError}
            actionTypeRequired={actionTypeRequired}
            executionOptions={executionOptions}
            imputationWorksite={request.worksiteName}
            equipment={request.equipment}
            editing
          />
        </FieldGroup>
      </SheetBody>

      <SheetFooter>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={pending}>Cancelar</Button>
        <SubmitButton label="Guardar cambios" loadingLabel="Guardando…" pending={pending} />
      </SheetFooter>
    </form>
  )
}
