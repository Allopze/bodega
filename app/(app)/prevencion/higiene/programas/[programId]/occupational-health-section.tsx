"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { OperationMessage } from "@/components/prevention/operation-message"
import { EvidenceField } from "@/components/prevention/evidence-field"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { DatePicker } from "@/components/ui/date-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  ADMIN_ORG_REQUEST_KINDS,
  ADMIN_ORG_REQUEST_KIND_LABELS,
  ADMIN_ORG_REQUEST_STATUS_LABELS,
  TRANSFER_PRIVACY_NOTICE,
  type AdminOrgRequestKind,
} from "@/lib/prevention/occupational-health"
import { formatDate } from "@/lib/utils"
import {
  createAdminOrgRequestAction,
  recordPositionTransferAction,
  respondAdminOrgRequestAction,
} from "../../actions"

export interface RequestItem {
  id: string
  kind: string
  requestedOn: string
  folio: string | null
  status: string
  response: string | null
  respondedOn: string | null
  evidencePath: string | null
  subject: string
}

export interface TransferItem {
  id: string
  /** Nulos para quien no gestiona la salud: la persona y el motivo son reservados. */
  workerName: string | null
  fromPositionLabel: string
  toPositionLabel: string
  transferredOn: string
  reason: string | null
}

interface Option { id: string; name: string }

function statusVariant(status: string): "success" | "warning" | "outline" {
  if (status === "respondida" || status === "cerrada") return "success"
  return status === "enviada" ? "warning" : "outline"
}

function evidenceHref(path: string) {
  return `/api/prevencion/salud/evidence/${encodeURIComponent(path.split("/").pop() ?? "")}`
}

/**
 * Vigilancia de la salud del programa (RIE-19): solicitudes al organismo
 * administrador con su respuesta (arts. 67 y 70 DS 44) y traslados de puesto
 * por enfermedad profesional (art. 69). No guarda diagnósticos.
 */
export function OccupationalHealthSection({ requests, transfers, groups, workers, positions, canManage }: {
  requests: RequestItem[]
  transfers: TransferItem[]
  groups: Option[]
  workers: Option[]
  positions: Option[]
  canManage: boolean
}) {
  const [responding, setResponding] = React.useState<RequestItem | null>(null)
  const [creating, setCreating] = React.useState(false)
  const [transferring, setTransferring] = React.useState(false)

  return (
    <div className="space-y-6">
      <section className="space-y-3" aria-labelledby="oal-requests-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="oal-requests-heading" className="text-sm font-semibold">Solicitudes al organismo administrador</h2>
            <p className="text-xs text-[var(--color-text-subtle)]">
              La empresa solicita la incorporación de los puestos expuestos a la vigilancia (art. 67 DS 44). Las prescripciones que responda el organismo son obligatorias (art. 70).
            </p>
          </div>
          {canManage && <Button type="button" size="sm" className="min-h-11 sm:min-h-0" onClick={() => setCreating(true)}>Registrar solicitud</Button>}
        </div>
        {requests.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Todavía no hay solicitudes registradas para esta faena.</p>
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {requests.map((item) => (
                <ResponsiveDataListCard
                  key={item.id}
                  title={ADMIN_ORG_REQUEST_KIND_LABELS[item.kind as AdminOrgRequestKind] ?? item.kind}
                  description={item.subject}
                  status={<MetaBadge meta={{ label: ADMIN_ORG_REQUEST_STATUS_LABELS[item.status] ?? item.status, variant: statusVariant(item.status) }} />}
                  actions={canManage && item.status !== "cerrada"
                    ? <Button type="button" size="sm" variant="secondary" className="min-h-11" onClick={() => setResponding(item)}>Registrar respuesta</Button>
                    : undefined}
                >
                  <ResponsiveDataListField label="Fecha">{formatDate(item.requestedOn)}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Folio">{item.folio ?? "—"}</ResponsiveDataListField>
                  {item.response && <ResponsiveDataListField label="Respuesta" className="col-span-2">{item.response}</ResponsiveDataListField>}
                </ResponsiveDataListCard>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Solicitud</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Folio</TableHead>
                    <TableHead>Estado</TableHead>
                    <TableHead>Respuesta</TableHead>
                    {canManage && <TableHead className="text-right">Acción</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requests.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-sm">
                        {ADMIN_ORG_REQUEST_KIND_LABELS[item.kind as AdminOrgRequestKind] ?? item.kind}
                        <span className="block text-xs text-[var(--color-text-subtle)]">{item.subject}</span>
                      </TableCell>
                      <TableCell className="text-sm tabular-nums">{formatDate(item.requestedOn)}</TableCell>
                      <TableCell className="text-sm">{item.folio ?? "—"}</TableCell>
                      <TableCell><MetaBadge meta={{ label: ADMIN_ORG_REQUEST_STATUS_LABELS[item.status] ?? item.status, variant: statusVariant(item.status) }} /></TableCell>
                      <TableCell className="max-w-sm text-sm">
                        {item.response ?? "—"}
                        {item.respondedOn && <span className="block text-xs text-[var(--color-text-subtle)]">{formatDate(item.respondedOn)}</span>}
                        {item.evidencePath && <a className="text-xs underline" href={evidenceHref(item.evidencePath)} target="_blank" rel="noreferrer">Ver respaldo</a>}
                      </TableCell>
                      {canManage && (
                        <TableCell className="text-right">
                          {item.status !== "cerrada" && <Button type="button" size="sm" variant="secondary" onClick={() => setResponding(item)}>Registrar respuesta</Button>}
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

      <section className="space-y-3" aria-labelledby="oal-transfers-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="oal-transfers-heading" className="text-sm font-semibold">Traslados de puesto por enfermedad profesional</h2>
            <p className="text-xs text-[var(--color-text-subtle)]">
              La persona se traslada sin merma de su remuneración (art. 69 DS 44). Aquí queda constancia del traslado; la remuneración la verifica quien administra el personal.
            </p>
          </div>
          {canManage && workers.length > 0 && <Button type="button" size="sm" variant="secondary" className="min-h-11 sm:min-h-0" onClick={() => setTransferring(true)}>Registrar traslado</Button>}
        </div>
        {transfers.length === 0 ? (
          <p className="rounded-lg border border-[var(--color-border)] p-4 text-sm text-[var(--color-text-subtle)]">Sin traslados registrados.</p>
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {transfers.map((item) => (
                <ResponsiveDataListCard key={item.id} title={item.workerName ?? "Persona reservada"} description={formatDate(item.transferredOn)}>
                  <ResponsiveDataListField label="Desde">{item.fromPositionLabel}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Hacia">{item.toPositionLabel}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Motivo" className="col-span-2">{item.reason ?? "Reservado"}</ResponsiveDataListField>
                </ResponsiveDataListCard>
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-lg border border-[var(--color-border)] md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Persona</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Desde</TableHead>
                    <TableHead>Hacia</TableHead>
                    <TableHead>Motivo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {transfers.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-sm">{item.workerName ?? "Reservado"}</TableCell>
                      <TableCell className="text-sm tabular-nums">{formatDate(item.transferredOn)}</TableCell>
                      <TableCell className="text-sm">{item.fromPositionLabel}</TableCell>
                      <TableCell className="text-sm">{item.toPositionLabel}</TableCell>
                      <TableCell className="max-w-sm text-sm">{item.reason ?? "Reservado"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </section>

      <RequestDialog open={creating} onClose={() => setCreating(false)} groups={groups} workers={workers} />
      <ResponseDialog target={responding} onClose={() => setResponding(null)} />
      <TransferDialog open={transferring} onClose={() => setTransferring(false)} workers={workers} positions={positions} requests={requests} />
    </div>
  )
}

/* ── Nueva solicitud ──────────────────────────────────────────────────────── */

function RequestDialog({ open, onClose, groups, workers }: { open: boolean; onClose: () => void; groups: Option[]; workers: Option[] }) {
  const router = useRouter()
  const operation = useOperation()
  const [kind, setKind] = React.useState<AdminOrgRequestKind>("ingreso_vigilancia")
  const [subject, setSubject] = React.useState("")
  const [evidencePath, setEvidencePath] = React.useState("")
  React.useEffect(() => {
    if (open) { setKind("ingreso_vigilancia"); setSubject(groups[0] ? `g:${groups[0].id}` : workers[0] ? `w:${workers[0].id}` : ""); setEvidencePath("") }
  }, [open, groups, workers])

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const folio = String(form.get("folio") ?? "").trim()
    operation.run(() => createAdminOrgRequestAction({
      kind,
      exposureGroupId: subject.startsWith("g:") ? subject.slice(2) : null,
      workerId: subject.startsWith("w:") ? subject.slice(2) : null,
      requestedOn: form.get("requestedOn"),
      folio: folio || null,
      evidencePath: evidencePath || null,
    }), () => { onClose(); router.refresh() })
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Solicitud al organismo administrador</DialogTitle>
            <DialogDescription>Registra qué se pidió y cuándo; la respuesta se anota después.</DialogDescription>
          </DialogHeader>
          <Field label="Qué se solicita">
            <Select value={kind} onValueChange={(value) => setKind(value as AdminOrgRequestKind)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{ADMIN_ORG_REQUEST_KINDS.map((value) => <SelectItem key={value} value={value}>{ADMIN_ORG_REQUEST_KIND_LABELS[value]}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Grupo o persona" error={operation.fieldError("exposureGroupId") ?? operation.fieldError("workerId")}>
            <Select value={subject} onValueChange={setSubject}>
              <SelectTrigger><SelectValue placeholder="Elegir" /></SelectTrigger>
              <SelectContent>
                {groups.map((item) => <SelectItem key={`g:${item.id}`} value={`g:${item.id}`}>Grupo · {item.name}</SelectItem>)}
                {workers.map((item) => <SelectItem key={`w:${item.id}`} value={`w:${item.id}`}>Persona · {item.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Fecha de la solicitud" required error={operation.fieldError("requestedOn")}><DatePicker name="requestedOn" /></Field>
            <Field label="Folio" hint="Opcional." error={operation.fieldError("folio")}><Input name="folio" maxLength={80} /></Field>
          </div>
          <EvidenceField label="Respaldo" helper="PDF o imagen de la solicitud." uploadUrl="/api/prevencion/salud/evidence" value={evidencePath} onChange={setEvidencePath} />
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending || !subject}>Registrar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Respuesta ────────────────────────────────────────────────────────────── */

export function ResponseDialog({ target, onClose }: { target: RequestItem | null; onClose: () => void }) {
  const router = useRouter()
  const operation = useOperation()
  const [status, setStatus] = React.useState("respondida")
  const [evidencePath, setEvidencePath] = React.useState("")
  React.useEffect(() => {
    if (target) { setStatus(target.status === "enviada" ? "en_curso" : "respondida"); setEvidencePath("") }
  }, [target])
  const closing = status === "respondida" || status === "cerrada"

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!target) return
    const form = new FormData(event.currentTarget)
    const response = String(form.get("response") ?? "").trim()
    const respondedOn = String(form.get("respondedOn") ?? "").trim()
    operation.run(() => respondAdminOrgRequestAction({
      requestId: target.id,
      status,
      response: response || null,
      respondedOn: respondedOn || null,
      evidencePath: evidencePath || null,
    }), () => { onClose(); router.refresh() })
  }

  return (
    <Dialog open={target !== null} onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Respuesta del organismo administrador</DialogTitle>
            <DialogDescription>Sus prescripciones son obligatorias para la empresa (art. 70 DS 44).</DialogDescription>
          </DialogHeader>
          <Field label="Estado">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {["en_curso", "respondida", "cerrada"].map((value) => <SelectItem key={value} value={value}>{ADMIN_ORG_REQUEST_STATUS_LABELS[value]}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Fecha de la respuesta" required={closing} error={operation.fieldError("respondedOn")}><DatePicker name="respondedOn" /></Field>
          <Field label="Respuesta y prescripciones" hint="Sin diagnósticos: sólo qué respondió y qué prescribió." required={closing} error={operation.fieldError("response")}>
            <Textarea name="response" rows={4} maxLength={4000} required={closing} />
          </Field>
          <EvidenceField label="Respaldo" helper="PDF o imagen de la respuesta." uploadUrl="/api/prevencion/salud/evidence" value={evidencePath} onChange={setEvidencePath} />
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending}>Guardar respuesta</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ── Traslado de puesto ───────────────────────────────────────────────────── */

function TransferDialog({ open, onClose, workers, positions, requests }: {
  open: boolean
  onClose: () => void
  workers: Option[]
  positions: Option[]
  requests: RequestItem[]
}) {
  const router = useRouter()
  const operation = useOperation()
  const [workerId, setWorkerId] = React.useState("")
  const [positionId, setPositionId] = React.useState("")
  const [requestId, setRequestId] = React.useState("none")
  React.useEffect(() => {
    if (open) { setWorkerId(workers[0]?.id ?? ""); setPositionId(""); setRequestId("none") }
  }, [open, workers])

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    operation.run(() => recordPositionTransferAction({
      workerId,
      toPositionId: positionId,
      transferredOn: form.get("transferredOn"),
      reason: form.get("reason"),
      adminOrgRequestId: requestId === "none" ? null : requestId,
    }), () => { onClose(); router.refresh() })
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!value) onClose() }}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Traslado de puesto</DialogTitle>
            <DialogDescription>Art. 69 DS 44: traslado por enfermedad profesional, sin merma de remuneración. Este registro no cambia la ficha de la persona.</DialogDescription>
          </DialogHeader>
          <Field label="Persona" error={operation.fieldError("workerId")}>
            <Select value={workerId} onValueChange={setWorkerId}>
              <SelectTrigger><SelectValue placeholder="Elegir" /></SelectTrigger>
              <SelectContent>{workers.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Puesto de destino" error={operation.fieldError("toPositionId")}>
            <Select value={positionId} onValueChange={setPositionId}>
              <SelectTrigger><SelectValue placeholder="Elegir" /></SelectTrigger>
              <SelectContent>{positions.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Fecha del traslado" required error={operation.fieldError("transferredOn")}><DatePicker name="transferredOn" /></Field>
          <Field label="Motivo" hint={TRANSFER_PRIVACY_NOTICE} error={operation.fieldError("reason")}>
            <Textarea name="reason" rows={3} required minLength={10} maxLength={2000} />
          </Field>
          {requests.length > 0 && (
            <Field label="Solicitud al organismo administrador" hint="Opcional.">
              <Select value={requestId} onValueChange={setRequestId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sin solicitud asociada</SelectItem>
                  {requests.map((item) => <SelectItem key={item.id} value={item.id}>{ADMIN_ORG_REQUEST_KIND_LABELS[item.kind as AdminOrgRequestKind] ?? item.kind} · {formatDate(item.requestedOn)}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          )}
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" className="min-h-11 sm:min-h-0" disabled={operation.pending || !workerId || !positionId}>Registrar traslado</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
