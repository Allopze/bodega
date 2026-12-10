"use client"

import Link from "next/link"
import { useState, type FormEvent } from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EmptyState } from "@/components/ui/empty-state"
import { ExportLink } from "@/components/ui/export-button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import {
  LEGAL_APPLICABILITY_STATUS_LABELS,
  LEGAL_COMPLIANCE_STATUS_LABELS,
  LEGAL_REQUIREMENT_STATUS_LABELS,
  legalStatusVariant,
} from "@/lib/prevention/badges"
import { formatDate, todayInChile } from "@/lib/utils"
import { legalEvidenceRef, parseLegalEvidenceRef } from "@/lib/prevention/legal-folder"
import { useOperation } from "@/lib/hooks/use-operation"
import { Field } from "@/components/ui/field"
import type { getLegalDashboard } from "@/lib/services/prevention-risk-legal"
import {
  approveLegalApplicabilityAction,
  assessLegalComplianceAction,
  createLegalRequirementDraftAction,
  loadBaseLegalRequirementsAction,
  proposeLegalApplicabilityAction,
  transitionLegalRequirementAction,
} from "./actions"
import { OperationMessage } from "@/components/prevention/operation-message"

type Dashboard = Awaited<ReturnType<typeof getLegalDashboard>>
type EvidenceDocument = { id: string; title: string; typeName: string | null }
type Responsible = { id: string; name: string }
/** Lo que hace falta para elegir respaldo y responsable (GOB-13). */
export type LegalFormOptions = { documents: EvidenceDocument[]; responsibles: Responsible[]; titles: Record<string, string> }

const NO_EVIDENCE = "_none"

/** La evidencia se elige del registro documental; la anterior, escrita a mano, se muestra como texto. */
function EvidenceRef({ value, titles }: { value: string | null; titles: Record<string, string> }) {
  const parsed = parseLegalEvidenceRef(value)
  if (parsed.kind === "none") return <>pendiente</>
  if (parsed.kind === "text") return <>{parsed.text}</>
  return (
    <Link href={`/prevencion/documentacion/${parsed.documentId}`} className="text-[var(--color-primary)] underline-offset-2 hover:underline">
      {titles[parsed.documentId] ?? "Documento del registro"}
    </Link>
  )
}

function EvidenceSelect({ documents, value, onChange, required }: { documents: EvidenceDocument[]; value: string; onChange: (value: string) => void; required?: boolean }) {
  return (
    <Field
      label="Evidencia"
      required={required}
      hint={documents.length === 0 ? "No hay documentos vigentes que puedas elegir. Cárgalo antes en el Registro documental." : "Documento vigente del Registro documental que respalda el cumplimiento."}
    >
      <Select value={value || NO_EVIDENCE} onValueChange={(next) => onChange(next === NO_EVIDENCE ? "" : next)}>
        <SelectTrigger><SelectValue placeholder="Elige un documento" /></SelectTrigger>
        <SelectContent>
          {!required && <SelectItem value={NO_EVIDENCE}>Sin evidencia todavía</SelectItem>}
          {documents.map((doc) => <SelectItem key={doc.id} value={doc.id}>{doc.title}{doc.typeName ? ` · ${doc.typeName}` : ""}</SelectItem>)}
        </SelectContent>
      </Select>
    </Field>
  )
}

function ResponsibleSelect({ responsibles, value, onChange }: { responsibles: Responsible[]; value: string; onChange: (value: string) => void }) {
  return (
    <Field label="Responsable">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger><SelectValue placeholder="Elige a la persona responsable" /></SelectTrigger>
        <SelectContent>{responsibles.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  )
}

export function LegalRequirementsHeaderActions({ canAssess, canExport }: { canAssess: boolean; canExport: boolean }) {
  return <div className="flex gap-2">{canExport && <ExportLink href="/api/prevencion/requisitos-legales/export" />}{canAssess && <LoadBaseRequirementsButton />}{canAssess && <CreateRequirementDialog />}</div>
}

/** «Cargar requisitos base»: catálogo por artículo del DS 44, Ley 16.744, DS 594 y DS 76, como borradores. */
function LoadBaseRequirementsButton() {
  const operation = useOperation({ feedback: "toast" })
  return (
    <Button type="button" variant="secondary" disabled={operation.pending} onClick={() => operation.run(() => loadBaseLegalRequirementsAction())}>
      Cargar requisitos base
    </Button>
  )
}

function CreateRequirementDialog() {
  const [open, setOpen] = useState(false); const [sourceType, setSourceType] = useState("legal"); const operation = useOperation()
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const v = new FormData(event.currentTarget); operation.run(() => createLegalRequirementDraftAction({ code: v.get("code"), sourceType: v.get("sourceType"), authority: v.get("authority"), sourceTitle: v.get("sourceTitle"), sourceReference: v.get("sourceReference"), sourceUrl: v.get("sourceUrl") || null, article: v.get("article"), requirement: v.get("requirement"), versionLabel: v.get("versionLabel"), validFrom: v.get("validFrom"), topic: v.get("topic"), chomeRole: v.get("chomeRole"), evidenceRequired: v.get("evidenceRequired"), frequency: v.get("frequency") }), () => setOpen(false)) }
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button>Nuevo requisito</Button></DialogTrigger><DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto"><form onSubmit={submit} className="space-y-4"><DialogHeader><DialogTitle>Nuevo requisito</DialogTitle><DialogDescription>Registra una obligación granular. Su contenido y aplicabilidad deben pasar revisión segregada.</DialogDescription></DialogHeader><div className="grid gap-3 md:grid-cols-2"><Field label="Código"><Input name="code" required /></Field><Field label="Tipo de fuente"><Select value={sourceType} onValueChange={setSourceType}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="legal">Ley</SelectItem><SelectItem value="regulatory">Reglamento</SelectItem><SelectItem value="contractual">Contrato</SelectItem><SelectItem value="standard">Norma voluntaria/contractual</SelectItem><SelectItem value="internal">Política interna</SelectItem></SelectContent></Select><input type="hidden" name="sourceType" value={sourceType} /></Field><Field label="Autoridad / contraparte"><Input name="authority" required /></Field><Field label="Título de la fuente"><Input name="sourceTitle" required /></Field><Field label="Referencia"><Input name="sourceReference" required /></Field><Field label="URL oficial"><Input name="sourceUrl" type="url" /></Field><Field label="Artículo / cláusula"><Input name="article" required /></Field><Field label="Versión"><Input name="versionLabel" required /></Field><Field label="Vigente desde"><DatePicker name="validFrom" defaultValue={todayInChile()} /></Field><Field label="Tema"><Input name="topic" required /></Field></div><Field label="Requisito"><Textarea name="requirement" required minLength={10} /></Field><Field label="Rol de Chome"><Textarea name="chomeRole" required /></Field><Field label="Evidencia requerida"><Textarea name="evidenceRequired" required /></Field><Field label="Frecuencia"><Input name="frequency" required /></Field><OperationMessage operation={operation} /><DialogFooter><Button type="submit" disabled={operation.pending}>Crear borrador</Button></DialogFooter></form></DialogContent></Dialog>
}

export function LegalRequirementsWorkbench({ dashboard, worksites, processes, canAssess, canApprove, options }: {
  dashboard: Dashboard
  worksites: Dashboard["worksites"]
  processes: Dashboard["processes"]
  canAssess: boolean
  canApprove: boolean
  canExport: boolean
  options: LegalFormOptions
}) {
  // Los contadores los calcula el servicio: la vigencia del requisito es lo que
  // decide si una aplicabilidad cuenta, y recalcularla acá volvía a contar
  // obligaciones derogadas (LEGAL-01).
  const counts = dashboard.counts
  return <div className="space-y-4"><div className="grid grid-cols-2 overflow-hidden border-y lg:grid-cols-4"><a href="#requisitos" className="border-r px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Requisitos vigentes</span><strong className="block text-xl">{counts.requirementsInForce}</strong></a><a href="#aplicabilidad" className="border-r px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Aplicables</span><strong className="block text-xl">{counts.applicable}</strong>{counts.superseded > 0 && <span className="block text-xs text-[var(--color-text-subtle)]">{counts.superseded} por re-evaluar</span>}</a><a href="#brechas" className="border-r px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Con evidencia y cumplimiento</span><strong className="block text-xl">{counts.compliant}/{counts.applicable}</strong></a><a href="#aplicabilidad" className="px-4 py-3 hover:bg-[var(--color-surface-2)]"><span className="text-eyebrow">Aprobaciones pendientes</span><strong className="block text-xl">{counts.pendingApproval}</strong></a></div>
    <Tabs defaultValue="requirements"><TabsList><TabsTrigger value="requirements">Registro legal</TabsTrigger><TabsTrigger value="applicability">Aplicabilidad ({dashboard.applicabilities.length})</TabsTrigger><TabsTrigger value="gaps">Brechas ({dashboard.gaps.length})</TabsTrigger></TabsList>
      <TabsContent value="requirements" className="space-y-3"><div id="requisitos">{dashboard.requirements.length === 0 ? <EmptyState title="Sin requisitos registrados" description={canAssess ? "Crea cada obligación por artículo o cláusula, con su fuente y la evidencia que la acredita." : "Todavía no hay obligaciones cargadas. Pide a quien evalúa requisitos legales que las registre."} action={canAssess ? <CreateRequirementDialog /> : undefined} /> : dashboard.requirements.map((requirement) => <section key={requirement.id} className="rounded-lg border p-4"><div className="flex flex-wrap justify-between gap-3"><div><div className="flex gap-2"><strong><Link href={`/prevencion/requisitos-legales/${requirement.id}`} className="text-[var(--color-primary)] underline-offset-2 hover:underline">{requirement.code} · {requirement.article}</Link></strong><MetaBadge meta={{ label: requirement.status === "published" && !requirement.inForce ? "Vigencia terminada" : LEGAL_REQUIREMENT_STATUS_LABELS[requirement.status] ?? requirement.status, variant: legalStatusVariant(requirement.inForce ? requirement.status : "superseded") }} /></div><p className="mt-1 text-sm">{requirement.requirement}</p><p className="mt-1 text-xs text-[var(--color-text-subtle)]">{requirement.authority} · {requirement.sourceReference} · v{requirement.requirementVersion} · vigencia {formatDate(requirement.validFrom)}{requirement.validTo ? ` a ${formatDate(requirement.validTo)}` : " en adelante"}</p></div><div className="flex gap-2"><RequirementTransition requirement={requirement} canAssess={canAssess} canApprove={canApprove} />{requirement.inForce && canAssess && <ApplicabilityDialog requirementId={requirement.id} worksites={worksites} processes={processes} applicabilities={dashboard.applicabilities} options={options} />}</div></div></section>)}</div></TabsContent>
      <TabsContent value="applicability" className="space-y-3"><div id="aplicabilidad">{dashboard.applicabilities.length === 0 ? <EmptyState title="Sin decisiones de aplicabilidad" description="Propón por faena si cada requisito vigente aplica o no, con fundamento." /> : dashboard.applicabilities.map(({ applicability, requirement, worksiteName, inForce }) => <section key={applicability.id} className="rounded-lg border p-4"><div className="flex flex-wrap justify-between gap-3"><div><div className="flex gap-2"><strong><Link href={`/prevencion/requisitos-legales/${requirement.id}`} className="text-[var(--color-primary)] underline-offset-2 hover:underline">{requirement.code}</Link> · {worksiteName}</strong><MetaBadge meta={{ label: LEGAL_APPLICABILITY_STATUS_LABELS[applicability.applicabilityStatus] ?? applicability.applicabilityStatus, variant: legalStatusVariant(applicability.applicabilityStatus) }} /><MetaBadge meta={{ label: LEGAL_COMPLIANCE_STATUS_LABELS[applicability.complianceStatus] ?? applicability.complianceStatus, variant: legalStatusVariant(applicability.complianceStatus) }} />{!inForce && <MetaBadge meta={{ label: "Requisito no vigente · re-evaluar", variant: "outline" }} />}</div><p className="mt-1 text-sm">{applicability.rationale}</p><p className="mt-1 text-xs text-[var(--color-text-subtle)]">Responsable: {applicability.responsibleSnapshot} · Evidencia: <EvidenceRef value={applicability.evidenceReference} titles={options.titles} />{applicability.evidenceDueAt ? ` · plazo ${formatDate(applicability.evidenceDueAt)}` : ""}</p></div><div className="flex gap-2">{applicability.applicabilityStatus.startsWith("proposed_") && canApprove && <ApprovalDialog applicability={applicability} />}{inForce && applicability.applicabilityStatus === "applicable" && canAssess && <ComplianceDialog applicability={applicability} requirement={requirement} options={options} />}</div></div></section>)}</div></TabsContent>
      <TabsContent value="gaps" className="space-y-3"><div id="brechas">{dashboard.gaps.length === 0 ? <EmptyState title="Sin brechas en el alcance visible" description="Los requisitos aplicables tienen evidencia y evaluación vigente." /> : dashboard.gaps.map(({ applicability, requirement, worksiteName, gapReason, capa, nextAssessmentAt }) => <div key={applicability.id} className="rounded-lg border border-[var(--color-danger-line)] p-4"><strong><Link href={`/prevencion/requisitos-legales/${requirement.id}`} className="text-[var(--color-primary)] underline-offset-2 hover:underline">{requirement.code}</Link> · {worksiteName}</strong><p className="mt-1 text-sm">{gapReason}</p>
        {/* GOB-13: cada brecha dice quién la resuelve, para cuándo y con qué respaldo. */}
        <dl className="mt-2 grid gap-x-6 gap-y-1 text-xs text-[var(--color-text-muted)] sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="inline">Responsable: </dt><dd className="inline text-[var(--color-text)]">{capa?.responsibleSnapshot ?? applicability.responsibleSnapshot}</dd></div>
          <div><dt className="inline">Plazo: </dt><dd className="inline text-[var(--color-text)]">{capa ? formatDate(capa.targetDate) : applicability.evidenceDueAt ? formatDate(applicability.evidenceDueAt) : nextAssessmentAt ? formatDate(nextAssessmentAt) : "sin plazo"}</dd></div>
          <div><dt className="inline">Evidencia: </dt><dd className="inline text-[var(--color-text)]"><EvidenceRef value={applicability.evidenceReference} titles={options.titles} /></dd></div>
          <div><dt className="inline">Acción correctiva: </dt><dd className="inline">{capa ? <Link href={`/prevencion/capa/${capa.id}`} className="text-[var(--color-primary)] underline-offset-2 hover:underline">{capa.code}</Link> : "sin acción abierta"}</dd></div>
        </dl></div>)}</div></TabsContent>
    </Tabs></div>
}

/* El código de cada requisito enlaza a su ficha (`/prevencion/requisitos-legales/[id]`):
 * la ficha, con su historial de versiones y aplicabilidad por faena, existía pero
 * no había cómo llegar a ella desde el registro. */
function RequirementTransition({ requirement, canAssess, canApprove }: { requirement: Dashboard["requirements"][number]; canAssess: boolean; canApprove: boolean }) {
  const next = requirement.status === "draft" && canAssess ? ["in_review", "Enviar"] : requirement.status === "in_review" && canAssess ? ["reviewed", "Revisar"] : requirement.status === "reviewed" && canApprove ? ["approved", "Aprobar"] : requirement.status === "approved" && canApprove ? ["published", "Publicar"] : null
  const [open, setOpen] = useState(false); const operation = useOperation(); if (!next) return null
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const v = new FormData(event.currentTarget); operation.run(() => transitionLegalRequirementAction({ requirementId: requirement.id, expectedVersion: requirement.version, toStatus: next![0], reason: v.get("reason") }), () => setOpen(false)) }
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="sm" variant="secondary">{next[1]}</Button></DialogTrigger><DialogContent><form onSubmit={submit} className="space-y-4"><DialogHeader><DialogTitle>{next[1]} requisito</DialogTitle><DialogDescription>La segregación también se verifica en el servidor.</DialogDescription></DialogHeader><Field label="Fundamento"><Textarea name="reason" required minLength={10} /></Field><OperationMessage operation={operation} /><DialogFooter><Button type="submit" disabled={operation.pending}>{next[1]}</Button></DialogFooter></form></DialogContent></Dialog>
}

function ApplicabilityDialog({ requirementId, worksites, processes, applicabilities, options }: { requirementId: string; worksites: Dashboard["worksites"]; processes: Dashboard["processes"]; applicabilities: Dashboard["applicabilities"]; options: LegalFormOptions }) {
  const [open, setOpen] = useState(false)
  const [worksiteId, setWorksiteId] = useState(worksites[0]?.id ?? "")
  const [processId, setProcessId] = useState("")
  const [status, setStatus] = useState("proposed_applicable")
  const [responsibleId, setResponsibleId] = useState("")
  const [evidenceId, setEvidenceId] = useState("")
  const [evidenceDueAt, setEvidenceDueAt] = useState("")
  const operation = useOperation()
  // D5: la decisión que ya existe para esta faena/proceso viaja con su versión,
  // y si está aprobada, re-evaluarla exige un motivo que el servidor verifica.
  const existing = applicabilities.find(({ applicability }) => applicability.requirementId === requirementId && applicability.worksiteId === worksiteId && (applicability.processId ?? "") === processId)?.applicability
  const reopensApproved = Boolean(existing?.approvedAt)
  const responsible = options.responsibles.find((item) => item.id === responsibleId)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const v = new FormData(event.currentTarget)
    operation.run(() => proposeLegalApplicabilityAction({
      requirementId,
      worksiteId: v.get("worksiteId"),
      processId: v.get("processId") || null,
      activityReference: v.get("activityReference") || null,
      applicabilityStatus: v.get("status"),
      rationale: v.get("rationale"),
      responsibleUserId: responsible?.id ?? null,
      responsibleSnapshot: responsible?.name ?? "",
      evidenceReference: evidenceId ? legalEvidenceRef(evidenceId) : null,
      evidenceDueAt: evidenceDueAt || null,
      expectedVersion: existing?.version,
      reevaluationReason: reopensApproved ? v.get("reevaluationReason") : null,
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm">Evaluar aplicabilidad</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Proponer aplicabilidad</DialogTitle>
            <DialogDescription>Una decisión de no aplicabilidad exige fundamento y aprobador diferente.</DialogDescription>
          </DialogHeader>
          <Field label="Faena"><Select value={worksiteId} onValueChange={setWorksiteId}><SelectTrigger><SelectValue placeholder="Selecciona faena" /></SelectTrigger><SelectContent>{worksites.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="worksiteId" value={worksiteId} /></Field>
          <Field label="Proceso opcional"><Select value={processId} onValueChange={(v) => setProcessId(v === "_none" ? "" : v)}><SelectTrigger><SelectValue placeholder="Toda la faena" /></SelectTrigger><SelectContent><SelectItem value="_none">Toda la faena</SelectItem>{processes.filter((item) => item.worksiteId === worksiteId).map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select><input type="hidden" name="processId" value={processId} /></Field>
          <Field label="Actividad / alcance"><Input name="activityReference" /></Field>
          <Field label="Decisión"><Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="proposed_applicable">Aplicable</SelectItem><SelectItem value="proposed_not_applicable">No aplicable</SelectItem></SelectContent></Select><input type="hidden" name="status" value={status} /></Field>
          <Field label="Fundamento"><Textarea name="rationale" required minLength={10} /></Field>
          {reopensApproved && <Field label="Motivo de la re-evaluación" required hint="Esta faena ya tiene una decisión aprobada: al enviarla vuelve a quedar pendiente de aprobación y el cumplimiento, sin evaluar."><Textarea name="reevaluationReason" required minLength={10} /></Field>}
          <ResponsibleSelect responsibles={options.responsibles} value={responsibleId} onChange={setResponsibleId} />
          <EvidenceSelect documents={options.documents} value={evidenceId} onChange={setEvidenceId} />
          <Field label="Fecha límite de evidencia"><DatePicker name="evidenceDueAt" value={evidenceDueAt} onChange={setEvidenceDueAt} /></Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || !responsible}>Enviar a aprobación</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ApprovalDialog({ applicability }: { applicability: Dashboard["applicabilities"][number]["applicability"] }) {
  const [open, setOpen] = useState(false); const operation = useOperation()
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const v = new FormData(event.currentTarget); operation.run(() => approveLegalApplicabilityAction({ applicabilityId: applicability.id, expectedVersion: applicability.version, reason: v.get("reason") }), () => setOpen(false)) }
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button size="sm">Aprobar decisión</Button></DialogTrigger><DialogContent><form onSubmit={submit} className="space-y-4"><DialogHeader><DialogTitle>Aprobar aplicabilidad</DialogTitle><DialogDescription>Confirma la decisión y su fundamento; no podrás aprobar tu propia evaluación.</DialogDescription></DialogHeader><Field label="Fundamento de aprobación"><Textarea name="reason" required minLength={10} /></Field><OperationMessage operation={operation} /><DialogFooter><Button type="submit" disabled={operation.pending}>Aprobar</Button></DialogFooter></form></DialogContent></Dialog>
}

function ComplianceDialog({ applicability, requirement, options }: { applicability: Dashboard["applicabilities"][number]["applicability"]; requirement: Dashboard["applicabilities"][number]["requirement"]; options: LegalFormOptions }) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState("compliant")
  const [priority, setPriority] = useState("high")
  const [evidenceId, setEvidenceId] = useState(parseLegalEvidenceRef(applicability.evidenceReference).kind === "document" ? (parseLegalEvidenceRef(applicability.evidenceReference) as { documentId: string }).documentId : "")
  const [responsibleId, setResponsibleId] = useState("")
  const [nextAssessmentAt, setNextAssessmentAt] = useState("")
  const [targetDate, setTargetDate] = useState("")
  const operation = useOperation()
  const gap = status !== "compliant"
  const responsible = options.responsibles.find((item) => item.id === responsibleId)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const v = new FormData(event.currentTarget)
    operation.run(() => assessLegalComplianceAction({
      applicabilityId: applicability.id,
      expectedVersion: applicability.version,
      status,
      finding: v.get("finding") || null,
      evidenceReference: evidenceId ? legalEvidenceRef(evidenceId) : null,
      nextAssessmentAt: nextAssessmentAt || null,
      capa: gap ? { actionDescription: v.get("action"), responsibleUserId: responsible?.id ?? null, responsibleSnapshot: responsible?.name ?? "", targetDate, priority } : null,
    }), () => setOpen(false))
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="secondary">Evaluar cumplimiento</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Evaluar {requirement.code}</DialogTitle>
            <DialogDescription>Una brecha crea una CAPA común en la misma transacción, con responsable y plazo.</DialogDescription>
          </DialogHeader>
          <Field label="Resultado"><Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="compliant">Cumple</SelectItem><SelectItem value="partial">Cumplimiento parcial</SelectItem><SelectItem value="noncompliant">No cumple</SelectItem></SelectContent></Select></Field>
          <EvidenceSelect documents={options.documents} value={evidenceId} onChange={setEvidenceId} required={!gap} />
          <Field label="Próxima evaluación"><DatePicker name="nextAssessmentAt" value={nextAssessmentAt} onChange={setNextAssessmentAt} /></Field>
          {gap && (
            <>
              <Field label="Hallazgo"><Textarea name="finding" required minLength={5} /></Field>
              <Field label="Acción CAPA"><Textarea name="action" required minLength={5} /></Field>
              <ResponsibleSelect responsibles={options.responsibles} value={responsibleId} onChange={setResponsibleId} />
              <Field label="Prioridad"><Select value={priority} onValueChange={setPriority}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="high">Alta</SelectItem><SelectItem value="critical">Crítica</SelectItem><SelectItem value="medium">Media</SelectItem></SelectContent></Select></Field>
              <Field label="Fecha objetivo"><DatePicker name="targetDate" value={targetDate} onChange={setTargetDate} /></Field>
            </>
          )}
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending || (!gap && !evidenceId) || (gap && (!responsible || !targetDate))}>Guardar evaluación</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
