"use client"

import * as React from "react"
import Link from "next/link"
import { Buildings, UserCircle } from "@phosphor-icons/react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  PREVENTIVE_ORGANIZATION_LABELS,
  type PreventiveOrganization,
} from "@/lib/prevention/cphs-organization"
import { COMMITTEE_PROGRAM_STATUS_LABELS } from "@/lib/prevention/cphs-program"
import {
  DELEGATE_NO_IMMUNITY_NOTICE,
  HEADCOUNT_NOT_LOADED_MESSAGE,
  maxDelegateTermEnd,
} from "@/lib/prevention/department"
import { formatDate, formatQty, todayInChile } from "@/lib/utils"
import { Callout } from "@/components/ui/callout"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { designateDelegateAction, endDelegateAction, recordDtRegistrationAction } from "../actions"
import { OperationMessage } from "@/components/prevention/operation-message"

interface Profile {
  worksiteId: string
  worksiteName: string
  headcount: number
  /** false con dotación 0: no cargada, la regla de CPHS no se puede evaluar. */
  headcountLoaded?: boolean
  declaredHeadcount: { year: number; month: number; workerCount: number } | null
  prevencionista: string | null
  committee: {
    id: string; name: string; mandateEndsOn: string; mandateExpired: boolean
    dtRegisteredOn: string | null; dtRegistrationReference: string | null
  } | null
  delegate: { id: string; workerName: string; designatedOn: string; termEndsOn: string | null; version: number; assemblyMinutesPath?: string | null } | null
  program: { id: string; committeeId: string; year: number; status: string } | null
  compliance: { required: PreventiveOrganization; compliant: boolean; detail: string }
}

/** Departamento de Prevención de la empresa (se decide por la dotación total, no por la de la faena). */
export interface DepartmentLine {
  applies: boolean | null
  expert: { fullName: string; validFrom: string } | null
}

interface WorkerOption {
  id: string
  name: string
  position: string | null
}

export function WorksiteProfile({ profile, eligibleWorkers, canManage, department = null }: {
  profile: Profile
  eligibleWorkers: WorkerOption[]
  canManage: boolean
  department?: DepartmentLine | null
}) {
  const headcountLoaded = profile.headcountLoaded ?? profile.headcount > 0
  const facts = [
    { label: "Dotación activa", value: headcountLoaded ? formatQty(profile.headcount) : "Sin cargar", hint: headcountLoaded ? "Trabajadores propios en el padrón" : "El padrón no tiene personas activas en la faena" },
    {
      label: "Dotación declarada",
      value: profile.declaredHeadcount ? formatQty(profile.declaredHeadcount.workerCount) : "Sin declarar",
      hint: profile.declaredHeadcount
        ? `Indicadores ${String(profile.declaredHeadcount.month).padStart(2, "0")}/${profile.declaredHeadcount.year}`
        : "No hay período cargado en indicadores",
    },
    { label: "Órgano exigible", value: headcountLoaded ? PREVENTIVE_ORGANIZATION_LABELS[profile.compliance.required] : "Sin evaluar", hint: headcountLoaded ? "Según dotación" : "Falta la dotación" },
    { label: "Prevencionista", value: profile.prevencionista ?? "Sin asignar", hint: "El más frecuente en la dotación" },
  ]
  /* Los dos conteos vienen de fuentes distintas y discrepar es señal, no error:
   * uno es el padrón vivo y el otro lo carga RRHH por mes. */
  const headcountMismatch = profile.declaredHeadcount !== null
    && profile.declaredHeadcount.workerCount !== profile.headcount

  /* Sólo se despliega el órgano exigible por dotación (o el que ya existe); el
   * otro queda plegado con «No corresponde por dotación». El exigible va primero. */
  const required = profile.compliance.required
  const organSections = [
    { id: "cphs" as const, title: "Comité Paritario", expanded: Boolean(profile.committee) || (headcountLoaded && required === "cphs") },
    { id: "delegate" as const, title: "Delegado de Seguridad y Salud", expanded: Boolean(profile.delegate) || (headcountLoaded && required === "delegate") },
  ].sort((a, b) => Number(b.expanded) - Number(a.expanded) || (a.id === required ? -1 : b.id === required ? 1 : 0))

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-px overflow-hidden border-y border-[var(--color-border)] bg-[var(--color-border)] md:grid-cols-4">
        {facts.map((fact) => (
          <div key={fact.label} className="bg-[var(--color-surface-1)] px-4 py-3">
            <span className="text-eyebrow">{fact.label}</span>
            <span className="mt-1 block text-sm font-medium">{fact.value}</span>
            <span className="text-xs text-[var(--color-text-subtle)]">{fact.hint}</span>
          </div>
        ))}
      </div>

      {headcountLoaded ? (
        <div className={`rounded-md border p-4 text-sm ${profile.compliance.compliant
          ? "border-[var(--color-border)]"
          : "border-[var(--color-danger-line)] bg-[var(--color-surface-2)]"}`}>
          <div className="flex items-center gap-2">
            <MetaBadge meta={{ label: `${profile.compliance.compliant ? "Al día" : "Brecha"}`, variant: profile.compliance.compliant ? "success" : "danger" }} />
            <span>{profile.compliance.detail}</span>
          </div>
        </div>
      ) : (
        <Callout tone="warning">{HEADCOUNT_NOT_LOADED_MESSAGE}. Carga la dotación de la faena para saber si corresponde comité o delegado.</Callout>
      )}

      {department && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--color-border)] p-4 text-sm">
          <div>
            <span className="text-eyebrow block">Departamento de Prevención</span>
            <span>
              {department.applies === null ? "Sin evaluar: falta la dotación de la empresa" : department.applies ? "Corresponde" : "No corresponde"}
              {department.expert ? ` · Experto vigente: ${department.expert.fullName}` : department.applies ? " · Sin experto vigente" : ""}
            </span>
          </div>
          <Button asChild size="sm" variant="secondary"><Link href="/prevencion/departamento">Ver departamento</Link></Button>
        </div>
      )}

      {headcountMismatch && (
        <p className="rounded-md border border-[var(--color-warning-line)] bg-[var(--color-surface-2)] p-4 text-sm">
          La dotación del padrón ({profile.headcount}) no coincide con la declarada en indicadores
          ({profile.declaredHeadcount?.workerCount}). La obligación se calcula sobre el padrón; conviene
          revisar cuál de las dos está desactualizada.
        </p>
      )}

      {organSections.map((organ) => (
        <OrganSection
          key={organ.id}
          title={organ.title}
          expanded={organ.expanded}
          foldedText={headcountLoaded ? "No corresponde por dotación" : HEADCOUNT_NOT_LOADED_MESSAGE}
        >
          {organ.id === "cphs" ? (
            <>
        {profile.committee ? (
          <div className="space-y-3 rounded-lg border border-[var(--color-border)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link href={`/prevencion/cphs/${profile.committee.id}`} className="text-sm font-medium hover:underline">
                {profile.committee.name}
              </Link>
              <MetaBadge meta={{ label: `${profile.committee.mandateExpired ? "Mandato vencido" : "Vigente"}`, variant: profile.committee.mandateExpired ? "warning" : "success" }} />
            </div>
            <p className="text-sm text-[var(--color-text-subtle)]">Mandato hasta {formatDate(profile.committee.mandateEndsOn)}</p>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
              <div className="text-sm">
                <span className="text-eyebrow block">Registro ante la Dirección del Trabajo</span>
                {profile.committee.dtRegisteredOn ? (
                  <span>{formatDate(profile.committee.dtRegisteredOn)} · {profile.committee.dtRegistrationReference}</span>
                ) : (
                  <span className="text-[var(--color-text-subtle)]">Sin registrar</span>
                )}
              </div>
              {canManage && <DtRegistrationDialog committeeId={profile.committee.id} registered={Boolean(profile.committee.dtRegisteredOn)} />}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
              <div className="text-sm">
                <span className="text-eyebrow block">Programa de trabajo</span>
                {profile.program ? (
                  <span>
                    {profile.program.year} · {COMMITTEE_PROGRAM_STATUS_LABELS[profile.program.status] ?? profile.program.status}
                  </span>
                ) : (
                  <span className="text-[var(--color-text-subtle)]">Sin programa registrado</span>
                )}
              </div>
              {profile.program ? (
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/prevencion/cphs/${profile.program.committeeId}/programa?programa=${profile.program.id}`}>
                    Ver programa
                  </Link>
                </Button>
              ) : canManage ? (
                <Button asChild size="sm" variant="secondary">
                  <Link href={`/prevencion/cphs/${profile.committee.id}/programa`}>Crear programa</Link>
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <EmptyState
            icon={<Buildings size={24} />}
            title="La faena no tiene comité paritario"
            description="Constituye el comité desde el módulo CPHS cuando la dotación haga exigible este órgano preventivo."
            action={(
              <Button asChild size="sm" variant="secondary">
                <Link href={`/prevencion/cphs?faena=${encodeURIComponent(profile.worksiteId)}`}>Ir a CPHS</Link>
              </Button>
            )}
            compact
          />
        )}
            </>
          ) : (
            <>
              <p className="text-xs text-[var(--color-text-subtle)]">{DELEGATE_NO_IMMUNITY_NOTICE}. Elegido en asamblea, con acta; mandato de hasta 2 años.</p>
        {profile.delegate ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] p-4">
            <div className="text-sm">
              <span className="font-medium">{profile.delegate.workerName}</span>
              <span className="block text-xs text-[var(--color-text-subtle)]">
                Designado el {formatDate(profile.delegate.designatedOn)}
                {profile.delegate.termEndsOn ? ` · hasta ${formatDate(profile.delegate.termEndsOn)}` : ""}
                {profile.delegate.assemblyMinutesPath ? (
                  <>
                    {" · "}
                    <a className="underline" href={`/api/prevencion/cphs/evidence/${profile.delegate.assemblyMinutesPath.split("/").pop()}`} target="_blank" rel="noreferrer">Ver acta de la asamblea</a>
                  </>
                ) : " · Sin acta de la asamblea"}
              </span>
            </div>
            {canManage && <EndDelegateDialog delegate={profile.delegate} />}
          </div>
        ) : (
          <EmptyState
            icon={<UserCircle size={24} />}
            title="La faena no tiene delegado vigente"
            description={eligibleWorkers.length > 0 ? "Designa a una persona de la dotación activa para cubrir la organización preventiva exigible." : "No hay personas elegibles en esta faena. Revisa primero la dotación asignada."}
            action={canManage && eligibleWorkers.length > 0 ? <DesignateDelegateDialog worksiteId={profile.worksiteId} eligibleWorkers={eligibleWorkers} /> : undefined}
            compact
          />
        )}
            </>
          )}
        </OrganSection>
      ))}
    </div>
  )
}

function OrganSection({ title, expanded, foldedText, children }: {
  title: string
  expanded: boolean
  foldedText: string
  children: React.ReactNode
}) {
  if (!expanded) {
    return (
      <details className="rounded-lg border border-[var(--color-border)] p-3">
        <summary className="cursor-pointer text-sm font-semibold">
          {title} <span className="font-normal text-[var(--color-text-subtle)]">· {foldedText}</span>
        </summary>
        <div className="mt-3 space-y-3">{children}</div>
      </details>
    )
  }
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

/* ── Designación de delegado ──────────────────────────────────────────────── */

function DesignateDelegateDialog({ worksiteId, eligibleWorkers }: { worksiteId: string; eligibleWorkers: WorkerOption[] }) {
  const [open, setOpen] = React.useState(false)
  const [workerId, setWorkerId] = React.useState("")
  const [designatedOn, setDesignatedOn] = React.useState(() => todayInChile())
  /* El término arranca en el máximo del art. 66 (2 años) y sigue a la fecha de
   * designación mientras la persona no lo haya cambiado a mano. */
  const [termEndsOn, setTermEndsOn] = React.useState(() => maxDelegateTermEnd(todayInChile()))
  const [termEdited, setTermEdited] = React.useState(false)
  const [minutesPath, setMinutesPath] = React.useState("")
  const operation = useOperation()
  const maxTerm = designatedOn ? maxDelegateTermEnd(designatedOn) : undefined

  function changeDesignation(value: string) {
    setDesignatedOn(value)
    if (!termEdited && value) setTermEndsOn(maxDelegateTermEnd(value))
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => designateDelegateAction({
      worksiteId,
      workerId: form.get("workerId"),
      designatedOn,
      termEndsOn: termEndsOn || null,
      assemblyMinutesPath: minutesPath,
    }), () => { setOpen(false); setWorkerId(""); setMinutesPath("") })
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm">Designar delegado</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Designar delegado</DialogTitle>
            <DialogDescription>
              Elegido en asamblea de las personas trabajadoras de la faena (art. 66 DS 44). Debe pertenecer a la dotación activa.
            </DialogDescription>
          </DialogHeader>
          <Field label="Persona" required>
            <OptionSelect
              name="workerId"
              value={workerId}
              onValueChange={setWorkerId}
              placeholder="Selecciona persona"
              options={eligibleWorkers.map((worker) => ({
                value: worker.id,
                label: worker.position ? `${worker.name} · ${worker.position}` : worker.name,
              }))}
            />
          </Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Designado el" required><DatePicker name="designatedOn" value={designatedOn} onChange={changeDesignation} /></Field>
            <Field label="Término del mandato" hint="Hasta 2 años desde la designación.">
              <DatePicker
                name="termEndsOn"
                value={termEndsOn}
                onChange={(value) => { setTermEndsOn(value); setTermEdited(true) }}
                min={designatedOn || undefined}
                max={maxTerm}
              />
            </Field>
          </div>
          <EvidenceField
            label="Acta de la asamblea (archivo)"
            helper="Obligatoria. PDF o imagen del acta en que se eligió al delegado."
            uploadUrl="/api/prevencion/cphs/evidence"
            value={minutesPath}
            onChange={setMinutesPath}
          />
          <p className="text-xs text-[var(--color-text-subtle)]">{DELEGATE_NO_IMMUNITY_NOTICE}.</p>
          <OperationMessage operation={operation} />
          <DialogFooter>
            <Button type="submit" disabled={operation.pending || !workerId || !minutesPath}>Designar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function EndDelegateDialog({ delegate }: { delegate: { id: string; workerName: string; version: number } }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => endDelegateAction({
      delegateId: delegate.id,
      expectedVersion: delegate.version,
      reason: form.get("reason"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="secondary">Terminar período</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Terminar período de {delegate.workerName}</DialogTitle>
            <DialogDescription>Queda registrado con su motivo; no se borra el historial.</DialogDescription>
          </DialogHeader>
          <Field label="Motivo" hint="Mínimo 10 caracteres.">
            <Textarea name="reason" required minLength={10} maxLength={1000} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Terminar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Registro ante la Dirección del Trabajo ───────────────────────────────── */

function DtRegistrationDialog({ committeeId, registered }: { committeeId: string; registered: boolean }) {
  const [open, setOpen] = React.useState(false)
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => recordDtRegistrationAction({
      committeeId,
      dtRegisteredOn: form.get("dtRegisteredOn"),
      dtRegistrationReference: form.get("dtRegistrationReference"),
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary">{registered ? "Actualizar registro" : "Registrar ante la DT"}</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Registro ante la Dirección del Trabajo</DialogTitle>
            <DialogDescription>
              El acta y el comprobante como archivos se adjuntan desde Documentación SST, vinculados al comité.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Fecha de registro"><DatePicker name="dtRegisteredOn" /></Field>
            <Field label="Folio o referencia" hint="Mínimo 3 caracteres.">
              <Input name="dtRegistrationReference" required minLength={3} maxLength={200} />
            </Field>
          </div>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Guardar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
