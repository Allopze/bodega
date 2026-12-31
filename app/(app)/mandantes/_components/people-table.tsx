"use client"

import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { cardSurface } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { RowActions, type RowAction } from "@/components/ui/row-actions"
import { TableCell, TableRow } from "@/components/ui/table"
import { useOperation, type OperationResult } from "@/lib/hooks/use-operation"
import type { PortalPerson, PortalPersonStatus } from "@/lib/services/client-portal/access"
import { cn, formatDateTime } from "@/lib/utils"
import { resendInvitationAction, restoreAccessAction, revokeAccessAction } from "../actions"
import { InviteLink } from "./invite-link"

const COLUMNS: ColumnDef<PortalPerson>[] = [
  { key: "name", label: "Persona", sortable: true },
  { key: "jobTitle", label: "Cargo", sortable: true },
  { key: "lastVisitAt", label: "Última visita", sortable: true },
  { key: "actions", label: "", toggleable: false, width: "w-12" },
]

/** Sólo se marca a quien no puede entrar hoy (TB2). */
const STATUS: Record<PortalPersonStatus, { label: string; variant: "info" | "warning" | "outline" } | null> = {
  activa: null,
  invitada: { label: "Aún no crea su contraseña", variant: "info" },
  vencida: { label: "Su invitación venció", variant: "warning" },
  sin_acceso: { label: "Sin acceso", variant: "outline" },
}

const visitText = (person: PortalPerson) => (person.lastVisitAt ? formatDateTime(person.lastVisitAt) : "Nunca ha entrado")

function Identity({ person }: { person: PortalPerson }) {
  const status = STATUS[person.status]
  return (
    <>
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-[var(--color-text)]">{person.name}</span>
        {status && <MetaBadge meta={status} size="sm" />}
      </span>
      <span className="block text-xs break-all text-[var(--color-text-muted)]">{person.email}</span>
    </>
  )
}

export function PeopleTable({ people, canManage, clientName }: { people: PortalPerson[]; canManage: boolean; clientName: string }) {
  const [revoking, setRevoking] = React.useState<PortalPerson | null>(null)
  const [pendingLink, setPendingLink] = React.useState<{ name: string; url: string } | null>(null)
  const operation = useOperation({ feedback: "toast" })

  const invite = (person: PortalPerson, action: (userId: string) => Promise<OperationResult>) =>
    operation.run(() => action(person.userId), (result) => {
      if (typeof result.data?.inviteUrl === "string") setPendingLink({ name: person.name, url: result.data.inviteUrl })
    })
  const actions = (person: PortalPerson) => {
    const waiting = person.status === "invitada" || person.status === "vencida"
    const items: RowAction[] = [
      { label: "Reenviar invitación", hidden: !waiting, onSelect: () => invite(person, resendInvitationAction) },
      { label: "Devolver acceso", hidden: person.status !== "sin_acceso", onSelect: () => invite(person, restoreAccessAction) },
      { label: "Quitar acceso", tone: "danger", hidden: person.status === "sin_acceso", onSelect: () => setRevoking(person) },
    ]
    return canManage ? <RowActions label={person.name} actions={items.map((item) => ({ ...item, disabled: operation.pending }))} /> : null
  }

  return (
    <>
      <DataTable
        caption="Personas con acceso al portal"
        columns={COLUMNS}
        rows={people}
        searchKeys={["name", "email", "jobTitle"]}
        getRowKey={(person) => person.userId}
        explainEmptySearch
        emptyTitle={`Nadie de ${clientName} entra todavía`}
        emptyDescription={canManage ? "Invita a la primera persona con el botón de arriba." : "Pide a Jefatura que invite a su contacto."}
        renderRow={(person) => (
          <TableRow key={person.userId}>
            <TableCell><Identity person={person} /></TableCell>
            <TableCell className="text-[var(--color-text-muted)]">{person.jobTitle ?? "Sin cargo"}</TableCell>
            <TableCell nowrap className="text-[var(--color-text-muted)]">{visitText(person)}</TableCell>
            <TableCell>{actions(person)}</TableCell>
          </TableRow>
        )}
        renderMobileCard={(person) => (
          <div key={person.userId} className={cn(cardSurface(), "flex items-start justify-between gap-3 p-4")}>
            <div className="min-w-0 space-y-2">
              <div><Identity person={person} /></div>
              <p className="text-sm text-[var(--color-text-muted)]">{person.jobTitle ? `${person.jobTitle}. ` : ""}Última visita: {visitText(person).toLowerCase()}</p>
            </div>
            {actions(person)}
          </div>
        )}
      />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => { if (!open) setRevoking(null) }}
        title={`Quitar el acceso a ${revoking?.name ?? ""}`}
        description="Deja de entrar al portal de inmediato, aunque lo tenga abierto. Se lo puedes devolver después."
        confirmLabel="Quitar acceso"
        loading={operation.pending}
        onConfirm={() => operation.run(() => revokeAccessAction(revoking!.userId), () => setRevoking(null))}
      />
      <Dialog open={pendingLink !== null} onOpenChange={(open) => { if (!open) setPendingLink(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invitación de {pendingLink?.name}</DialogTitle>
            <DialogDescription>El enlace vence en 14 días.</DialogDescription>
          </DialogHeader>
          {pendingLink && <InviteLink url={pendingLink.url} />}
          <DialogFooter><Button onClick={() => setPendingLink(null)}>Listo</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
