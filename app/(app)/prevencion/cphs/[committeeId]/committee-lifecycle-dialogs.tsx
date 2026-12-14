"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  cancelCommitteeMeetingAction,
  dissolveCommitteeAction,
  recordCommitteeParityNoteAction,
  replaceCommitteeMemberAction,
  resignCommitteeMemberAction,
} from "../actions"
import { OperationMessage } from "@/components/prevention/operation-message"

interface WorkerOption {
  id: string
  name: string
  position: string | null
}

/* ── Justificación de la paridad de género ────────────────────────────────── */

export function ParityNoteDialog({ committeeId, currentNote }: { committeeId: string; currentNote: string | null }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => recordCommitteeParityNoteAction({ committeeId, note: form.get("note") }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0">
          {currentNote ? "Editar justificación" : "Registrar justificación"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Justificación de la paridad de género</DialogTitle>
            <DialogDescription>
              Art. 29 DS 44: paridad de género entre los titulares. Deja constancia de por qué los titulares de las
              personas trabajadoras no incluyen un hombre y una mujer. Queda con fecha y con quien la registra.
            </DialogDescription>
          </DialogHeader>
          <Field label="Justificación" htmlFor="parity-note" hint="Mínimo 10 caracteres.">
            <Textarea id="parity-note" name="note" required minLength={10} maxLength={1000} rows={4} defaultValue={currentNote ?? ""} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Guardar justificación</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Disolver comité ──────────────────────────────────────────────────────── */

export function DissolveCommitteeDialog({ committeeId, version }: { committeeId: string; version: number }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => dissolveCommitteeAction({
      committeeId,
      expectedVersion: version,
      reason: form.get("reason"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="destructive">Disolver comité</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Disolver el comité</DialogTitle>
            <DialogDescription>
              Es distinto de dejar vencer el mandato: queda registrado como un acto con motivo, no como una fecha que pasó.
            </DialogDescription>
          </DialogHeader>
          <Field label="Motivo" htmlFor="dissolve-reason" hint="Mínimo 10 caracteres.">
            <Textarea id="dissolve-reason" name="reason" required minLength={10} maxLength={1000} rows={3} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" variant="destructive" disabled={operation.pending}>Disolver</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Renuncia de integrante ───────────────────────────────────────────────── */

export function ResignMemberDialog({ memberId, workerName }: { memberId: string; workerName: string }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => resignCommitteeMemberAction({
      memberId,
      reason: form.get("reason"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost">Renuncia</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Renuncia de {workerName}</DialogTitle>
            <DialogDescription>El asiento queda vacante. La paridad puede pasar a reportarse incumplida hasta cubrirlo.</DialogDescription>
          </DialogHeader>
          <Field label="Motivo" htmlFor="resign-reason" hint="Mínimo 10 caracteres.">
            <Textarea id="resign-reason" name="reason" required minLength={10} maxLength={1000} rows={3} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Registrar renuncia</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Reemplazo de integrante ──────────────────────────────────────────────── */

export function ReplaceMemberDialog({ memberId, workerName, eligibleWorkers, existingMemberNames }: {
  memberId: string
  workerName: string
  eligibleWorkers: WorkerOption[]
  existingMemberNames: string[]
}) {
  const [open, setOpen] = React.useState(false)
  const existing = new Set(existingMemberNames)
  const available = eligibleWorkers.filter((worker) => !existing.has(worker.name))
  const [workerId, setWorkerId] = React.useState("")
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const electedOn = String(form.get("electedOn") ?? "").trim()
    operation.run(() => replaceCommitteeMemberAction({
      memberId,
      workerId: form.get("workerId"),
      reason: form.get("reason"),
      electedOn: electedOn || null,
    }), () => { setOpen(false); setWorkerId("") })
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost">Reemplazar</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Reemplazar a {workerName}</DialogTitle>
            <DialogDescription>La misma silla, con otra persona: hereda representación, asiento y cargo.</DialogDescription>
          </DialogHeader>
          {available.length === 0 ? (
            <p className="text-sm text-[var(--color-text-subtle)]">Toda la dotación elegible ya integra el comité.</p>
          ) : (
            <>
              <Field label="Reemplazante">
                <OptionSelect
                  id="replace-worker"
                  name="workerId"
                  value={workerId}
                  onValueChange={setWorkerId}
                  placeholder="Selecciona persona"
                  options={available.map((worker) => ({
                    value: worker.id,
                    label: worker.position ? `${worker.name} · ${worker.position}` : worker.name,
                  }))}
                />
              </Field>
              {/* El reemplazante hereda el mandato del comité, que es el
                  período del integrante bajo el DS 54. */}
              <Field label="Electo el" hint="Opcional."><DatePicker name="electedOn" /></Field>
            </>
          )}
          <Field label="Motivo" htmlFor="replace-reason" hint="Mínimo 10 caracteres.">
            <Textarea id="replace-reason" name="reason" required minLength={10} maxLength={1000} rows={3} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || !workerId}>Reemplazar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Cancelar sesión ──────────────────────────────────────────────────────── */

/**
 * Cancelar una convocatoria. Sin botón propio (CPHS-3, TB4): la fila de la sesión lo ofrece en su menú «⋯» y lo abre con
 * `open`, así que el cuadro vive fuera del menú y no se desmonta cuando éste se cierra.
 */
export function CancelMeetingDialog({ meetingId, code, version, open, onOpenChange }: {
  meetingId: string
  code: string
  version: number
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => cancelCommitteeMeetingAction({
      meetingId,
      expectedVersion: version,
      reason: form.get("reason"),
    }), () => onOpenChange(false))
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Cancelar {code}</DialogTitle>
            <DialogDescription>Una convocatoria que no se realizó se cancela con motivo; no se borra.</DialogDescription>
          </DialogHeader>
          <Field label="Motivo" htmlFor="cancel-meeting-reason" hint="Mínimo 10 caracteres.">
            <Textarea id="cancel-meeting-reason" name="reason" required minLength={10} maxLength={1000} rows={3} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Cancelar sesión</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
