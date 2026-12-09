"use client"

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { MetaBadge } from "@/components/states/state-badge"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { OperationMessage } from "@/components/prevention/operation-message"
import { useOperation } from "@/lib/hooks/use-operation"
import { REPRESENTATION_LABELS, SEAT_LABELS } from "@/lib/prevention/cphs"
import { assessOrientationCourse, ORIENTATION_COURSE_LEGAL_BASIS, orientationCourseStart } from "@/lib/prevention/cphs-election"
import { formatDate, todayInChile } from "@/lib/utils"
import { adoptOrientationSessionAction, recordMemberOrientationCourseAction } from "../actions"

const BADGE_VARIANT = { info: "info", warning: "warning", danger: "danger", success: "success" } as const

export interface OrientationMember {
  id: string
  workerName: string
  representation: string
  seat: string
  electedOn: string | null
  orientationCourseOn: string | null
  orientationCoursePath: string | null
  /** Sesión `orientacion_cphs` cerrada de la Tanda 1 donde consta la persona. */
  session: { sessionId: string; title: string; endsOn: string } | null
}

/** Descarga según el dominio del archivo: el del comité o el certificado de una sesión de curso. */
export function orientationFileHref(path: string): string {
  const name = encodeURIComponent(path.split("/").pop() ?? "")
  return path.startsWith("storage/course-evidence/") ? `/api/prevencion/cursos/${name}` : `/api/prevencion/cphs/evidence/${name}`
}

/**
 * Curso de orientación de cada integrante (art. 32 DS 44): fecha y archivo, ambos
 * obligatorios. El plazo corre desde la elección (o la constitución si no consta).
 * El estado se calcula: nadie lo «declara».
 */
export function CommitteeOrientationSection({ members, constitutedOn, canManage, active }: {
  members: OrientationMember[]
  constitutedOn: string
  canManage: boolean
  active: boolean
}) {
  const today = todayInChile()
  const rows = members.map((member) => ({
    member,
    assessment: assessOrientationCourse({
      startOn: orientationCourseStart({ electedOn: member.electedOn, constitutedOn }),
      courseOn: member.orientationCourseOn,
      hasEvidence: Boolean(member.orientationCoursePath),
      today,
    }),
  }))
  if (rows.length === 0) return null
  return (
    <section id="orientacion" className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold">Curso de orientación de los integrantes</h2>
        <p className="text-xs text-[var(--color-text-subtle)]">{ORIENTATION_COURSE_LEGAL_BASIS} Sin certificado adjunto no se marca cumplido.</p>
      </div>
      <div className="space-y-3 md:hidden">
        {rows.map(({ member, assessment }) => (
          <ResponsiveDataListCard
            key={member.id}
            title={<span className="whitespace-normal break-words">{member.workerName}</span>}
            description={`${REPRESENTATION_LABELS[member.representation] ?? member.representation} · ${SEAT_LABELS[member.seat] ?? member.seat}`}
            status={<StatusBadge label={assessment.label} dueOn={assessment.dueOn} tone={assessment.tone} showDue={assessment.status === "vence"} />}
            actions={canManage && active ? <OrientationActions member={member} /> : undefined}
          >
            <ResponsiveDataListField label="Plazo">{formatDate(assessment.dueOn)}</ResponsiveDataListField>
            <ResponsiveDataListField label="Curso">{member.orientationCourseOn ? formatDate(member.orientationCourseOn) : "—"}</ResponsiveDataListField>
          </ResponsiveDataListCard>
        ))}
      </div>
      <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Persona</TableHead>
              <TableHead>Plazo</TableHead>
              <TableHead>Curso realizado</TableHead>
              <TableHead>Certificado</TableHead>
              <TableHead>Estado</TableHead>
              {canManage && active && <TableHead className="text-right">Acción</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ member, assessment }) => (
              <TableRow key={member.id}>
                <TableCell className="text-sm">{member.workerName}</TableCell>
                <TableCell className="text-sm tabular-nums">{formatDate(assessment.dueOn)}</TableCell>
                <TableCell className="text-sm tabular-nums">{member.orientationCourseOn ? formatDate(member.orientationCourseOn) : "—"}</TableCell>
                <TableCell className="text-sm">
                  {member.orientationCoursePath
                    ? <a className="underline" href={orientationFileHref(member.orientationCoursePath)} target="_blank" rel="noreferrer">Ver certificado</a>
                    : "—"}
                </TableCell>
                <TableCell><StatusBadge label={assessment.label} dueOn={assessment.dueOn} tone={assessment.tone} showDue={assessment.status === "vence"} /></TableCell>
                {canManage && active && <TableCell className="text-right"><OrientationActions member={member} /></TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  )
}

function StatusBadge({ label, dueOn, tone, showDue }: { label: string; dueOn: string; tone: keyof typeof BADGE_VARIANT; showDue: boolean }) {
  return <MetaBadge meta={{ label: showDue ? `${label} ${formatDate(dueOn)}` : label, variant: BADGE_VARIANT[tone] }} />
}

function OrientationActions({ member }: { member: OrientationMember }) {
  const done = Boolean(member.orientationCourseOn && member.orientationCoursePath)
  return (
    <div className="flex flex-wrap justify-end gap-1">
      {!done && member.session && <AdoptSessionButton memberId={member.id} session={member.session} />}
      <RecordCourseDialog member={member} />
    </div>
  )
}

/** Toma la sesión de orientación ya registrada en Capacitación como respaldo, sin copiar su archivo. */
function AdoptSessionButton({ memberId, session }: { memberId: string; session: NonNullable<OrientationMember["session"]> }) {
  const operation = useOperation()
  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-0" disabled={operation.pending} onClick={() => operation.run(() => adoptOrientationSessionAction({ memberId, sessionId: session.sessionId }))}>
        Usar sesión del {formatDate(session.endsOn)}
      </Button>
      <Link className="text-xs underline" href="/prevencion/capacitacion">Ver en Capacitación</Link>
      <OperationMessage operation={operation} />
    </div>
  )
}

function RecordCourseDialog({ member }: { member: OrientationMember }) {
  const [open, setOpen] = React.useState(false)
  const [courseOn, setCourseOn] = React.useState(member.orientationCourseOn ?? "")
  const [path, setPath] = React.useState("")
  const operation = useOperation()
  function submit(event: React.FormEvent) {
    event.preventDefault()
    operation.run(() => recordMemberOrientationCourseAction({ memberId: member.id, courseOn, evidencePath: path }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0">{member.orientationCourseOn ? "Reemplazar curso" : "Registrar curso"}</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Curso de orientación</DialogTitle>
            <DialogDescription>{member.workerName}. La fecha y el certificado son obligatorios.</DialogDescription>
          </DialogHeader>
          <Field label="Fecha del curso" htmlFor={`cphs-orient-date-${member.id}`} required><DatePicker id={`cphs-orient-date-${member.id}`} value={courseOn} onChange={setCourseOn} max={todayInChile()} /></Field>
          <EvidenceField label="Certificado o constancia" helper="PDF o imagen del certificado del curso." uploadUrl="/api/prevencion/cphs/evidence" value={path} onChange={setPath} disabled={operation.pending} />
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending || !courseOn || !path}>Guardar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
