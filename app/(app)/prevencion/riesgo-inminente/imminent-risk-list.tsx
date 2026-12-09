"use client"

import * as React from "react"
import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/ui/data-table"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import {
  IMMINENT_RISK_NOTICE_LABEL,
  IMMINENT_RISK_RESUME_MIN,
  IMMINENT_RISK_STATUS_LABEL,
  imminentRiskStatus,
  type ImminentRiskNoticeAudience,
} from "@/lib/prevention/imminent-risk"
import { formatDateTime, toLocalInputValue } from "@/lib/utils"
import { recordImminentRiskNoticeAction, resumeImminentRiskAction } from "./actions"

interface Row {
  id: string
  worksiteName: string
  hazard: string
  task: string | null
  location: string | null
  interruptedByName: string
  interruptedAt: string
  committeeNotifiedAt: string | null
  mandanteNotifiedAt: string | null
  resumedAt: string | null
  resumedByName: string | null
  resumeAuthorization: string | null
  capaCode: string | null
  hasCommitteeSuggestion: boolean
  hasEquipmentHold: boolean
}

interface Props {
  rows: Row[]
  canResume: boolean
  canNotice: boolean
  canDeclare: boolean
}

const COLUMNS = [
  { key: "status", label: "Estado" },
  { key: "hazard", label: "Peligro y faena" },
  { key: "interruptedAt", label: "Interrupción" },
  { key: "notices", label: "Avisos" },
  { key: "actions", label: "Acción" },
]

function statusBadge(row: Row) {
  const status = imminentRiskStatus(row)
  return <MetaBadge meta={{ label: IMMINENT_RISK_STATUS_LABEL[status], variant: status === "abierto" ? "danger" : "success" }} />
}

export function ImminentRiskList({ rows, canResume, canNotice, canDeclare }: Props) {
  return (
    <DataTable
      caption="Riesgos graves e inminentes declarados"
      columns={COLUMNS}
      rows={rows}
      searchKeys={["hazard", "worksiteName", "location", "task", "interruptedByName"]}
      emptyTitle={rows.length === 0 ? "Aún no hay riesgos graves e inminentes declarados" : "Ninguno coincide con la búsqueda"}
      emptyDescription={rows.length === 0
        ? "Quien detecta un riesgo grave e inminente interrumpe la labor y lo declara desde el teléfono; queda el registro, la revisión de la MIPER, una acción correctiva y el aviso al CPHS."
        : "Ajusta el texto del buscador superior."}
      emptyAction={canDeclare ? (
        <Button asChild variant="destructive"><Link href="/prevencion/riesgo-inminente/declarar">Declarar riesgo grave e inminente</Link></Button>
      ) : undefined}
      renderMobileCard={(row) => (
        <ResponsiveDataListCard
          title={row.hazard}
          description={row.worksiteName}
          status={statusBadge(row)}
          actions={<RowActions row={row} canResume={canResume} canNotice={canNotice} />}
        >
          <ResponsiveDataListField label="Interrumpió">{row.interruptedByName}</ResponsiveDataListField>
          <ResponsiveDataListField label="Hora">{formatDateTime(row.interruptedAt)}</ResponsiveDataListField>
          {(row.task || row.location) && (
            <ResponsiveDataListField label="Labor y lugar" className="col-span-2">{[row.task, row.location].filter(Boolean).join(" · ")}</ResponsiveDataListField>
          )}
          <ResponsiveDataListField label="CPHS">{row.committeeNotifiedAt ? formatDateTime(row.committeeNotifiedAt) : "Sin avisar"}</ResponsiveDataListField>
          <ResponsiveDataListField label="Mandante">{row.mandanteNotifiedAt ? formatDateTime(row.mandanteNotifiedAt) : "Sin avisar"}</ResponsiveDataListField>
          {row.resumedAt && (
            <ResponsiveDataListField label="Reanudada" className="col-span-2">
              {formatDateTime(row.resumedAt)}{row.resumedByName ? ` · ${row.resumedByName}` : ""}
            </ResponsiveDataListField>
          )}
        </ResponsiveDataListCard>
      )}
      renderRow={(row) => (
        <TableRow key={row.id}>
          <TableCell>{statusBadge(row)}</TableCell>
          <TableCell className="max-w-md">
            <span className="block text-sm font-medium">{row.hazard}</span>
            <span className="block text-xs text-[var(--color-text-subtle)]">
              {[row.worksiteName, row.task, row.location].filter(Boolean).join(" · ")}
            </span>
            <span className="mt-1 block text-xs text-[var(--color-text-subtle)]">
              {row.capaCode ? `Acción correctiva ${row.capaCode}` : "Sin acción correctiva"}
              {row.hasEquipmentHold ? " · Equipo en «No operar»" : ""}
              {row.hasCommitteeSuggestion ? " · Reunión del CPHS sugerida" : ""}
            </span>
            {row.resumedAt && (
              <span className="mt-1 block text-xs text-[var(--color-text-muted)]">
                Reanudada el {formatDateTime(row.resumedAt)}{row.resumedByName ? ` por ${row.resumedByName}` : ""}: {row.resumeAuthorization}
              </span>
            )}
          </TableCell>
          <TableCell className="text-sm tabular-nums">
            {formatDateTime(row.interruptedAt)}
            <span className="block text-xs text-[var(--color-text-subtle)]">{row.interruptedByName}</span>
          </TableCell>
          <TableCell className="text-xs">
            <span className="block">CPHS: {row.committeeNotifiedAt ? formatDateTime(row.committeeNotifiedAt) : "sin avisar"}</span>
            <span className="block">Mandante: {row.mandanteNotifiedAt ? formatDateTime(row.mandanteNotifiedAt) : "sin avisar"}</span>
          </TableCell>
          <TableCell className="text-right">
            <RowActions row={row} canResume={canResume} canNotice={canNotice} />
          </TableCell>
        </TableRow>
      )}
    />
  )
}

function RowActions({ row, canResume, canNotice }: { row: Row; canResume: boolean; canNotice: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {canNotice && !row.committeeNotifiedAt && <NoticeDialog eventId={row.id} audience="committee" interruptedAt={row.interruptedAt} />}
      {canNotice && !row.mandanteNotifiedAt && <NoticeDialog eventId={row.id} audience="mandante" interruptedAt={row.interruptedAt} />}
      {canResume && !row.resumedAt && <ResumeDialog eventId={row.id} interruptedAt={row.interruptedAt} />}
    </div>
  )
}

function NoticeDialog({ eventId, audience, interruptedAt }: { eventId: string; audience: ImminentRiskNoticeAudience; interruptedAt: string }) {
  const [open, setOpen] = React.useState(false)
  const [at, setAt] = React.useState("")
  const operation = useOperation()
  const who = IMMINENT_RISK_NOTICE_LABEL[audience]
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!at) { operation.setMessage("Indica la hora del aviso.", "error"); return }
    operation.run(
      () => recordImminentRiskNoticeAction({ eventId, audience, at: new Date(at).toISOString() }),
      () => setOpen(false),
    )
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) { setAt(toLocalInputValue(new Date())); operation.setMessage("") } setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm" variant="secondary">Registrar aviso al {who}</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Registrar aviso {audience === "committee" ? "al CPHS" : "al mandante"}</DialogTitle>
            <DialogDescription>Deja la hora en que se avisó. Queda en el registro del riesgo.</DialogDescription>
          </DialogHeader>
          <Field label="Hora del aviso" required error={operation.fieldError("at")}>
            <DateTimePicker value={at} min={toLocalInputValue(new Date(interruptedAt))} max={toLocalInputValue(new Date())} onChange={setAt} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Registrar</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function ResumeDialog({ eventId, interruptedAt }: { eventId: string; interruptedAt: string }) {
  const [open, setOpen] = React.useState(false)
  const [authorization, setAuthorization] = React.useState("")
  const [at, setAt] = React.useState("")
  const operation = useOperation()
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!at) { operation.setMessage("Indica la hora de la reanudación.", "error"); return }
    operation.run(
      () => resumeImminentRiskAction({ eventId, authorization, resumedAt: new Date(at).toISOString() }),
      () => setOpen(false),
    )
  }
  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) { setAt(toLocalInputValue(new Date())); setAuthorization(""); operation.setMessage("") } setOpen(value) }}>
      <DialogTrigger asChild><Button size="sm">Reanudar</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Reanudar la labor</DialogTitle>
            <DialogDescription>
              Decide quien autoriza y deja escrito el control que lo permite. Reanudar no libera un equipo en «No operar»:
              eso lo hace Inspecciones con su firma.
            </DialogDescription>
          </DialogHeader>
          <Field label="Control o verificación que permite reanudar" required hint={`Mínimo ${IMMINENT_RISK_RESUME_MIN} caracteres.`} error={operation.fieldError("authorization")}>
            <Textarea value={authorization} onChange={(event) => setAuthorization(event.target.value)} rows={3} maxLength={2000} />
          </Field>
          <Field label="Hora de la reanudación" required error={operation.fieldError("resumedAt")}>
            <DateTimePicker value={at} min={toLocalInputValue(new Date(interruptedAt))} max={toLocalInputValue(new Date())} onChange={setAt} />
          </Field>
          <OperationMessage operation={operation} />
          <DialogFooter><Button type="submit" disabled={operation.pending}>Autorizar reanudación</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
