"use client"

import * as React from "react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { ClearableDatePicker } from "@/components/ui/clearable-date-picker"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { MetaBadge } from "@/components/states/state-badge"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { OperationMessage } from "@/components/prevention/operation-message"
import { useOperation } from "@/lib/hooks/use-operation"
import { DT_REGISTRATION_LEGAL_BASIS, type DtRegistrationAssessment } from "@/lib/prevention/cphs-election"
import {
  CPHS_MANDATE_BASIS,
  ELECTION_CONVENING_DAYS,
  ELECTION_MODALITIES,
  ELECTION_MODALITY_LABELS,
  SEAT_LABELS,
  type ElectionModality,
} from "@/lib/prevention/cphs"
import { addDaysToPlainDate, formatDate, todayInChile } from "@/lib/utils"
import { recordCommitteeDtRegistrationAction, recordCommitteeElectionAction } from "../actions"

const EVIDENCE_URL = "/api/prevencion/cphs/evidence"
const EVIDENCE_HREF = "/api/prevencion/cphs/evidence/"

export interface ElectionInfo {
  id: string
  heldOn: string
  minutesPath: string | null
  eligibleVoters: number | null
  votesCast: number | null
  results: Array<{ workerId: string | null; name: string; votes: number; seat: "titular" | "suplente" | null }>
  dtRegistrationDueOn: string
  dtRegisteredOn: string | null
  dtReference: string | null
  dtAssessment: DtRegistrationAssessment
}

interface WorkerOption { id: string; name: string; position: string | null }

const BADGE_VARIANT = { info: "info", warning: "warning", danger: "danger", success: "success" } as const

/** Elección y registro del acta en la DT (art. 36 DS 44): plazo de 15 días hábiles, alerta y estado. */
export function CommitteeElectionSection({ committeeId, elections, legacyDtRegisteredOn, legacyDtReference, eligibleWorkers, canManage, active }: {
  committeeId: string
  elections: ElectionInfo[]
  legacyDtRegisteredOn: string | null
  legacyDtReference: string | null
  eligibleWorkers: WorkerOption[]
  canManage: boolean
  active: boolean
}) {
  const latest = elections[0] ?? null
  const pending = elections.find((election) => !election.dtRegisteredOn) ?? null
  return (
    <section id="eleccion" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Elección y registro en la Dirección del Trabajo</h2>
        <div className="flex flex-wrap gap-2">
          {canManage && active && pending && <DtRegistrationDialog committeeId={committeeId} election={pending} />}
          {canManage && active && <ElectionDialog committeeId={committeeId} eligibleWorkers={eligibleWorkers} />}
        </div>
      </div>

      {pending && (
        <Callout
          tone={pending.dtAssessment.tone === "danger" ? "danger" : "warning"}
          role={pending.dtAssessment.tone === "danger" ? "alert" : "status"}
          title={pending.dtAssessment.status === "sin_plazo"
            ? "Registrar el acta en la DT"
            : `Registrar el acta en la DT antes del ${formatDate(pending.dtRegistrationDueOn)}`}
        >
          {pending.dtAssessment.status === "vencido"
            ? <>El plazo venció hace {Math.abs(pending.dtAssessment.businessDaysLeft ?? 0)} día(s) hábil(es). Registra el acta en la web de la DT y anota el folio aquí.</>
            : pending.dtAssessment.status === "sin_plazo"
              ? <>No se puede calcular el plazo: la fecha de vencimiento guardada no es válida. Registra el acta en la web de la DT y anota el folio aquí. {DT_REGISTRATION_LEGAL_BASIS}</>
              : <>Quedan {pending.dtAssessment.businessDaysLeft} día(s) hábil(es). {DT_REGISTRATION_LEGAL_BASIS}</>}
        </Callout>
      )}

      {latest ? (
        <div className="grid grid-cols-2 gap-px overflow-hidden border-y border-[var(--color-border)] bg-[var(--color-border)] md:grid-cols-4">
          <Fact label="Elección">{formatDate(latest.heldOn)}</Fact>
          <Fact label="Votos">{latest.votesCast ?? "—"} de {latest.eligibleVoters ?? "—"} habilitados</Fact>
          <Fact label="Registro en la DT">
            <MetaBadge meta={{ label: latest.dtAssessment.label, variant: BADGE_VARIANT[latest.dtAssessment.tone] }} />
            <span className="mt-1 block text-xs text-[var(--color-text-subtle)]">
              {latest.dtRegisteredOn
                ? `${formatDate(latest.dtRegisteredOn)} · folio ${latest.dtReference ?? "—"}`
                : latest.dtAssessment.status === "sin_plazo" ? "Sin fecha de vencimiento válida" : `Vence el ${formatDate(latest.dtRegistrationDueOn)}`}
            </span>
          </Fact>
          <Fact label="Acta de la elección">
            {latest.minutesPath
              ? <a className="underline" href={`${EVIDENCE_HREF}${encodeURIComponent(latest.minutesPath.split("/").pop() ?? "")}`} target="_blank" rel="noreferrer">Ver acta</a>
              : "Sin acta"}
          </Fact>
          {latest.results.length > 0 && (
            <div className="col-span-2 bg-[var(--color-surface-1)] px-4 py-3 md:col-span-4">
              <span className="text-eyebrow">Personas electas</span>
              <ul className="mt-1 grid gap-x-6 gap-y-0.5 text-sm md:grid-cols-2">
                {latest.results.map((row) => (
                  <li key={`${row.workerId}-${row.name}`}>{row.name} · {row.seat ? SEAT_LABELS[row.seat] : "—"} · {row.votes} voto(s)</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : legacyDtRegisteredOn ? (
        <p className="text-sm text-[var(--color-text-muted)]">
          Acta registrada en la DT el {formatDate(legacyDtRegisteredOn)} (folio {legacyDtReference ?? "—"}). Este comité no tiene la elección registrada: sin ella no se puede calcular el plazo de 15 días hábiles.
        </p>
      ) : (
        <p className="text-sm text-[var(--color-text-muted)]">
          Aún no se registra la elección. Al registrarla, la plataforma calcula el plazo de 15 días hábiles para inscribir el acta en la web de la DT. {DT_REGISTRATION_LEGAL_BASIS}
        </p>
      )}
    </section>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-[var(--color-surface-1)] px-4 py-3">
      <span className="text-eyebrow">{label}</span>
      <span className="mt-1 block text-sm font-medium">{children}</span>
    </div>
  )
}

interface ResultDraft { key: number; workerId: string; votes: string; seat: "titular" | "suplente" }
interface DesignationDraft { key: number; name: string; seat: "titular" | "suplente" }

const WIZARD_STEPS = ["Convocatoria", "Votación y acta", "Designación patronal", "Constitución"] as const

/**
 * Asistente de la elección (CTL-06): convocatoria y modalidad, votación y acta,
 * designación de los representantes de la empresa y constitución. Cada paso
 * valida lo suyo antes de avanzar; el registro se envía una sola vez al final.
 */
function ElectionDialog({ committeeId, eligibleWorkers }: { committeeId: string; eligibleWorkers: WorkerOption[] }) {
  const [open, setOpen] = React.useState(false)
  const [step, setStep] = React.useState(0)
  const [convenedOn, setConvenedOn] = React.useState("")
  const [modality, setModality] = React.useState<ElectionModality>("presencial")
  const [heldOn, setHeldOn] = React.useState("")
  const [minutesPath, setMinutesPath] = React.useState("")
  const [eligibleVoters, setEligibleVoters] = React.useState("")
  const [votesCast, setVotesCast] = React.useState("")
  const [rows, setRows] = React.useState<ResultDraft[]>([{ key: 1, workerId: "", votes: "", seat: "titular" }])
  const [designation, setDesignation] = React.useState<DesignationDraft[]>([{ key: 1, name: "", seat: "titular" }])
  const nextKey = React.useRef(2)
  const operation = useOperation()

  // La convocatoria es opcional (el servicio acepta nulo): sin fecha no se valida nada; con fecha,
  // debe ser al menos ELECTION_CONVENING_DAYS días antes de la elección.
  const convening = convenedOn === "" || (heldOn !== "" && convenedOn <= addDaysToPlainDate(heldOn, -ELECTION_CONVENING_DAYS))
  const step1Ready = heldOn !== "" && convening
  const step2Ready = minutesPath !== "" && Number(eligibleVoters) >= 1 && votesCast !== "" && rows.length > 0 && rows.every((row) => row.workerId && row.votes !== "")
  const stepReady = [step1Ready, step2Ready, true, step1Ready && step2Ready][step] ?? false

  function patch(key: number, change: Partial<ResultDraft>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)))
  }
  function patchDesignation(key: number, change: Partial<DesignationDraft>) {
    setDesignation((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)))
  }
  function submit(event: React.FormEvent) {
    event.preventDefault()
    if (step < WIZARD_STEPS.length - 1) {
      if (stepReady) setStep(step + 1)
      return
    }
    operation.run(() => recordCommitteeElectionAction({
      committeeId,
      heldOn,
      convenedOn: convenedOn || null,
      modality,
      employerDesignation: designation.filter((row) => row.name.trim().length >= 3).map((row) => ({ name: row.name.trim(), seat: row.seat })),
      minutesPath,
      eligibleVoters: Number(eligibleVoters),
      votesCast: Number(votesCast),
      results: rows.map((row) => ({ workerId: row.workerId, votes: Number(row.votes), seat: row.seat })),
    }), () => { setOpen(false); setStep(0) })
  }
  const last = step === WIZARD_STEPS.length - 1
  return (
    <Dialog open={open} onOpenChange={(value) => { setOpen(value); if (!value) setStep(0) }}>
      <DialogTrigger asChild><Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0">Registrar elección</Button></DialogTrigger>
      <DialogContent className="h-[min(90dvh,40rem)] max-w-2xl" stableHeight>
        <form onSubmit={submit} className="max-h-[75vh] space-y-4 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Registrar elección</DialogTitle>
            <DialogDescription>
              Paso {step + 1} de {WIZARD_STEPS.length}: {WIZARD_STEPS[step]}. Con la fecha de la elección se calcula el plazo para registrar el acta en la DT: 15 días hábiles.
            </DialogDescription>
          </DialogHeader>

          {step === 0 && (
            <div className="space-y-3">
              <Field label="Fecha de la elección" htmlFor="cphs-election-date" required><DatePicker id="cphs-election-date" value={heldOn} onChange={setHeldOn} max={todayInChile()} /></Field>
              <Field label="Convocada el" htmlFor="cphs-election-convened" hint={`Opcional. La convocatoria se hace con ${ELECTION_CONVENING_DAYS} días de anticipación (arts. 26-27 DS 44).`}
                error={convenedOn && heldOn && !convening ? `Debe ser al menos ${ELECTION_CONVENING_DAYS} días antes de la elección.` : undefined}>
                <ClearableDatePicker id="cphs-election-convened" value={convenedOn} onChange={setConvenedOn} max={heldOn || todayInChile()} />
              </Field>
              <Field label="Modalidad de la votación" htmlFor="cphs-election-modality" hint="Voto secreto y directo, presencial o electrónico.">
                <OptionSelect id="cphs-election-modality" value={modality} onValueChange={(value) => setModality(value as ElectionModality)}
                  options={ELECTION_MODALITIES.map((value) => ({ value, label: ELECTION_MODALITY_LABELS[value] }))} />
              </Field>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <EvidenceField label="Acta de la elección" helper="PDF o imagen. Es obligatoria." uploadUrl={EVIDENCE_URL} value={minutesPath} onChange={setMinutesPath} disabled={operation.pending} />
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Personas habilitadas para votar" htmlFor="cphs-election-eligible" required>
                  <Input id="cphs-election-eligible" type="number" inputMode="numeric" min={1} value={eligibleVoters} onChange={(event) => setEligibleVoters(event.target.value)} />
                </Field>
                <Field label="Votos emitidos" htmlFor="cphs-election-votes" required>
                  <Input id="cphs-election-votes" type="number" inputMode="numeric" min={0} value={votesCast} onChange={(event) => setVotesCast(event.target.value)} />
                </Field>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">Resultados por persona</span>
                  <Button type="button" variant="secondary" size="sm" className="min-h-11 sm:min-h-0" onClick={() => { setRows((current) => [...current, { key: nextKey.current++, workerId: "", votes: "", seat: "titular" }]) }}>Agregar persona</Button>
                </div>
                {rows.map((row, index) => (
                  <div key={row.key} className="grid gap-2 rounded-lg border border-[var(--color-border)] p-3 md:grid-cols-[1fr_6rem_8rem_auto]">
                    <Field label={`Persona ${index + 1}`} htmlFor={`cphs-election-person-${row.key}`}>
                      <OptionSelect
                        id={`cphs-election-person-${row.key}`}
                        value={row.workerId}
                        onValueChange={(value) => patch(row.key, { workerId: value })}
                        options={eligibleWorkers.map((worker) => ({ value: worker.id, label: worker.name }))}
                        placeholder="Selecciona"
                      />
                    </Field>
                    <Field label="Votos" htmlFor={`cphs-election-count-${row.key}`}>
                      <Input id={`cphs-election-count-${row.key}`} type="number" inputMode="numeric" min={0} value={row.votes} onChange={(event) => patch(row.key, { votes: event.target.value })} />
                    </Field>
                    <Field label="Asiento" htmlFor={`cphs-election-seat-${row.key}`}>
                      <OptionSelect id={`cphs-election-seat-${row.key}`} value={row.seat} onValueChange={(value) => patch(row.key, { seat: value as "titular" | "suplente" })} options={[{ value: "titular", label: "Titular" }, { value: "suplente", label: "Suplente" }]} />
                    </Field>
                    {rows.length > 1 && (
                      <div className="flex items-end"><Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setRows((current) => current.filter((other) => other.key !== row.key))}>Quitar</Button></div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Representantes de la empresa</span>
                <Button type="button" variant="secondary" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setDesignation((current) => [...current, { key: nextKey.current++, name: "", seat: "titular" }])}>Agregar persona</Button>
              </div>
              <p className="text-xs text-[var(--color-text-subtle)]">La empresa designa 3 titulares y 3 suplentes (art. 25 DS 44). Puedes completarlo después.</p>
              {designation.map((row, index) => (
                <div key={row.key} className="grid gap-2 rounded-lg border border-[var(--color-border)] p-3 md:grid-cols-[1fr_8rem_auto]">
                  <Field label={`Nombre ${index + 1}`} htmlFor={`cphs-designation-name-${row.key}`}>
                    <Input id={`cphs-designation-name-${row.key}`} value={row.name} maxLength={200} onChange={(event) => patchDesignation(row.key, { name: event.target.value })} />
                  </Field>
                  <Field label="Asiento" htmlFor={`cphs-designation-seat-${row.key}`}>
                    <OptionSelect id={`cphs-designation-seat-${row.key}`} value={row.seat} onValueChange={(value) => patchDesignation(row.key, { seat: value as "titular" | "suplente" })} options={[{ value: "titular", label: "Titular" }, { value: "suplente", label: "Suplente" }]} />
                  </Field>
                  {designation.length > 1 && (
                    <div className="flex items-end"><Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setDesignation((current) => current.filter((other) => other.key !== row.key))}>Quitar</Button></div>
                  )}
                </div>
              ))}
            </div>
          )}

          {step === 3 && (
            <dl className="grid gap-2 text-sm">
              <div><dt className="text-xs text-[var(--color-text-subtle)]">Elección</dt><dd>{formatDate(heldOn)} · {ELECTION_MODALITY_LABELS[modality]} · {convenedOn ? `convocada el ${formatDate(convenedOn)}` : "sin fecha de convocatoria"}</dd></div>
              <div><dt className="text-xs text-[var(--color-text-subtle)]">Votación</dt><dd>{votesCast} votos de {eligibleVoters} habilitados · {rows.length} persona(s) electa(s)</dd></div>
              <div><dt className="text-xs text-[var(--color-text-subtle)]">Representantes de la empresa</dt><dd>{designation.filter((row) => row.name.trim().length >= 3).length} designado(s)</dd></div>
              <div><dt className="text-xs text-[var(--color-text-subtle)]">Mandato</dt><dd>{CPHS_MANDATE_BASIS}</dd></div>
              <div><dt className="text-xs text-[var(--color-text-subtle)]">Registro en la DT</dt><dd>{DT_REGISTRATION_LEGAL_BASIS}</dd></div>
            </dl>
          )}

          <OperationMessage operation={operation} />
          <DialogFooter>
            {step > 0 && <Button type="button" variant="ghost" className="min-h-11 sm:min-h-0" onClick={() => setStep(step - 1)} disabled={operation.pending}>Atrás</Button>}
            <Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending || !stepReady}>{last ? "Registrar elección" : "Siguiente"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DtRegistrationDialog({ committeeId, election }: { committeeId: string; election: ElectionInfo }) {
  const [open, setOpen] = React.useState(false)
  const [registeredOn, setRegisteredOn] = React.useState("")
  const [reference, setReference] = React.useState("")
  const operation = useOperation()
  function submit(event: React.FormEvent) {
    event.preventDefault()
    operation.run(() => recordCommitteeDtRegistrationAction({ committeeId, dtRegisteredOn: registeredOn, dtRegistrationReference: reference }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" className="min-h-11 sm:min-h-0">Registrar en la DT</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Registro del acta en la DT</DialogTitle>
            <DialogDescription>Plazo: {formatDate(election.dtRegistrationDueOn)}. {DT_REGISTRATION_LEGAL_BASIS}</DialogDescription>
          </DialogHeader>
          <Field label="Fecha de registro" htmlFor="cphs-dt-date" required><DatePicker id="cphs-dt-date" value={registeredOn} onChange={setRegisteredOn} min={election.heldOn} max={todayInChile()} /></Field>
          <Field label="Folio o comprobante" htmlFor="cphs-dt-ref" required hint="Mínimo 3 caracteres.">
            <Input id="cphs-dt-ref" value={reference} onChange={(event) => setReference(event.target.value)} minLength={3} maxLength={200} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending || !registeredOn || reference.trim().length < 3}>Guardar registro</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
