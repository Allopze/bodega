"use client"

/**
 * TIA-001 / TIA-002 (auditoría 2026-09-14) — el acuse del acta de entrega.
 *
 * Antes esto era una casilla dentro del formulario de entrega, marcada por
 * omisión: el técnico que entregaba el equipo declaraba aceptada su propia
 * acta. Ahora el acuse es un paso aparte, posterior, y el servicio exige que lo
 * registre una persona distinta de quien entregó. Además distingue el acuse de
 * su ausencia: cerrar un acta «sin acuse» obliga a escribir por qué.
 */

import * as React from "react"
import { toast } from "@/lib/toast"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import {
  Sheet, SheetContent, SheetHeader, SheetBody, SheetFooter,
  SheetTitle, SheetDescription, SheetCloseButton, SheetTrigger,
} from "@/components/admin/sheet"
import { SubmitButton } from "@/components/ui/submit-button"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Field, FieldGroup } from "@/components/ui/field"
import { ChoiceCardGroup } from "@/components/ui/choice-card-group"
import { recordAssignmentAcceptanceAction } from "./actions"

interface AcceptanceSheetProps {
  /** Opcional: la hoja puede abrirse desde fuera con `open`/`onOpenChange` (menú «Más» de la tabla). */
  trigger?: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  assignment: { id: string; code: string; assetCode: string; workerName: string }
}

export function AcceptanceSheet({ trigger, open: openProp, onOpenChange, ...formProps }: AcceptanceSheetProps) {
  const [openState, setOpenState] = React.useState(false)
  const open = openProp ?? openState
  const setOpen = (value: boolean) => {
    if (openProp === undefined) setOpenState(value)
    onOpenChange?.(value)
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {trigger && <SheetTrigger asChild>{trigger}</SheetTrigger>}
      <SheetContent className="sm:max-w-lg">
        {/* El formulario —y con él el estado de la acción— vive dentro del contenido, que Radix desmonta al cerrar:
            cada apertura parte en blanco, no con lo que se rechazó la vez anterior (revisión 2026-12-06). */}
        <AcceptanceForm {...formProps} onDone={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  )
}

function AcceptanceForm({ assignment, onDone }: Omit<AcceptanceSheetProps, "trigger" | "open" | "onOpenChange"> & {
  onDone: () => void
}) {
  // TIUX-09: sin resultado preseleccionado. Con «El trabajador acusó recibo»
  // ya marcado, el camino corto era dar por recibida un acta que nadie
  // confirmó; el técnico elige, y elegir «No hubo acuse» exige motivo.
  const [outcome, setOutcome] = React.useState<"aceptada" | "sin_acuse" | null>(null)

  const [state, formAction] = useFormAction<ActionState>(async (prev, formData) => {
    const result = await recordAssignmentAcceptanceAction(prev, formData)
    if (result.ok) {
      toast.success(result.message ?? "Acuse registrado")
      onDone()
    }
    return result
  }, { initialState: INITIAL_STATE, keep: ["note"] })
  const kept = keptValues(state)

  return (
    <form action={formAction} className="flex flex-col flex-1 min-h-0">
      <input type="hidden" name="assignmentId" value={assignment.id} />

      <SheetHeader>
        <div>
          <SheetTitle>Acuse — acta {assignment.code}</SheetTitle>
          <SheetDescription>
            {assignment.assetCode} · {assignment.workerName}. Lo registra alguien distinto de quien entregó el equipo.
          </SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>

      <SheetBody className="space-y-4">
        {state.message && !state.ok && !state.fieldErrors && (
          <p className="text-sm text-[var(--color-danger-ink)]" role="alert">{state.message}</p>
        )}

        <FieldGroup>
          <Field label="Resultado" required error={state.fieldErrors?.outcome?.[0]}>
            <div>
              <input type="hidden" name="outcome" value={outcome ?? ""} />
              <ChoiceCardGroup
                label="Resultado del acuse"
                value={outcome}
                onChange={setOutcome}
                className="sm:grid-cols-2"
                options={[
                  { value: "aceptada", title: "El trabajador acusó recibo" },
                  { value: "sin_acuse", title: "No hubo acuse" },
                ]}
              />
            </div>
          </Field>

          <Field
            label={outcome === "sin_acuse" ? "Motivo" : "Constancia (opcional)"}
            required={outcome === "sin_acuse"}
            error={state.fieldErrors?.note?.[0]}
            helper={outcome === "sin_acuse"
              ? "Por qué el acta queda sin acuse: quedará impreso en el acta."
              : "Cómo acusó recibo: firma del acta, correo, verbal…"}
          >
            <Textarea name="note" maxLength={500} defaultValue={kept("note")} rows={3} />
          </Field>
        </FieldGroup>
      </SheetBody>

      <SheetFooter>
        <Button type="button" variant="secondary" onClick={onDone}>Cancelar</Button>
        <SubmitButton label="Registrar acuse" loadingLabel="Registrando..." />
      </SheetFooter>
    </form>
  )
}
