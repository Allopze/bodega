"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { Textarea } from "@/components/ui/textarea"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useHighlightSaved } from "@/lib/hooks/use-highlight-saved"
import { keptValues } from "@/lib/validation/action-values"
import { toast } from "@/lib/toast"
import {
  LIFTING_ACCESSORY_KINDS,
  LIFTING_ACCESSORY_KIND_LABEL,
  LIFTING_INSPECTION_RESULTS,
  LIFTING_INSPECTION_RESULT_LABEL,
} from "@/lib/prevention/lifting"
import {
  createLiftingAccessoryAction,
  inspectLiftingAccessoryAction,
  renewLiftingCertificateAction,
  retireLiftingAccessoryAction,
} from "./actions"

const EVIDENCE_URL = "/api/prevencion/permisos/izaje/evidence"
const KIND_OPTIONS = LIFTING_ACCESSORY_KINDS.map((value) => ({ value, label: LIFTING_ACCESSORY_KIND_LABEL[value] }))
const RESULT_OPTIONS = LIFTING_INSPECTION_RESULTS.map((value) => ({ value, label: LIFTING_INSPECTION_RESULT_LABEL[value] }))

export interface AccessoryTarget {
  id: string
  identifier: string
  kindLabel: string
  statusLabel: string
  worksiteId: string | null
}

/**
 * Cierra el diálogo y deja la lista al día cuando la acción resultó bien. Con `highlightId` (el accesorio
 * creado o editado) la lista llega con esa fila resaltada («Aquí quedó»); la navegación ya trae los datos
 * nuevos porque la acción revalida, así que ahí no se llama `router.refresh()`. Sin él, refresca.
 */
function useOnSuccess(state: { ok: boolean; message?: string }, fallback: string, onDone: () => void, highlightId?: unknown) {
  const router = useRouter()
  const highlight = useHighlightSaved()
  const handled = React.useRef<typeof state | null>(null)
  const done = React.useRef(onDone)
  const highlighted = React.useRef(highlightId)
  React.useEffect(() => { done.current = onDone; highlighted.current = highlightId })
  React.useEffect(() => {
    if (!state.ok || handled.current === state) return
    handled.current = state
    toast.success(state.message ?? fallback)
    done.current()
    if (typeof highlighted.current === "string" && highlighted.current) highlight(highlighted.current)
    else router.refresh()
  }, [state, fallback, router, highlight])
}

export function CreateAccessoryDialog({ worksites, hasAccessories }: {
  worksites: { id: string; name: string }[]
  hasAccessories: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const [state, action, pending, fieldError] = useFormAction(createLiftingAccessoryAction, { keep: ["identifier", "description", "workingLoadLimitKg"] })
  const kept = keptValues(state)
  const [worksiteId, setWorksiteId] = React.useState(worksites.length === 1 ? worksites[0]!.id : "")
  const [kind, setKind] = React.useState("")
  const [path, setPath] = React.useState("")
  const [expiresOn, setExpiresOn] = React.useState("")
  useOnSuccess(state, "Accesorio registrado.", () => { setOpen(false); setPath(""); setKind(""); setExpiresOn("") }, state.data?.id)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant={hasAccessories ? "secondary" : "primary"} className="min-h-11 sm:min-h-0">Registrar accesorio</Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Registrar accesorio de izaje</DialogTitle>
          <DialogDescription>Eslingas, estrobos, grilletes, ganchos, cadenas y balancines. Con el certificado vigente quedan disponibles para los planes de izaje de su faena.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Faena" required error={fieldError("worksiteId")}>
              <OptionSelect name="worksiteId" value={worksiteId} onValueChange={setWorksiteId} placeholder="Selecciona" options={worksites.map((item) => ({ value: item.id, label: item.name }))} />
            </Field>
            <Field label="Tipo" required error={fieldError("kind")}>
              <OptionSelect name="kind" value={kind} onValueChange={setKind} placeholder="Selecciona" options={KIND_OPTIONS} />
            </Field>
            <Field label="Marca o código pintado" required helper="Con esto se lo encuentra en terreno." error={fieldError("identifier")}>
              <Input name="identifier" required maxLength={60} defaultValue={kept("identifier")} />
            </Field>
            <Field label="Carga de trabajo segura (kg)" required helper="La que dice la etiqueta o el certificado (SWL o WLL)." error={fieldError("workingLoadLimitKg")}>
              <Input name="workingLoadLimitKg" required inputMode="decimal" defaultValue={kept("workingLoadLimitKg")} />
            </Field>
            <Field label="Descripción" error={fieldError("description")} className="md:col-span-2">
              <Input name="description" maxLength={300} defaultValue={kept("description")} />
            </Field>
            <Field label="Vencimiento del certificado" required error={fieldError("certificateExpiresOn")}>
              <DatePicker name="certificateExpiresOn" value={expiresOn} onChange={setExpiresOn} />
            </Field>
          </div>
          <input type="hidden" name="certificatePath" value={path} />
          <EvidenceField
            label="Certificado (archivo)"
            helper="PDF o imagen. Es obligatorio: sin certificado el accesorio no se puede usar en un plan."
            uploadUrl={EVIDENCE_URL}
            value={path}
            onChange={setPath}
          />
          <p className="text-xs text-[var(--color-text-muted)]">El certificado del accesorio es exigencia del mandante [MANDANTE] o buena práctica [BP]; no hay una ley general que lo fije.</p>
          <div className="flex justify-end">
            <SubmitButton label="Registrar" loadingLabel="Guardando…" pending={pending} disabled={!worksiteId || !kind || !path || !expiresOn} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function RenewCertificateDialog({ target, open, onOpenChange }: { target: AccessoryTarget; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [state, action, pending, fieldError] = useFormAction(renewLiftingCertificateAction, { keep: ["certificateExpiresOn"] })
  const [path, setPath] = React.useState("")
  const [expiresOn, setExpiresOn] = React.useState("")
  useOnSuccess(state, "Certificado renovado.", () => { onOpenChange(false); setPath(""); setExpiresOn("") }, target.id)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Renovar el certificado de {target.identifier}</DialogTitle>
          <DialogDescription>El certificado anterior queda en la bitácora. Renovarlo no repone un accesorio observado o fuera de servicio: eso lo hace una inspección conforme.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <input type="hidden" name="accessoryId" value={target.id} />
          <input type="hidden" name="certificatePath" value={path} />
          <Field label="Nuevo vencimiento" required error={fieldError("certificateExpiresOn")}>
            <DatePicker name="certificateExpiresOn" value={expiresOn} onChange={setExpiresOn} />
          </Field>
          <EvidenceField label="Certificado renovado (archivo)" helper="PDF o imagen." uploadUrl={EVIDENCE_URL} value={path} onChange={setPath} />
          <div className="flex justify-end">
            <SubmitButton label="Renovar" loadingLabel="Guardando…" pending={pending} disabled={!path || !expiresOn} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function InspectAccessoryDialog({ target, today, open, onOpenChange }: { target: AccessoryTarget; today: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [state, action, pending, fieldError] = useFormAction(inspectLiftingAccessoryAction, { keep: ["notes"] })
  const kept = keptValues(state)
  const [result, setResult] = React.useState("")
  const [inspectedOn, setInspectedOn] = React.useState(today)
  useOnSuccess(state, "Inspección registrada.", () => { onOpenChange(false); setResult("") }, target.id)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Inspección de {target.identifier}</DialogTitle>
          <DialogDescription>
            Hoy está «{target.statusLabel.toLowerCase()}». Una inspección rechazada lo deja fuera de servicio; una conforme repone uno observado o fuera de servicio.
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <input type="hidden" name="accessoryId" value={target.id} />
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Fecha de la inspección" required error={fieldError("inspectedOn")}>
              <DatePicker name="inspectedOn" value={inspectedOn} onChange={setInspectedOn} max={today} />
            </Field>
            <Field label="Resultado" required error={fieldError("result")}>
              <OptionSelect name="result" value={result} onValueChange={setResult} placeholder="Selecciona" options={RESULT_OPTIONS} />
            </Field>
          </div>
          <Field label="Observaciones" helper={result && result !== "conforme" ? "Obligatorias: describe lo que encontraste (mínimo 5 caracteres)." : "Opcionales si el resultado es conforme."} error={fieldError("notes")}>
            <Textarea name="notes" maxLength={1000} defaultValue={kept("notes")} />
          </Field>
          <p className="text-xs text-[var(--color-text-muted)]">Queda registrado quién inspeccionó: tú.</p>
          <div className="flex justify-end">
            <SubmitButton label="Registrar inspección" loadingLabel="Guardando…" pending={pending} disabled={!result || !inspectedOn} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function RetireAccessoryDialog({ target, open, onOpenChange }: { target: AccessoryTarget; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [state, action, pending, fieldError] = useFormAction(retireLiftingAccessoryAction, { keep: ["reason"] })
  const kept = keptValues(state)
  useOnSuccess(state, "Accesorio dado de baja.", () => onOpenChange(false))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dar de baja {target.identifier}</DialogTitle>
          <DialogDescription>Es definitivo: el accesorio deja de ofrecerse en los planes de izaje y queda en el historial con su motivo.</DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          {state.ok === false && state.message && <Callout tone="danger" role="alert">{state.message}</Callout>}
          <input type="hidden" name="accessoryId" value={target.id} />
          <Field label="Motivo" required helper="Mínimo 5 caracteres." error={fieldError("reason")}>
            <Textarea name="reason" required minLength={5} maxLength={500} defaultValue={kept("reason")} />
          </Field>
          <div className="flex justify-end">
            <SubmitButton label="Dar de baja" loadingLabel="Guardando…" variant="destructive" pending={pending} className="min-h-11 sm:min-h-0" />
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
