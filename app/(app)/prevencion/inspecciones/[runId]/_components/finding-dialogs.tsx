"use client"

import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  addDays,
  CAPA_ACTION_MIN_LENGTH,
  capaActionFromFinding,
  capaPriorityForCriticality,
  criticalityBadgeVariant,
  DEFAULT_CAPA_TARGETS,
  FINDING_CRITICALITY_LABELS,
  type CapaTargets,
} from "@/lib/prevention/inspections"
import { formatDate, todayInChile } from "@/lib/utils"
import { createFindingCapaAction } from "../../actions"
import { Field } from "@/components/ui/field"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import {
  CAPA_NOBODY_CAN_ACT,
  capaAssigneeLabel,
  capaHasAssignee,
  capaSuggestionText,
  suggestCapaResponsible,
  type CapaAssignee,
} from "@/lib/prevention/capa"
import type { FindingInfo } from "./types"
import { otLabel } from "@/lib/mantencion/work-order-states"

/* ── Derivar hallazgo a CAPA ──────────────────────────────────────────────── */

/**
 * Puede usarse de dos maneras: con su propio botón (`trigger` por omisión) o
 * controlado desde afuera (`open`/`onOpenChange`, y `trigger={null}` para no
 * pintar ninguno), que es como lo usan la lista de hallazgos y el diálogo de
 * revisión: ahí hay un solo `CapaDialog` y no uno por fila o por bloqueo, y el
 * de la revisión vive fuera del `<form>` de la revisión.
 *
 * `capaTargets` son los plazos configurados en `/admin/parametros/prevencion`.
 * Los baja el servidor por props porque este componente es de cliente y no
 * puede leer la base: sin esto la vista previa prometía 3/7/15/30 días mientras
 * el servidor guardaba la fecha del ajuste vigente, y el diálogo mentía justo
 * en el dato que el responsable usa para planificar. Sin prop cae al default
 * histórico, que es también el del servidor cuando nadie configuró nada.
 *
 * IC-5 (D43): el responsable llega propuesto —quien ejecutó la inspección si puede cumplir la acción y no es quien
 * deriva; si no, la única persona que puede— y la medida inmediata llega con la que el hallazgo ya traía. «Derivar»
 * nunca queda apagado: si falta el responsable lo dice junto al botón y al pulsarlo lleva a la lista.
 */
export function CapaDialog({ finding, assignees, currentUserId, executorUserId, subjectIsVehicle = false, capaTargets = DEFAULT_CAPA_TARGETS, open, onOpenChange, trigger }: {
  finding: FindingInfo
  assignees: CapaAssignee[]
  /** Quien deriva: no se le propone a sí mismo como responsable. */
  currentUserId?: string
  /** Quien ejecutó la inspección: el primero a quien se propone, si puede cumplir la acción. */
  executorUserId?: string | null
  /** El sujeto de la inspección es un equipo: derivar abre además una OT en Mantención. */
  subjectIsVehicle?: boolean
  /** Plazos por criticidad vigentes, leídos por el servidor. */
  capaTargets?: CapaTargets
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Botón que lo abre. `null` no pinta ninguno (modo controlado). */
  trigger?: React.ReactElement | null
}) {
  const [innerOpen, setInnerOpen] = React.useState(false)
  const suggestion = React.useMemo(
    () => suggestCapaResponsible({ assignees, executorUserId, deriverUserId: currentUserId }),
    [assignees, executorUserId, currentUserId],
  )
  const [responsibleUserId, setResponsibleUserId] = React.useState(suggestion?.id ?? "")
  const [responsibleError, setResponsibleError] = React.useState<string | null>(null)
  const responsibleRef = React.useRef<HTMLButtonElement>(null)
  const operation = useOperation()
  // M17: la acción parte con la medida que el hallazgo ya traía o, si no la trae (los de checklist), con «Corregir: <ítem> — <observación>»; la persona la cambia.
  const suggestedAction = capaActionFromFinding(finding)
  const capaRule = capaPriorityForCriticality(finding.criticality, capaTargets)
  const targetDate = addDays(todayInChile(), capaRule.dueInDays)
  const isOpen = open ?? innerOpen

  function changeOpen(next: boolean) {
    // Un error de un intento anterior no debe esperar a quien vuelve a abrir.
    operation.setMessage("")
    if (!next) { setResponsibleUserId(suggestion?.id ?? ""); setResponsibleError(null) }
    if (open === undefined) setInnerOpen(next)
    onOpenChange?.(next)
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // El diálogo vive en un portal, pero React propaga los eventos por el árbol
    // de componentes y no por el DOM: sin esto, el `submit` llegaba al `<form>`
    // de la revisión que lo contiene y enviaba también «Revisar y cerrar».
    event.stopPropagation()
    // IC-5: el botón no se apaga; si falta el responsable, se dice y se lleva a la lista.
    if (!responsibleUserId) {
      setResponsibleError("Elige un responsable.")
      responsibleRef.current?.focus()
      return
    }
    const form = new FormData(event.currentTarget)
    const immediateMeasure = String(form.get("immediateMeasure") ?? "").trim()
    operation.run(() => createFindingCapaAction({
      findingId: finding.id,
      actionDescription: form.get("actionDescription"),
      responsibleUserId,
      immediateMeasure: immediateMeasure || null,
    }), (result) => {
      const folio = result.data?.workOrderFolio
      const skipped = result.data?.workOrderSkipped
      toast.success(typeof folio === "string"
        ? `Hallazgo derivado a CAPA. Se creó la ${otLabel(folio)} en Mantención.`
        : typeof skipped === "string"
          ? `Hallazgo derivado a CAPA. ${skipped}`
          : "Hallazgo derivado a CAPA.")
      changeOpen(false)
    })
  }

  return (
    <Dialog open={isOpen} onOpenChange={changeOpen}>
      {trigger !== null && (
        <DialogTrigger asChild>{trigger ?? <Button size="sm" variant="secondary">Derivar a CAPA</Button>}</DialogTrigger>
      )}
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Derivar hallazgo a CAPA</DialogTitle>
            <DialogDescription>{finding.description}</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm">
            <div><span className="block text-xs text-[var(--color-text-subtle)]">Gravedad</span><MetaBadge meta={{ label: `${FINDING_CRITICALITY_LABELS[finding.criticality] ?? finding.criticality}`, variant: criticalityBadgeVariant(finding.criticality) }} className="mt-1" /></div>
            {/* I-24: "Compromiso automático" no explicaba por qué ese plazo — es
                política según gravedad, no un dato libre; se mantiene no editable. */}
            <div><span className="block text-xs text-[var(--color-text-subtle)]">Plazo según gravedad</span><span className="mt-1 block font-semibold">{capaRule.dueInDays} días · {formatDate(targetDate)}</span></div>
            {capaRule.requiresImmediateStop && <p className="col-span-2 text-xs font-medium text-[var(--color-danger-ink)]">La criticidad exige detener de inmediato la tarea o el equipo afectado.</p>}
            {subjectIsVehicle && (
              <p className="col-span-2 text-xs text-[var(--color-text-muted)]">
                Se creará una orden de trabajo de reparación para este equipo en Mantención. Cuando Mantención registre la conformidad de la OT, se cerrará el hallazgo y la acción quedará con su evidencia para verificar.
              </p>
            )}
          </div>
          <Field label="Acción correctiva" hint={suggestedAction ? "Viene del hallazgo. Puedes cambiarla." : `Mínimo ${CAPA_ACTION_MIN_LENGTH} caracteres.`} error={operation.fieldError("actionDescription")}>
            <Textarea name="actionDescription" required minLength={CAPA_ACTION_MIN_LENGTH} maxLength={3000} defaultValue={suggestedAction} />
          </Field>
          {/* I-24: el único campo obligatorio del formulario iba después de uno
              opcional, y sin asterisco. */}
          <Field
            label="Responsable"
            required
            hint={!capaHasAssignee(assignees)
              ? CAPA_NOBODY_CAN_ACT
              : suggestion && responsibleUserId === suggestion.id
                ? capaSuggestionText(suggestion)
                : "Debe quedar una persona a cargo antes de derivar."}
            error={responsibleError ?? operation.fieldError("responsibleUserId")}
          >
            <Select value={responsibleUserId} onValueChange={(value) => { setResponsibleUserId(value); setResponsibleError(null) }}><SelectTrigger ref={responsibleRef} aria-label="Responsable de la CAPA"><SelectValue placeholder="Selecciona responsable" /></SelectTrigger><SelectContent>{assignees.map((item) => <SelectItem key={item.id} value={item.id} disabled={item.canAct === false}>{capaAssigneeLabel(item)}</SelectItem>)}</SelectContent></Select>
          </Field>
          <Field label="Medida inmediata" hint={finding.immediateMeasure ? "Viene del hallazgo. Puedes cambiarla." : "Opcional."} error={operation.fieldError("immediateMeasure")}>
            <Textarea name="immediateMeasure" maxLength={3000} defaultValue={finding.immediateMeasure ?? ""} />
          </Field>
          {operation.messageTone === "error" && operation.message && <Callout tone="danger" role="alert">{operation.message}</Callout>}
          <DialogFooter>
            {!responsibleUserId && <p id="capa-derive-missing" className="mr-auto self-center text-sm text-[var(--color-text-subtle)]">Falta: elegir un responsable.</p>}
            <Button type="submit" loading={operation.pending} aria-describedby={!responsibleUserId ? "capa-derive-missing" : undefined}>Derivar con responsable</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
