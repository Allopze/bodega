"use client"

import * as React from "react"
import Link from "next/link"
import { CalendarDots, UsersThree } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { DatePicker } from "@/components/ui/date-picker"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { EmptyState } from "@/components/ui/empty-state"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  COMMITTEE_MEETING_STATUS_LABELS,
  COMMITTEE_STATUS_LABELS,
  MEETING_TYPE_LABELS,
  MEMBER_ROLE_LABELS,
  MEMBER_STATUS_LABELS,
  REPRESENTATION_LABELS,
  SEAT_LABELS,
} from "@/lib/prevention/cphs"
import { personSexLabel } from "@/lib/person-sex"
import { formatDate, formatDateTime } from "@/lib/utils"
import { addCommitteeMemberAction } from "../actions"
import { Field } from "@/components/ui/field"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  DissolveCommitteeDialog,
  ParityNoteDialog,
  ReplaceMemberDialog,
  ResignMemberDialog,
} from "./committee-lifecycle-dialogs"
import { CommitteeCommissions } from "./committee-commissions"
import { ScheduleMeetingDialog } from "./committee-schedule-dialog"
import { CommitteeElectionSection, type ElectionInfo } from "./committee-election"
import { CommitteeOrientationSection, type OrientationMember } from "./committee-orientation"
import { CommitteeSuggestions, type MeetingSuggestionInfo } from "./committee-suggestions"
import { CommitteeReceivedDocuments, type DeliveryInfo } from "./committee-received-documents"
import { CommitteeAgreements, CommitteeFunctionsChecklist, type AgreementInfo } from "./committee-functions"
import { parityIssueMessage } from "@/lib/prevention/cphs"
import { EXTRAORDINARY_MEETING_REASON_LABEL, type ExtraordinaryMeetingReason } from "@/lib/prevention/cphs-deliveries"
import { OperationMessage } from "@/components/prevention/operation-message"
import { MeetingRowActions } from "./committee-meeting-row-actions"
import { ConveningResultHost } from "./committee-convening-host"
import { RecordHeldMeetingDialog } from "./committee-held-meeting-dialog"

interface CommitteeInfo {
  id: string
  name: string
  status: string
  constitutedOn: string
  mandateEndsOn: string
  meetingDayOfMonth: number | null
  dtRegisteredOn: string | null
  dtRegistrationReference: string | null
  version: number
}

interface ParityInfo {
  valid: boolean
  issues: { kind: string; detail: string }[]
}

interface ParityNoteInfo {
  note: string
  notedAt: string | null
  notedByName: string | null
}

interface CadenceInfo {
  monthsWithoutMeeting: number
  overdue: boolean
}

interface MemberInfo {
  id: string
  workerName: string
  representation: string
  seat: string
  role: string | null
  status: string
  hasFuero: boolean
  sex: string | null
  electedOn: string | null
  workerId: string
  orientationCourseOn: string | null
  orientationCoursePath: string | null
}

interface MeetingInfo {
  id: string
  code: string
  /** Código aleatorio previo a la serie CPHS-AAAA-NNNN; las actas ya lo citan. */
  legacyCode: string | null
  meetingType: string
  scheduledFor: string
  agenda: string
  status: string
  quorumReached: boolean
  convened: number
  attended: number
  guests: number
  agreements: number
  agendaSentAt: string | null
  sentToManagementAt: string | null
  extraordinaryReason: string | null
  /** Gatillo de la reunión, p. ej. `incident:<id>`: prellena el incidente del pronunciamiento. */
  triggerRef?: string | null
  /** CTL-09: la reunión es posterior al corte y exige el acta firmada al cerrarse. */
  requiresSignedMinutes?: boolean
  version: number
}

interface CommissionInfo {
  id: string
  name: string
  purpose: string
  memberCount: number
}

interface WorkerOption {
  id: string
  name: string
  position: string | null
}

interface Props {
  committee: CommitteeInfo
  worksiteName: string
  parity: ParityInfo
  parityNote: ParityNoteInfo | null
  mandateExpired: boolean
  cadence: CadenceInfo
  members: MemberInfo[]
  meetings: MeetingInfo[]
  eligibleWorkers: WorkerOption[]
  assignees: { id: string; name: string }[]
  commissions: CommissionInfo[]
  canManage: boolean
  elections: ElectionInfo[]
  suggestions: MeetingSuggestionInfo[]
  deliveries: DeliveryInfo[]
  agreements: AgreementInfo[]
  orientationSessions: Record<string, { sessionId: string; title: string; endsOn: string }>
  /** Personas de la faena para los resultados de la elección, también cuando aún no hay integrantes. */
  workerOptions: WorkerOption[]
  /** Dueño de los borradores locales del acta (CPHS-4); sin él no se guardan. */
  userId?: string | null
}

/** La ficha del comité. El anfitrión del resultado de «Convocar sesión» envuelve todo: ver `ConveningResultHost`. */
export function CommitteeDetail(props: Props) {
  return <ConveningResultHost><CommitteeDetailContent {...props} /></ConveningResultHost>
}

function CommitteeDetailContent({
  committee, worksiteName, parity, parityNote, mandateExpired, cadence, members, meetings, eligibleWorkers, assignees, commissions, canManage,
  elections, suggestions, deliveries, agreements, orientationSessions, workerOptions, userId,
}: Props) {
  const active = committee.status === "active" && !mandateExpired
  const activeMembers = members.filter((item) => item.status === "active")
  const facts = [
    { label: "Estado", value: COMMITTEE_STATUS_LABELS[mandateExpired ? "expired" : committee.status] ?? committee.status },
    { label: "Faena", value: worksiteName },
    { label: "Constituido", value: formatDate(committee.constitutedOn) },
    { label: "Mandato hasta", value: formatDate(committee.mandateEndsOn) },
    { label: "Día de sesión", value: committee.meetingDayOfMonth ? `Día ${committee.meetingDayOfMonth} de cada mes` : "Sin declarar" },
    { label: "Cadencia", value: cadence.overdue ? "Sin sesionar (2+ meses)" : "Al día" },
  ]
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-px overflow-hidden border-y border-[var(--color-border)] bg-[var(--color-border)] md:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label} className="bg-[var(--color-surface-1)] px-4 py-3">
            <span className="text-eyebrow">{fact.label}</span>
            <span className="mt-1 block text-sm font-medium">{fact.value}</span>
          </div>
        ))}
      </div>

      <CommitteeSuggestions committeeId={committee.id} suggestions={suggestions} canManage={canManage} active={active} />

      {!parity.valid && (
        <div className="rounded-md border border-[var(--color-warning-line)] bg-[var(--color-surface-2)] p-4 text-sm">
          <p className="font-medium">{parity.issues.every((issue) => issue.kind === "gender_parity") ? "Hay un punto de la composición por revisar:" : "El comité no cumple los requisitos de validez:"}</p>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {parity.issues.map((issue) => <li key={issue.detail}>{parityIssueMessage(issue.detail)}</li>)}
          </ul>
          {canManage && active && parity.issues.some((issue) => issue.kind === "gender_parity") && (
            <div className="mt-3"><ParityNoteDialog committeeId={committee.id} currentNote={parityNote?.note ?? null} /></div>
          )}
        </div>
      )}
      {parityNote && (
        <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4 text-sm">
          <p className="font-medium">Justificación de la paridad de género (art. 29 DS 44)</p>
          <p className="mt-1">{parityNote.note}</p>
          <p className="mt-1 text-xs text-[var(--color-text-subtle)]">
            {parityNote.notedAt ? `Registrada el ${formatDate(parityNote.notedAt)}` : "Registrada"}{parityNote.notedByName ? ` por ${parityNote.notedByName}` : ""}.
          </p>
          {canManage && active && <div className="mt-3"><ParityNoteDialog committeeId={committee.id} currentNote={parityNote.note} /></div>}
        </div>
      )}

      <section id="sesiones" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Sesiones ({meetings.length})</h2>
          {meetings.length > 0 && canManage && active && (
            <div className="flex flex-wrap gap-2">
              <RecordHeldMeetingDialog committeeId={committee.id} members={activeMembers} assignees={assignees} userId={userId} suggestions={canManage && active ? suggestions : []} />
              <ScheduleMeetingDialog committeeId={committee.id} />
            </div>
          )}
        </div>
        {meetings.length === 0 ? (
          <EmptyState
            icon={<CalendarDots size={24} />}
            title="El comité aún no tiene sesiones"
            description="Convoca la primera sesión, o registra una que ya se realizó, para dejar asistencia, acuerdos y el acta del comité."
            action={canManage && active ? (
              <div className="flex flex-wrap justify-center gap-2">
                <ScheduleMeetingDialog committeeId={committee.id} />
                <RecordHeldMeetingDialog committeeId={committee.id} members={activeMembers} assignees={assignees} userId={userId} suggestions={canManage && active ? suggestions : []} />
              </div>
            ) : undefined}
            compact
          />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Código</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Convocada</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Asistencia</TableHead>
                  <TableHead className="text-right">Acuerdos</TableHead>
                  {canManage && <TableHead className="text-right">Acción</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {meetings.map((meeting) => (
                  <TableRow key={meeting.id}>
                    <TableCell>
                      <span className="font-mono text-xs">{meeting.code}</span>
                      {meeting.legacyCode && <span className="block text-xs text-[var(--color-text-subtle)]">Código anterior: {meeting.legacyCode}</span>}
                      <span className="block max-w-xs text-xs text-[var(--color-text-subtle)]">{meeting.agenda}</span>
                      {meeting.agendaSentAt && <span className="block text-xs text-[var(--color-text-subtle)]">Tabla enviada previamente</span>}
                    </TableCell>
                    <TableCell className="text-sm">
                      {MEETING_TYPE_LABELS[meeting.meetingType] ?? meeting.meetingType}
                      {meeting.extraordinaryReason && <span className="block text-xs text-[var(--color-text-subtle)]">{EXTRAORDINARY_MEETING_REASON_LABEL[meeting.extraordinaryReason as ExtraordinaryMeetingReason] ?? meeting.extraordinaryReason}</span>}
                    </TableCell>
                    <TableCell className="text-sm tabular-nums">{formatDateTime(meeting.scheduledFor)}</TableCell>
                    <TableCell>
                      <MetaBadge meta={{ label: `${COMMITTEE_MEETING_STATUS_LABELS[meeting.status] ?? meeting.status}`, variant: meeting.status === "closed" ? "success" : meeting.status === "cancelled" ? "outline" : "default" }} />
                      {meeting.status === "closed" && !meeting.quorumReached && (
                        <span className="block text-xs text-[var(--color-text-subtle)]">Sin quórum</span>
                      )}
                      {meeting.status === "closed" && meeting.sentToManagementAt && (
                        <span className="block text-xs text-[var(--color-text-subtle)]">Entregada a la gerencia</span>
                      )}
                      {(meeting.status === "closed" || meeting.status === "scheduled") && (
                        <Link className="block text-xs underline" href={`/prevencion/cphs/reuniones/${meeting.id}/print`}>
                          {meeting.status === "closed" ? "Ver acta" : "Imprimir acta para firmar"}
                        </Link>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono text-sm tabular-nums">
                      {meeting.attended} / {meeting.convened}
                      {meeting.guests > 0 && <span className="block text-xs text-[var(--color-text-subtle)]">+{meeting.guests} invitado(s)</span>}
                    </TableCell>
                    <TableCell className="text-right font-mono text-sm tabular-nums">{meeting.agreements}</TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        <MeetingRowActions meeting={meeting} members={activeMembers} eligibleWorkers={eligibleWorkers} assignees={assignees} userId={userId} />
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <CommitteeElectionSection
        committeeId={committee.id}
        elections={elections}
        legacyDtRegisteredOn={committee.dtRegisteredOn}
        legacyDtReference={committee.dtRegistrationReference}
        eligibleWorkers={workerOptions}
        canManage={canManage}
        active={active}
      />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Integrantes ({activeMembers.length} activos)</h2>
          {members.length > 0 && canManage && active && eligibleWorkers.length > 0 && (
            <AddMemberDialog committeeId={committee.id} eligibleWorkers={eligibleWorkers} existingMemberNames={activeMembers.map((m) => m.workerName)} />
          )}
        </div>
        {members.length === 0 ? (
          <EmptyState
            icon={<UsersThree size={24} />}
            title="El comité aún no tiene integrantes"
            description={eligibleWorkers.length > 0 ? "Incorpora a las personas titulares y suplentes para constituir la representación paritaria." : "No hay personas elegibles en esta faena. Revisa primero la dotación asignada."}
            action={canManage && active && eligibleWorkers.length > 0 ? (
              <AddMemberDialog committeeId={committee.id} eligibleWorkers={eligibleWorkers} existingMemberNames={[]} />
            ) : undefined}
            compact
          />
        ) : (
          <>
          <div className="space-y-3 md:hidden">
            {members.map((member) => (
              <ResponsiveDataListCard
                key={member.id}
                title={<span className="whitespace-normal break-words">{member.workerName}</span>}
                description={`${REPRESENTATION_LABELS[member.representation] ?? member.representation} · ${SEAT_LABELS[member.seat] ?? member.seat}`}
                status={<MetaBadge meta={{ label: `${MEMBER_STATUS_LABELS[member.status] ?? member.status}`, variant: member.status === "active" ? "success" : "outline" }} />}
                actions={canManage && member.status === "active" ? (
                  <>
                    <ReplaceMemberDialog
                      memberId={member.id}
                      workerName={member.workerName}
                      eligibleWorkers={eligibleWorkers}
                      existingMemberNames={activeMembers.map((m) => m.workerName)}
                    />
                    <ResignMemberDialog memberId={member.id} workerName={member.workerName} />
                  </>
                ) : undefined}
              >
                <ResponsiveDataListField label="Cargo">{member.role ? MEMBER_ROLE_LABELS[member.role] ?? member.role : "—"}</ResponsiveDataListField>
                <ResponsiveDataListField label="Sexo">{personSexLabel(member.sex)}</ResponsiveDataListField>
                <ResponsiveDataListField label="Fuero">{member.hasFuero ? "Sí" : "No"}</ResponsiveDataListField>
              </ResponsiveDataListCard>
            ))}
          </div>
          <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Persona</TableHead>
                  <TableHead>Representación</TableHead>
                  <TableHead>Asiento</TableHead>
                  <TableHead>Cargo</TableHead>
                  <TableHead>Sexo</TableHead>
                  <TableHead>Fuero</TableHead>
                  <TableHead>Estado</TableHead>
                  {canManage && <TableHead className="text-right">Acción</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell className="text-sm">{member.workerName}</TableCell>
                    <TableCell className="text-sm">{REPRESENTATION_LABELS[member.representation] ?? member.representation}</TableCell>
                    <TableCell className="text-sm">{SEAT_LABELS[member.seat] ?? member.seat}</TableCell>
                    <TableCell className="text-sm">{member.role ? MEMBER_ROLE_LABELS[member.role] ?? member.role : "—"}</TableCell>
                    <TableCell className="text-sm">{personSexLabel(member.sex)}</TableCell>
                    <TableCell className="text-sm">{member.hasFuero ? "Sí" : "No"}</TableCell>
                    <TableCell className="text-sm">
                      <MetaBadge meta={{ label: `${MEMBER_STATUS_LABELS[member.status] ?? member.status}`, variant: member.status === "active" ? "success" : "outline" }} />
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right">
                        {member.status === "active" && (
                          <div className="flex justify-end gap-1">
                            <ReplaceMemberDialog
                              memberId={member.id}
                              workerName={member.workerName}
                              eligibleWorkers={eligibleWorkers}
                              existingMemberNames={activeMembers.map((m) => m.workerName)}
                            />
                            <ResignMemberDialog memberId={member.id} workerName={member.workerName} />
                          </div>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          </>
        )}
      </section>

      <CommitteeOrientationSection
        constitutedOn={committee.constitutedOn}
        canManage={canManage}
        active={active}
        members={activeMembers.map((member) => ({
          id: member.id,
          workerName: member.workerName,
          representation: member.representation,
          seat: member.seat,
          electedOn: member.electedOn,
          orientationCourseOn: member.orientationCourseOn,
          orientationCoursePath: member.orientationCoursePath,
          session: orientationSessions[member.workerId] ?? null,
        } satisfies OrientationMember))}
      />

      <CommitteeAgreements agreements={agreements} />

      <CommitteeReceivedDocuments committeeId={committee.id} deliveries={deliveries} canManage={canManage} active={active} />

      <CommitteeFunctionsChecklist committeeId={committee.id} />

      <CommitteeCommissions
        committeeId={committee.id}
        commissions={commissions}
        members={activeMembers.map((member) => ({ id: member.id, name: member.workerName }))}
        canManage={canManage}
      />

      {canManage && active && (
        <section className="space-y-3 border-t border-[var(--color-border)] pt-6">
          <h2 className="text-sm font-semibold text-[var(--color-danger-ink)]">Zona de riesgo</h2>
          <div className="flex items-center justify-between rounded-lg border border-[var(--color-danger-line)] p-4">
            <p className="text-sm text-[var(--color-text-subtle)]">Disolver el comité es un acto formal, no una eliminación: queda en el historial.</p>
            <DissolveCommitteeDialog committeeId={committee.id} version={committee.version} />
          </div>
        </section>
      )}
    </div>
  )
}

/* ── Alta de integrante ───────────────────────────────────────────────────── */

function AddMemberDialog({ committeeId, eligibleWorkers, existingMemberNames }: {
  committeeId: string
  eligibleWorkers: WorkerOption[]
  existingMemberNames: string[]
}) {
  const [open, setOpen] = React.useState(false)
  const [workerId, setWorkerId] = React.useState(eligibleWorkers[0]?.id ?? "")
  const [representation, setRepresentation] = React.useState("company")
  const [seat, setSeat] = React.useState("titular")
  const [role, setRole] = React.useState("")
  const operation = useOperation()
  const existing = new Set(existingMemberNames)
  const available = eligibleWorkers.filter((worker) => !existing.has(worker.name))
  // La persona recién incorporada sale de `available` pero seguía elegida, y el
  // siguiente envío la volvía a agregar: se cae a la primera disponible.
  const selectedWorkerId = available.some((worker) => worker.id === workerId) ? workerId : (available[0]?.id ?? "")
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const role = String(form.get("role") ?? "").trim()
    const electedOn = String(form.get("electedOn") ?? "").trim()
    operation.run(() => addCommitteeMemberAction({
      committeeId,
      workerId: form.get("workerId"),
      representation: form.get("representation"),
      seat: form.get("seat"),
      role: role || null,
      electedOn: electedOn || null,
      hasFuero: form.get("hasFuero") === "on",
    }), () => {
      setOpen(false)
      setRepresentation("company")
      setSeat("titular")
      setRole("")
    })
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm">Agregar integrante</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Agregar integrante</DialogTitle>
            <DialogDescription>Debe pertenecer al mismo centro de trabajo del comité.</DialogDescription>
          </DialogHeader>
          {available.length === 0 ? (
            <p className="text-sm text-[var(--color-text-subtle)]">Toda la dotación elegible ya integra el comité.</p>
          ) : (
            <>
              <Field label="Persona">
                <Select value={selectedWorkerId} onValueChange={setWorkerId}><SelectTrigger><SelectValue placeholder="Selecciona persona" /></SelectTrigger><SelectContent>{available.map((worker) => <SelectItem key={worker.id} value={worker.id}>{worker.name}{worker.position ? ` · ${worker.position}` : ""}</SelectItem>)}</SelectContent></Select><input type="hidden" name="workerId" value={selectedWorkerId} />
              </Field>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Representación">
                  <Select value={representation} onValueChange={setRepresentation}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="company">Empresa</SelectItem><SelectItem value="workers">Personas trabajadoras</SelectItem></SelectContent></Select><input type="hidden" name="representation" value={representation} />
                </Field>
                <Field label="Asiento">
                  <Select value={seat} onValueChange={setSeat}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="titular">Titular</SelectItem><SelectItem value="suplente">Suplente</SelectItem></SelectContent></Select><input type="hidden" name="seat" value={seat} />
                </Field>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="Cargo" hint="Opcional.">
                  <Select value={role} onValueChange={setRole}><SelectTrigger><SelectValue placeholder="Integrante" /></SelectTrigger><SelectContent><SelectItem value="_none">Integrante</SelectItem><SelectItem value="presidente">Presidente</SelectItem><SelectItem value="secretario">Secretario</SelectItem></SelectContent></Select><input type="hidden" name="role" value={role === "_none" ? "" : role} />
                </Field>
                <div className="mt-6"><Checkbox name="hasFuero" label="Con fuero" /></div>
              </div>
              {/* El período del integrante es el mandato del comité (DS 54): no
                  se pide aparte porque no habría regla que lo aplicara. */}
              <Field label="Electo el" hint="Opcional."><DatePicker name="electedOn" /></Field>
            </>
          )}
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || available.length === 0}>Agregar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
