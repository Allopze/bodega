"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { OperationMessage } from "@/components/prevention/operation-message"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { LocalDraftNotice } from "@/components/pwa/local-draft-notice"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DatePicker } from "@/components/ui/date-picker"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useLocalFormDraft } from "@/lib/hooks/use-local-form-draft"
import { useOperation } from "@/lib/hooks/use-operation"
import { nanoid } from "@/lib/id"
import {
  assessQuorum,
  incidentIdFromTriggerRef,
  NEGLIGENCE_DECISION_LABELS,
  NEGLIGENCE_DECISIONS,
  REPRESENTATION_LABELS,
  SEAT_LABELS,
  type NegligenceDecision,
} from "@/lib/prevention/cphs"
import { clearLocalFormDraft } from "@/lib/pwa/local-form-draft"
import { toast } from "@/lib/toast"
import { addDaysToPlainDate, toLocalInputValue, todayInChile } from "@/lib/utils"
import { closeCommitteeMeetingAction } from "../actions"
import {
  buildMinutesDraftValues,
  minutesDraftIsEdited,
  minutesDraftKey,
  readMinutesDraft,
  type AgreementDraft,
  type MinutesDraftState,
  type RulingDraft,
} from "./committee-minutes-draft"
import { PostAccidentMeetingFields } from "./committee-post-accident-fields"
import { buildPostAccidentPayload, postAccidentIssue, postAccidentToastLine, readPostAccident } from "./committee-post-accident"

/** D45: el plazo que se sugiere para un acuerdo del comité, en días corridos. Se puede cambiar. */
export const DEFAULT_AGREEMENT_DAYS = 30

export interface MinutesMember {
  id: string
  workerName: string
  representation: string
  seat: string
  role: string | null
  status: string
}

export interface MinutesMeeting {
  id: string
  code: string
  /** Gatillo de la reunión, p. ej. `incident:<id>`: prellena el incidente del pronunciamiento. */
  triggerRef?: string | null
  /** CTL-09: la reunión es posterior al corte y exige el acta firmada al cerrarse. */
  requiresSignedMinutes?: boolean
  version: number
}

export interface MinutesAssignee {
  id: string
  name: string
}

/** El borrador de un acta vive en este equipo, no en un teléfono: el cuadro se usa sobre todo en escritorio. */
const DRAFT_PLACE = "este equipo"

/* ── Estado del formulario del acta (compartido por «Cerrar acta» y «Registrar sesión realizada») ───────────────── */

/**
 * Todo lo que se teclea en un acta, con su borrador local (CPHS-4, D51): lo escrito sobrevive a Esc, a un clic fuera, a
 * una recarga o a una señal caída, y NO se envía solo. El acta firmada no se guarda (es un archivo subido).
 */
export function useMinutesForm({ draftKey, userId, members, assignees }: {
  draftKey: string
  userId?: string | null
  members: MinutesMember[]
  assignees: MinutesAssignee[]
}) {
  const [heldAt, setHeldAt] = React.useState("")
  const [attendedMemberIds, setAttendedMemberIds] = React.useState<string[]>([])
  const [excuses, setExcuses] = React.useState<Record<string, string>>({})
  const [minutes, setMinutes] = React.useState("")
  const [agreements, setAgreements] = React.useState<AgreementDraft[]>([])
  const [rulings, setRulings] = React.useState<RulingDraft[]>([])
  const [extras, setExtras] = React.useState<Record<string, string>>({})
  const [signedMinutesPath, setSignedMinutesPath] = React.useState("")
  const [restoreNotes, setRestoreNotes] = React.useState<string[]>([])

  const state: MinutesDraftState = { heldAt, attendedMemberIds, excuses, minutes, agreements, rulings, extras }
  const edited = minutesDraftIsEdited(state)
  const snapshot = JSON.stringify(buildMinutesDraftValues(state))

  // Sin dueño no se lee ni se guarda: leer con otro `userId` borraría el borrador de verdad.
  const effectiveKey = userId ? draftKey : "cphs-acta-sin-borrador-local"
  const draft = useLocalFormDraft({ formKey: effectiveKey, userId: userId ?? "" })
  const draftRef = React.useRef(draft)
  React.useEffect(() => { draftRef.current = draft })

  // Guarda al teclear. Declarado ANTES del efecto de restauración: en el primer render (acta sin tocar) no borra un
  // borrador que el hook aún está leyendo.
  const armed = React.useRef(false)
  React.useEffect(() => {
    if (!userId) return
    const current = draftRef.current
    if (edited) current.save(JSON.parse(snapshot) as Record<string, unknown>)
    else if (armed.current) {
      // Quien deshace todo lo tecleado no quiere recuperarlo después.
      current.clear()
      current.rearm()
    }
  }, [userId, edited, snapshot])
  React.useEffect(() => { armed.current = true }, [])

  // Restaura una sola vez, cuando el hook leyó el borrador (tras hidratar, para que el HTML coincida).
  const restoredDraft = draft.restored
  const restoreOnce = React.useRef(false)
  React.useEffect(() => {
    if (!userId || !restoredDraft || restoreOnce.current) return
    restoreOnce.current = true
    const restored = readMinutesDraft(restoredDraft.values, {
      memberIds: members.map((member) => member.id),
      assigneeIds: assignees.map((assignee) => assignee.id),
    })
    if (!restored) return
    setHeldAt(restored.state.heldAt)
    setAttendedMemberIds(restored.state.attendedMemberIds)
    setExcuses(restored.state.excuses)
    setMinutes(restored.state.minutes)
    setAgreements(restored.state.agreements)
    setRulings(restored.state.rulings)
    setExtras(restored.state.extras)
    const notes: string[] = []
    if (restored.droppedMembers > 0) notes.push("Alguien del borrador ya no integra el comité: se quitó de la asistencia. Revísala.")
    if (restored.droppedResponsibles > 0) notes.push("Un responsable de acuerdo ya no está disponible: quedó sin asignar.")
    notes.push("El acta firmada no se guarda en el borrador: vuelve a adjuntarla.")
    setRestoreNotes(notes)
  }, [userId, restoredDraft, members, assignees])

  function toggleAttended(memberId: string, checked: boolean) {
    setAttendedMemberIds((current) => checked
      ? (current.includes(memberId) ? current : [...current, memberId])
      : current.filter((id) => id !== memberId))
  }
  function markAllAttended(checked: boolean) {
    setAttendedMemberIds(checked ? members.map((member) => member.id) : [])
  }
  /** Campo propio de «Registrar sesión realizada» (tipo, motivo, hecho, tabla); un valor vacío lo quita. */
  function setExtra(key: string, value: string) {
    setExtras((current) => {
      const next = { ...current }
      if (value === "") delete next[key]; else next[key] = value
      return next
    })
  }
  function setExcuse(memberId: string, reason: string) {
    setExcuses((current) => ({ ...current, [memberId]: reason }))
  }
  function addAgreement() {
    setAgreements((current) => [...current, {
      id: nanoid(), description: "", actionDescription: "", responsibleUserId: "", priority: "medium",
      targetDate: addDaysToPlainDate(todayInChile(), DEFAULT_AGREEMENT_DAYS),
    }])
  }
  function updateAgreement(id: string, patch: Partial<AgreementDraft>) {
    setAgreements((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item))
  }
  function removeAgreement(id: string) {
    setAgreements((current) => current.filter((item) => item.id !== id))
  }
  function addRuling() {
    setRulings((current) => [...current, { id: nanoid(), subject: "", decision: "pendiente", note: "" }])
  }
  function updateRuling(id: string, patch: Partial<RulingDraft>) {
    setRulings((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item))
  }
  function removeRuling(id: string) {
    setRulings((current) => current.filter((item) => item.id !== id))
  }

  const quorum = React.useMemo(() => assessQuorum({
    // Mismos datos que verá el servicio: mismo criterio, sin duplicar la regla en el cliente.
    members: members.map((item) => ({ id: item.id, representation: item.representation, seat: item.seat, role: item.role, status: item.status })),
    attendedMemberIds,
  }), [members, attendedMemberIds])

  function resetFields() {
    setHeldAt("")
    setAttendedMemberIds([])
    setExcuses({})
    setMinutes("")
    setAgreements([])
    setRulings([])
    setExtras({})
    setSignedMinutesPath("")
    setRestoreNotes([])
  }

  return {
    heldAt, setHeldAt,
    attendedMemberIds, toggleAttended, markAllAttended,
    excuses, setExcuse,
    minutes, setMinutes,
    agreements, addAgreement, updateAgreement, removeAgreement,
    rulings, addRuling, updateRuling, removeRuling,
    extras, setExtra,
    signedMinutesPath, setSignedMinutesPath,
    quorum,
    edited,
    draft,
    restoreNotes,
    /** El envío quedó confirmado: borra el borrador y no deja que un guardado tardío lo reviva. */
    markSent() {
      draftRef.current.clear()
      resetFields()
    },
    /** «Descartar borrador»: vacía el formulario y el almacenamiento, y vuelve a guardar lo que se teclee después. */
    discard() {
      clearLocalFormDraft(effectiveKey)
      draftRef.current.rearm()
      resetFields()
    },
    /** Lo que viaja a la acción, sin el identificador de la sesión. */
    payload(incidentId: string | null) {
      return {
        // IR-10: sólo una sesión que nace de un incidente puede registrar también la reunión post accidente.
        postAccidentMeeting: incidentId ? buildPostAccidentPayload(extras) : null,
        minutes,
        minutesPath: signedMinutesPath || null,
        attendedMemberIds,
        excuses: Object.entries(excuses).filter(([, reason]) => reason.trim()).map(([memberId, reason]) => ({ memberId, reason })),
        agreements: agreements.filter((item) => item.description.trim()).map((item) => ({
          description: item.description,
          actionDescription: item.actionDescription,
          responsibleUserId: item.responsibleUserId || null,
          priority: item.priority,
          targetDate: item.targetDate,
        })),
        negligenceRulings: rulings.filter((item) => item.subject.trim()).map((item) => ({
          incidentId,
          subject: item.subject,
          decision: item.decision,
          note: item.note.trim() || null,
        })),
      }
    },
  }
}

export type MinutesForm = ReturnType<typeof useMinutesForm>

/* ── Campos del acta ──────────────────────────────────────────────────────────────────────────────────────────── */

export function MinutesFields({ form, members, assignees, incidentId, requiresSignedMinutes, disabled, idPrefix }: {
  form: MinutesForm
  members: MinutesMember[]
  assignees: MinutesAssignee[]
  incidentId: string | null
  requiresSignedMinutes: boolean
  disabled: boolean
  idPrefix: string
}) {
  const { quorum } = form
  return (
    <>
      <p className="text-sm">
        Quórum: <strong>{quorum.effective} de {quorum.required} requeridos</strong>
        {" "}{quorum.reached ? <MetaBadge meta={{ label: "Alcanzado", variant: "success" }} /> : <MetaBadge meta={{ label: "No alcanzado", variant: "warning" }} />}
        {quorum.missingRepresentations.length > 0 && (
          <span className="mt-1 block text-xs text-[var(--color-text-subtle)]">
            Sin {quorum.missingRepresentations.map((item) => (REPRESENTATION_LABELS[item] ?? item).toLowerCase()).join(" ni ")} presente.
          </span>
        )}
      </p>

      <Field label="Realizada el" htmlFor={`${idPrefix}-held-at`}>
        <DateTimePicker id={`${idPrefix}-held-at`} value={form.heldAt} onChange={form.setHeldAt} />
      </Field>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">Asistencia</span>
          {members.length > 0 && (
            <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-0" onClick={() => form.markAllAttended(form.attendedMemberIds.length < members.length)}>
              {form.attendedMemberIds.length < members.length ? "Marcar a todos presentes" : "Quitar a todos"}
            </Button>
          )}
        </div>
        <div className="max-h-56 overflow-y-auto rounded-md border border-[var(--color-border)]">
          {members.map((member) => {
            const present = form.attendedMemberIds.includes(member.id)
            return (
              <div key={member.id} className="border-b border-[var(--color-border)] px-3 py-2 text-sm last:border-b-0">
                <Checkbox
                  checked={present}
                  onChange={(event) => form.toggleAttended(member.id, event.target.checked)}
                  label={<>
                    {member.workerName}
                    <span className="ml-2 text-xs text-[var(--color-text-subtle)]">
                      {REPRESENTATION_LABELS[member.representation] ?? member.representation} · {SEAT_LABELS[member.seat] ?? member.seat}
                    </span>
                  </>}
                />
                {!present && (
                  <Input
                    className="mt-1"
                    aria-label={`Motivo de inasistencia de ${member.workerName}`}
                    placeholder="Motivo de inasistencia (opcional)"
                    value={form.excuses[member.id] ?? ""}
                    onChange={(event) => form.setExcuse(member.id, event.target.value)}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>

      <EvidenceField
        label="Acta firmada"
        helper={requiresSignedMinutes ? "Obligatoria: escaneo del acta firmada, o la impresa y firmada. PDF o imagen." : "PDF o imagen del acta firmada. Opcional en reuniones anteriores."}
        uploadUrl="/api/prevencion/cphs/evidence"
        value={form.signedMinutesPath}
        onChange={form.setSignedMinutesPath}
        disabled={disabled}
      />

      <Field label="Acta" htmlFor={`${idPrefix}-minutes`} hint="Mínimo 20 caracteres. Teclea lo mismo que quedó en el papel.">
        <Textarea
          id={`${idPrefix}-minutes`} name="minutes" required minLength={20} maxLength={20_000}
          value={form.minutes} onChange={(event) => form.setMinutes(event.target.value)}
        />
      </Field>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">Acuerdos</span>
          <Button type="button" variant="secondary" size="sm" onClick={form.addAgreement}>Agregar acuerdo</Button>
        </div>
        {form.agreements.map((item, index) => (
          <div key={item.id} className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Acuerdo {index + 1}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => form.removeAgreement(item.id)}>Quitar</Button>
            </div>
            <Field label="Descripción" hint="Mínimo 5 caracteres.">
              <Textarea value={item.description} required minLength={5} maxLength={3000}
                onChange={(event) => form.updateAgreement(item.id, { description: event.target.value })} />
            </Field>
            <Field label="Acción" hint="Mínimo 3 caracteres.">
              <Textarea value={item.actionDescription} required minLength={3} maxLength={3000}
                onChange={(event) => form.updateAgreement(item.id, { actionDescription: event.target.value })} />
            </Field>
            <div className="grid gap-2 md:grid-cols-3">
              <Field label="Responsable" hint="Opcional.">
                <Select value={item.responsibleUserId} onValueChange={(value) => form.updateAgreement(item.id, { responsibleUserId: value === "_none" ? "" : value })}>
                  <SelectTrigger><SelectValue placeholder="Sin asignar" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_none">Sin asignar</SelectItem>
                    {assignees.map((assignee) => <SelectItem key={assignee.id} value={assignee.id}>{assignee.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Prioridad">
                <Select value={item.priority} onValueChange={(value) => form.updateAgreement(item.id, { priority: value as AgreementDraft["priority"] })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Baja</SelectItem>
                    <SelectItem value="medium">Media</SelectItem>
                    <SelectItem value="high">Alta</SelectItem>
                    <SelectItem value="critical">Crítica</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Plazo" required hint={`${DEFAULT_AGREEMENT_DAYS} días desde hoy; cámbialo si el acuerdo fija otro.`}>
                <DatePicker value={item.targetDate} onChange={(iso) => form.updateAgreement(item.id, { targetDate: iso })} />
              </Field>
            </div>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-sm font-medium">Negligencia inexcusable</span>
            <p className="text-xs text-[var(--color-text-subtle)]">El comité decide si hubo negligencia inexcusable en un accidente (art. 47 DS 44). Queda como acuerdo del acta.</p>
          </div>
          <Button type="button" variant="secondary" size="sm" className="min-h-11 shrink-0 sm:min-h-0" onClick={form.addRuling}>
            Agregar pronunciamiento
          </Button>
        </div>
        {form.rulings.map((item, index) => (
          <div key={item.id} className="space-y-2 rounded-lg border border-[var(--color-border)] p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Pronunciamiento {index + 1}</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => form.removeRuling(item.id)}>Quitar</Button>
            </div>
            <Field label="Accidente o evento" htmlFor={`cphs-ruling-subject-${item.id}`} hint={incidentId ? "Queda vinculado al incidente que convocó esta reunión." : "Por ejemplo, el código del incidente."}>
              <Input id={`cphs-ruling-subject-${item.id}`} value={item.subject} minLength={3} maxLength={300}
                onChange={(event) => form.updateRuling(item.id, { subject: event.target.value })} />
            </Field>
            <Field label="Decisión del comité" htmlFor={`cphs-ruling-decision-${item.id}`}>
              <OptionSelect id={`cphs-ruling-decision-${item.id}`} value={item.decision}
                onValueChange={(value) => form.updateRuling(item.id, { decision: value as NegligenceDecision })}
                options={NEGLIGENCE_DECISIONS.map((value) => ({ value, label: NEGLIGENCE_DECISION_LABELS[value] }))} />
            </Field>
            <Field label="Observaciones" htmlFor={`cphs-ruling-note-${item.id}`} hint="Opcional.">
              <Textarea id={`cphs-ruling-note-${item.id}`} value={item.note} maxLength={2000}
                onChange={(event) => form.updateRuling(item.id, { note: event.target.value })} />
            </Field>
          </div>
        ))}
      </div>

      {incidentId && <PostAccidentMeetingFields form={form} />}
    </>
  )
}

/** Aviso del borrador y avisos de lo que la restauración no pudo conservar. */
export function MinutesDraftStatus({ form }: { form: MinutesForm }) {
  const { draft } = form
  if (!form.edited && form.restoreNotes.length === 0) return null
  return (
    <div className="flex flex-col gap-1">
      {(draft.status === "saved" || draft.status === "unavailable") && (
        <div className="flex flex-wrap items-center gap-2">
          <LocalDraftNotice status={draft.status} savedAt={draft.savedAt} place={DRAFT_PLACE} />
          {draft.status === "saved" && (
            <Button type="button" variant="ghost" size="sm" onClick={form.discard}>Descartar borrador</Button>
          )}
        </div>
      )}
      {form.restoreNotes.map((message) => (
        <p key={message} role="status" className="text-xs text-[var(--color-warning-ink)]">{message}</p>
      ))}
    </div>
  )
}

/**
 * Confirmación al cerrar el cuadro del acta con lo tecleado a medias (F51): Esc, un clic fuera o la X no la descartan
 * sin avisar. El texto dice la verdad sobre el borrador: si no se pudo guardar, lo escrito se pierde.
 */
export function MinutesCloseGuard({ open, form, onKeepEditing, onClose, what }: {
  open: boolean
  form: MinutesForm
  onKeepEditing: () => void
  onClose: () => void
  /** Qué quedaría sin registrar: «El acta todavía no está cerrada». */
  what: { title: string; pending: string }
}) {
  const kept = form.draft.status === "saved"
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => { if (!next) onKeepEditing() }}
      title={what.title}
      description={kept
        ? `${what.pending} Lo que escribiste queda como borrador en este equipo y vuelve a aparecer al reabrir el cuadro.`
        : `${what.pending} No se pudo guardar un borrador en este equipo: si cierras, lo que escribiste se pierde.`}
      confirmLabel={kept ? "Cerrar y guardar borrador" : "Cerrar y perder lo escrito"}
      cancelLabel="Seguir editando"
      variant={kept ? "default" : "destructive"}
      onConfirm={onClose}
    />
  )
}

/* ── Cierre de acta ───────────────────────────────────────────────────────────────────────────────────────────── */

export function CloseMeetingDialog({ meeting, members, assignees, userId }: {
  meeting: MinutesMeeting
  members: MinutesMember[]
  assignees: MinutesAssignee[]
  userId?: string | null
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [asking, setAsking] = React.useState(false)
  const form = useMinutesForm({ draftKey: minutesDraftKey(meeting.id), userId, members, assignees })
  const operation = useOperation()
  const incidentId = incidentIdFromTriggerRef(meeting.triggerRef)
  const needsSigned = Boolean(meeting.requiresSignedMinutes)

  function requestClose() {
    if (operation.pending) return
    if (form.edited) setAsking(true)
    else setOpen(false)
  }
  function handleOpenChange(value: boolean) {
    if (!value) { requestClose(); return }
    // Con un borrador a medias se conserva la hora que se tecleó; abierto en limpio, la hora de ahora.
    if (!form.edited || !form.heldAt) form.setHeldAt(toLocalInputValue(new Date()))
    setOpen(true)
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!form.heldAt) {
      operation.setMessage("Indica cuándo se realizó la sesión.", "error")
      return
    }
    operation.run(() => closeCommitteeMeetingAction({
      meetingId: meeting.id,
      expectedVersion: meeting.version,
      heldAt: new Date(form.heldAt).toISOString(),
      ...form.payload(incidentId),
    }), (result) => {
      form.markSent()
      setOpen(false)
      // F79: el cuadro se cierra solo; sin este aviso nadie sabe si quedó.
      toast.success(`Acta ${meeting.code} cerrada.`, {
        action: { label: "Ver acta", onClick: () => router.push(`/prevencion/cphs/reuniones/${meeting.id}/print`) },
        description: postAccidentToastLine(readPostAccident(result.data)),
      })
    })
  }
  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild><Button size="sm" variant="secondary">Cerrar acta</Button></DialogTrigger>
        <DialogContent>
          <form onSubmit={submit} className="max-h-[75vh] space-y-4 overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Cerrar acta {meeting.code}</DialogTitle>
              <DialogDescription>
                Sin quórum el cierre se rechaza: un suplente presente cubre a un titular ausente de su misma
                representación, y la sesión exige presencia de ambas representaciones.
              </DialogDescription>
            </DialogHeader>
            <MinutesFields
              form={form} members={members} assignees={assignees} incidentId={incidentId}
              requiresSignedMinutes={needsSigned} disabled={operation.pending} idPrefix={`cphs-close-${meeting.id}`}
            />
            <MinutesDraftStatus form={form} />
            <OperationMessage operation={operation} />
            <DialogFooter>
              <Button type="submit" disabled={operation.pending || !form.quorum.reached || (needsSigned && !form.signedMinutesPath) || (incidentId !== null && postAccidentIssue(form.extras) !== null)}>Cerrar acta</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <MinutesCloseGuard
        open={asking}
        form={form}
        what={{ title: "El acta todavía no está cerrada", pending: "Si cierras este cuadro, el acta sigue abierta." }}
        onKeepEditing={() => setAsking(false)}
        onClose={() => { setAsking(false); setOpen(false) }}
      />
    </>
  )
}
