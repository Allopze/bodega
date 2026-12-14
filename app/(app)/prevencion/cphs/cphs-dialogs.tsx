"use client"

import * as React from "react"
import { ClipboardText, UsersThree } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { CreateChoiceButton, type CreateChoice } from "@/components/ui/create-choice-button"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { closeManagementReviewAction, constituteCommitteeAction, createManagementReviewAction } from "./actions"
import { Field } from "@/components/ui/field"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { useOperation } from "@/lib/hooks/use-operation"
import { useControllableDialog, type ControllableDialogProps } from "@/lib/hooks/use-controllable-dialog"
import { formatDate, toLocalInputValue } from "@/lib/utils"
import { addMonthsToPlainDate } from "@/lib/prevention/cphs-election"
import { nanoid } from "@/lib/id"
import { OperationMessage } from "@/components/prevention/operation-message"

/* ── Alta de comité ───────────────────────────────────────────────────────── */

export function NewCommitteeDialog({
  worksites,
  initialWorksiteId,
  trigger,
  ...control
}: {
  worksites: { id: string; name: string }[]
  initialWorksiteId?: string
  /** Disparador propio (p. ej. un botón de alerta por faena); por defecto "Nuevo comité". */
  trigger?: React.ReactNode
} & ControllableDialogProps) {
  const { open, setOpen, controlled } = useControllableDialog(control)
  const requestedWorksiteId = initialWorksiteId
    && worksites.some((worksite) => worksite.id === initialWorksiteId)
    ? initialWorksiteId
    : undefined
  const [worksiteId, setWorksiteId] = React.useState(requestedWorksiteId ?? worksites[0]?.id ?? "")
  const [constitutedOn, setConstitutedOn] = React.useState("")
  const [mandateEndsOn, setMandateEndsOn] = React.useState("")
  const [mandateTouched, setMandateTouched] = React.useState(false)
  const operation = useOperation()
  // El mandato es de 2 años (skill de prevención §7.16): se propone y, si se cambia, se avisa.
  const proposedMandateEnd = constitutedOn ? addMonthsToPlainDate(constitutedOn, 24) : ""
  function changeConstitutedOn(value: string) {
    setConstitutedOn(value)
    if (!mandateTouched && value) setMandateEndsOn(addMonthsToPlainDate(value, 24))
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const meetingDay = String(form.get("meetingDayOfMonth") ?? "").trim()
    operation.run(() => constituteCommitteeAction({
      worksiteId: form.get("worksiteId"),
      name: form.get("name"),
      constitutedOn: form.get("constitutedOn"),
      mandateEndsOn: form.get("mandateEndsOn"),
      meetingDayOfMonth: meetingDay ? Number(meetingDay) : null,
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!controlled && <DialogTrigger asChild>{trigger ?? <Button size="sm">Nuevo comité</Button>}</DialogTrigger>}
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Constituir comité paritario</DialogTitle>
            <DialogDescription>
              Un centro de trabajo admite un solo comité vigente. La paridad entre representantes y las
              designaciones de presidencia y secretaría se sostienen al incorporar integrantes.
            </DialogDescription>
          </DialogHeader>
          <Field label="Faena" error={operation.fieldError("worksiteId")}>
            <Select value={worksiteId} onValueChange={setWorksiteId}><SelectTrigger><SelectValue placeholder="Selecciona faena" /></SelectTrigger><SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="worksiteId" value={worksiteId} />
          </Field>
          <Field label="Nombre" error={operation.fieldError("name")}><Input name="name" required minLength={3} maxLength={200} placeholder="CPHS Faena Central" /></Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Constituido el" required error={operation.fieldError("constitutedOn")}><DatePicker name="constitutedOn" value={constitutedOn} onChange={changeConstitutedOn} error={Boolean(operation.fieldError("constitutedOn"))} /></Field>
            <Field label="Mandato hasta" hint="El mandato es de 2 años." required error={operation.fieldError("mandateEndsOn")}><DatePicker name="mandateEndsOn" value={mandateEndsOn} onChange={(value) => { setMandateTouched(true); setMandateEndsOn(value) }} error={Boolean(operation.fieldError("mandateEndsOn"))} /></Field>
          </div>
          {proposedMandateEnd && mandateEndsOn && mandateEndsOn !== proposedMandateEnd && (
            <p role="status" className="text-xs text-[var(--color-warning-ink)]">El mandato propuesto es de 2 años, hasta el {formatDate(proposedMandateEnd)}. Verifica que la fecha elegida sea la correcta.</p>
          )}
          <p className="text-xs text-[var(--color-text-subtle)]">Después de constituir, registra la elección: con ella se calcula el plazo de 15 días hábiles para inscribir el acta en la DT.</p>
          <Field label="Día de sesión mensual" hint="Opcional. Día del mes (1-28) en que suele convocarse." error={operation.fieldError("meetingDayOfMonth")}>
            <Input name="meetingDayOfMonth" type="number" min={1} max={28} className="w-24" />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Constituir</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Alta de revisión por la dirección ────────────────────────────────────── */

export function NewReviewDialog({ worksites, ...control }: { worksites: { id: string; name: string }[] } & ControllableDialogProps) {
  const [defaultValue, setDefaultValue] = React.useState("")
  const [worksiteId, setWorksiteId] = React.useState("_all")
  const { open, setOpen, controlled } = useControllableDialog(control, () => setDefaultValue(toLocalInputValue(new Date())))
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const worksiteId = String(form.get("worksiteId") ?? "").trim()
    operation.run(() => createManagementReviewAction({
      worksiteId: worksiteId || null,
      periodLabel: form.get("periodLabel"),
      heldAt: new Date(String(form.get("heldAt"))).toISOString(),
      inputs: {},
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!controlled && <DialogTrigger asChild><Button size="sm" variant="secondary">Nueva revisión por la dirección</Button></DialogTrigger>}
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Nueva revisión por la dirección</DialogTitle>
            <DialogDescription>Nace en preparación. El art. 22 exige evaluar el sistema, no sólo dejar constancia de la reunión.</DialogDescription>
          </DialogHeader>
          <Field label="Período" hint="Ej: 1er semestre 2026."><Input name="periodLabel" required minLength={4} maxLength={60} /></Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Faena" hint="Vacío = revisión de toda la organización.">
              <Select value={worksiteId} onValueChange={setWorksiteId}><SelectTrigger><SelectValue placeholder="Toda la organización" /></SelectTrigger><SelectContent><SelectItem value="_all">Toda la organización</SelectItem>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="worksiteId" value={worksiteId === "_all" ? "" : worksiteId} />
            </Field>
            <Field label="Realizada el" htmlFor="cphs-held-at">
              <DateTimePicker id="cphs-held-at" name="heldAt" defaultValue={defaultValue} />
            </Field>
          </div>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Crear</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Alta desde el header de página ───────────────────────────────────────── */

/**
 * Layout 5 / A3: "Nuevo comité" y "Nueva revisión" vivían en la barra de
 * pestañas y cambiaban según la pestaña abierta, así que para crear una
 * revisión había que adivinar que primero tocaba ir a esa pestaña. Ahora hay un
 * único "Nuevo" en el header; cada opción conserva su permiso de siempre
 * (`cphs:manage` para constituir, `governance:review` para revisar).
 */
export function CphsCreateButton({ worksites, initialWorksiteId, canManage, canReview }: {
  worksites: { id: string; name: string }[]
  initialWorksiteId?: string
  canManage: boolean
  canReview: boolean
}) {
  const choices: CreateChoice[] = []
  if (canManage && worksites.length > 0) choices.push({
    key: "comite",
    label: "Comité paritario",
    description: "Constituye el comité de un centro de trabajo, con su mandato y cadencia de sesiones.",
    icon: <UsersThree size={18} />,
    soloLabel: "Nuevo comité",
    render: (state) => <NewCommitteeDialog key={initialWorksiteId ?? "default"} worksites={worksites} initialWorksiteId={initialWorksiteId} {...state} />,
  })
  if (canReview) choices.push({
    key: "revision",
    label: "Revisión por la dirección",
    description: "Evaluación periódica del sistema de gestión; nace en preparación.",
    icon: <ClipboardText size={18} />,
    soloLabel: "Nueva revisión por la dirección",
    render: (state) => <NewReviewDialog worksites={worksites} {...state} />,
  })
  return <CreateChoiceButton choices={choices} description="Elige qué agregar a Comités paritarios." />
}

/* ── Cierre de revisión por la dirección ──────────────────────────────────── */

interface Commitment {
  id: string
  description: string
  actionDescription: string
  responsibleUserId: string
  worksiteId: string
  priority: "low" | "medium" | "high" | "critical"
  targetDate: string
}

export function CloseReviewDialog({ review, worksites, assignees }: {
  review: { id: string; code: string; version: number }
  worksites: { id: string; name: string }[]
  assignees: { id: string; name: string }[]
}) {
  const [open, setOpen] = React.useState(false)
  const [commitments, setCommitments] = React.useState<Commitment[]>([])
  const operation = useOperation()
  function addCommitment() {
    setCommitments((current) => [...current, {
      id: nanoid(), description: "", actionDescription: "", responsibleUserId: "",
      worksiteId: worksites[0]?.id ?? "", priority: "medium", targetDate: "",
    }])
  }
  function update(index: number, patch: Partial<Commitment>) {
    setCommitments((current) => current.map((item, i) => i === index ? { ...item, ...patch } : item))
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const resourceDecisions = String(form.get("resourceDecisions") ?? "").trim()
    operation.run(() => closeManagementReviewAction({
      reviewId: review.id,
      expectedVersion: review.version,
      conclusions: form.get("conclusions"),
      resourceDecisions: resourceDecisions || null,
      commitments: commitments.map((item) => ({
        description: item.description,
        actionDescription: item.actionDescription,
        responsibleUserId: item.responsibleUserId || null,
        worksiteId: item.worksiteId,
        priority: item.priority,
        targetDate: item.targetDate,
      })),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="secondary">Cerrar revisión</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="max-h-[75vh] space-y-4 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Cerrar {review.code}</DialogTitle>
            <DialogDescription>Los compromisos con plazo se derivan a CAPA común para tener seguimiento real.</DialogDescription>
          </DialogHeader>
          <Field label="Conclusiones" hint="Mínimo 20 caracteres.">
            <Textarea name="conclusions" required minLength={20} maxLength={20_000} />
          </Field>
          <Field label="Decisiones de recursos" hint="Opcional."><Textarea name="resourceDecisions" maxLength={10_000} /></Field>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Compromisos</span>
              <Button type="button" variant="secondary" size="sm" onClick={addCommitment}>Agregar compromiso</Button>
            </div>
            {commitments.map((item, index) => (
              <div key={item.id} className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">Compromiso {index + 1}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setCommitments((current) => current.filter((_, i) => i !== index))}>
                    Quitar
                  </Button>
                </div>
                <Field label="Descripción" hint="Mínimo 5 caracteres.">
                  <Textarea value={item.description} required minLength={5} maxLength={3000}
                    onChange={(event) => update(index, { description: event.target.value })} />
                </Field>
                <Field label="Acción" hint="Mínimo 3 caracteres.">
                  <Textarea value={item.actionDescription} required minLength={3} maxLength={3000}
                    onChange={(event) => update(index, { actionDescription: event.target.value })} />
                </Field>
                <div className="grid gap-2 md:grid-cols-2">
                  <Field label="Faena">
                    <Select value={item.worksiteId} onValueChange={(v) => update(index, { worksiteId: v })}><SelectTrigger><SelectValue placeholder="Selecciona faena" /></SelectTrigger><SelectContent>{worksites.map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent></Select>
                  </Field>
                  <Field label="Responsable" hint="Opcional.">
                    <Select value={item.responsibleUserId} onValueChange={(v) => update(index, { responsibleUserId: v === "_none" ? "" : v })}><SelectTrigger><SelectValue placeholder="Sin asignar" /></SelectTrigger><SelectContent><SelectItem value="_none">Sin asignar</SelectItem>{assignees.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent></Select>
                  </Field>
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  <Field label="Prioridad">
                    <Select value={item.priority} onValueChange={(v) => update(index, { priority: v as Commitment["priority"] })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="low">Baja</SelectItem><SelectItem value="medium">Media</SelectItem><SelectItem value="high">Alta</SelectItem><SelectItem value="critical">Crítica</SelectItem></SelectContent></Select>
                  </Field>
                  <Field label="Plazo" required>
                    <DatePicker value={item.targetDate} onChange={(iso) => update(index, { targetDate: iso })} />
                  </Field>
                </div>
              </div>
            ))}
          </div>

          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Cerrar revisión</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
