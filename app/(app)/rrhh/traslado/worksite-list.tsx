"use client"

/** Qué faena se puede abrir, qué le falta a las demás y cómo se vuelve atrás. */
import * as React from "react"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { RowActions } from "@/components/ui/row-actions"
import { TableCell, TableRow } from "@/components/ui/table"
import { useOperation } from "@/lib/hooks/use-operation"
import type { HrWorksiteView } from "@/lib/services/hr/worksites"
import { toast } from "@/lib/toast"
import { formatDate, pluralize } from "@/lib/utils"
import { openWorksiteAction, returnWorksiteAction } from "./actions"

type Row = HrWorksiteView & { id: string }

const COLUMNS: ColumnDef<Row>[] = [
  { key: "name", label: "Faena", sortable: true },
  { key: "people", label: "Personas", sortable: true },
  { key: "blockers", label: "Qué falta" },
  { key: "actions", label: "" },
]

const people = (total: number) => `${total} ${pluralize(total, "persona")}`
const accounts = ({ people: total, withAccount }: HrWorksiteView) => {
  if (total === 1) return withAccount === 1 ? "con cuenta" : "sin cuenta"
  return `${withAccount === 0 ? "ninguna" : withAccount === total ? "todas" : withAccount} con cuenta`
}
const list = (parts: Array<string | false>) => parts.filter(Boolean).join(", ")

/** `sends`: está encendido el aviso de qué anotar en Talana. */
export function WorksiteList({ worksites, sends }: { worksites: HrWorksiteView[]; sends: boolean }) {
  return (
    <DataTable
      caption="Faenas"
      columns={COLUMNS}
      rows={worksites.map((worksite): Row => ({ ...worksite, id: worksite.worksiteId }))}
      searchKeys={["name"]}
      pageSize={25}
      explainEmptySearch
      emptyTitle="Todavía no hay faenas con personas"
      emptyDescription="Aparecen cuando se aplica el primer traslado."
      renderRow={(worksite) => (
        <TableRow key={worksite.id}>
          <TableCell className="align-top"><Name worksite={worksite} /></TableCell>
          <TableCell className="align-top text-sm text-[var(--color-text-muted)]">{worksite.people}, {accounts(worksite)}</TableCell>
          <TableCell className="align-top"><Missing worksite={worksite} /></TableCell>
          <TableCell className="align-top text-right"><WorksiteActions worksite={worksite} sends={sends} /></TableCell>
        </TableRow>
      )}
      renderMobileCard={(worksite) => (
        <div className="space-y-2 rounded-[var(--radius-2xl)] bg-[var(--color-surface)] p-4 shadow-[var(--shadow-card)]">
          <div className="flex items-start justify-between gap-2">
            <Name worksite={worksite} />
            <div className="shrink-0"><WorksiteActions worksite={worksite} sends={sends} /></div>
          </div>
          <p className="text-sm text-[var(--color-text-muted)]">{people(worksite.people)}, {accounts(worksite)}</p>
          <Missing worksite={worksite} />
        </div>
      )}
    />
  )
}

function Name({ worksite }: { worksite: HrWorksiteView }) {
  return (
    <div>
      <p className="text-sm font-medium text-[var(--color-text)]">{worksite.name}</p>
      <p className="text-xs text-[var(--color-text-subtle)]">
        {worksite.source === "chome" ? `Abierta en Chome${worksite.openedAt ? ` desde el ${formatDate(worksite.openedAt)}` : ""}` : "Sus ausencias siguen en Talana"}
      </p>
    </div>
  )
}

function Missing({ worksite }: { worksite: HrWorksiteView }) {
  if (worksite.source === "chome") {
    const waiting = list([
      worksite.pendingRequests > 0 && `${worksite.pendingRequests} ${pluralize(worksite.pendingRequests, "solicitud")} por resolver`,
      worksite.unconfirmedOutbox > 0 && `${worksite.unconfirmedOutbox} sin confirmar en Talana`,
    ])
    return <p className="text-sm text-[var(--color-text-muted)]">{waiting || "Nada pendiente"}</p>
  }
  // No impide abrirla, pero conviene completarlo antes.
  const gaps = list([
    worksite.withoutManager > 0 && `${worksite.withoutManager} sin jefatura`,
    worksite.withoutBalance > 0 && `${worksite.withoutBalance} sin saldo de vacaciones`,
    worksite.withoutEmail > 0 && `${worksite.withoutEmail} sin correo personal`,
  ])
  return (
    <div className="space-y-0.5 text-sm">
      {worksite.blockers.map((blocker) => <p key={blocker} className="text-[var(--color-warning-ink)]">{blocker}</p>)}
      <p className="text-[var(--color-text-muted)]">{gaps ? `Conviene completar: ${gaps}.` : worksite.blockers.length === 0 && "Nada: se puede abrir."}</p>
      {worksite.cleanDays > 0 && (
        <p className="text-xs text-[var(--color-text-subtle)]">
          Lleva {worksite.cleanDays} {pluralize(worksite.cleanDays, "día")} {worksite.cleanDays === 1 ? "hábil" : "hábiles"} sin diferencias.
        </p>
      )}
    </div>
  )
}

function WorksiteActions({ worksite, sends }: { worksite: HrWorksiteView; sends: boolean }) {
  const [open, setOpen] = React.useState(false)
  const op = useOperation()
  const change = (next: boolean) => {
    if (!next) op.setMessage("")
    setOpen(next)
  }
  const done = (result: { message?: string }) => {
    toast.success(result.message ?? "Listo.")
    setOpen(false)
  }

  if (worksite.source === "chome") {
    const blocked = worksite.blockers.length > 0
    return (
      <>
        <RowActions label={worksite.name} actions={[{ label: "Devolver a Talana", onSelect: () => setOpen(true) }]} />
        <ConfirmDialog
          open={open}
          onOpenChange={change}
          title={`Devolver ${worksite.name} a Talana`}
          description={`${people(worksite.people)} ${worksite.people === 1 ? "deja" : "dejan"} de pedir en Chome: sus ausencias vuelven a registrarse en Talana.`}
          confirmLabel="Devolver a Talana"
          variant="warning"
          reasonLabel={blocked ? undefined : "Por qué vuelve a Talana"}
          confirmDisabled={blocked}
          loading={op.pending}
          error={op.message || undefined}
          onConfirm={(reason) => op.run(() => returnWorksiteAction({ worksiteId: worksite.worksiteId, reason }), done)}
        >
          {blocked ? (
            <Facts
              title="Todavía no se puede:"
              items={[
                ...worksite.blockers,
                ...(worksite.unconfirmedOutbox > 0 && !sends ? ["Para ver cuáles, elige «Avisar qué anotar en Talana» en «Configurar»."] : []),
              ]}
            />
          ) : (
            <Facts items={["Su saldo de vacaciones vuelve a ser el de Talana desde el próximo traslado.", "Lo que ya se aprobó en Chome se conserva."]} />
          )}
        </ConfirmDialog>
      </>
    )
  }

  if (worksite.blockers.length > 0) return null
  const withoutAccount = worksite.people - worksite.withAccount
  return (
    <>
      <Button type="button" variant="secondary" size="sm" aria-label={`Abrir faena ${worksite.name}`} onClick={() => setOpen(true)}>Abrir faena</Button>
      <ConfirmDialog
        open={open}
        onOpenChange={change}
        title={`Abrir ${worksite.name}`}
        description={`${people(worksite.people)} ${worksite.people === 1 ? "pasa" : "pasan"} a pedir sus vacaciones y permisos en Chome.`}
        confirmLabel="Abrir faena"
        loading={op.pending}
        error={op.message || undefined}
        onConfirm={() => op.run(() => openWorksiteAction(worksite.worksiteId), done)}
      >
        <Facts
          items={[
            "El saldo de vacaciones queda fijo con el último de Talana y desde ahí lo lleva Chome.",
            ...(sends ? ["Lo que se apruebe en Chome hay que anotarlo también en Talana."] : []),
            ...(withoutAccount > 0 ? [`${people(withoutAccount)} sin cuenta: para pedir, primero hay que invitarlas desde Personas.`] : []),
            ...(worksite.withoutManager > 0 ? [`${people(worksite.withoutManager)} sin jefatura: resuelve quien aprueba en la faena.`] : []),
            ...(worksite.withoutBalance > 0 ? [`${people(worksite.withoutBalance)} sin saldo en Talana: Chome lo cuenta desde su ingreso.`] : []),
          ]}
        />
      </ConfirmDialog>
    </>
  )
}

function Facts({ title, items }: { title?: string; items: string[] }) {
  return (
    <div className="px-1 pb-4 text-left text-sm text-[var(--color-text-muted)]">
      {title && <p className="font-medium text-[var(--color-text)]">{title}</p>}
      <ul className="list-disc space-y-1 pl-4">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  )
}
