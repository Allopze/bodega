"use client"

import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { cardSurface } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { ListingToolbar } from "@/components/ui/listing-toolbar"
import { ListingViews } from "@/components/ui/listing-views"
import { RowActions, type RowAction } from "@/components/ui/row-actions"
import { TableCell, TableRow } from "@/components/ui/table"
import { useOperation } from "@/lib/hooks/use-operation"
import { useUrlFilters } from "@/lib/hooks/use-url-filters"
import type { PortalPerson, PortalPersonStatus } from "@/lib/services/client-portal/access"
import { cn, formatDateTime } from "@/lib/utils"
import { restoreAccessAction, revokeAccessAction } from "../actions"
import { useInvitation } from "./use-invitation"
import { useRowFocus } from "./use-row-focus"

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

interface PeopleTableProps {
  people: PortalPerson[]
  canManage: boolean
  /** Arriba está el botón «Invitar al portal». */
  canInvite: boolean
  /** Con el portal cerrado no se da acceso a nadie, pero sí se puede quitar. */
  portalOpen: boolean
  clientName: string
}

/** Tres filas no necesitan filtro: «Requiere tu atención» (TB5) aparece sólo si hay algo que atender. */
export function PeopleTable({ people, canManage, canInvite, portalOpen, clientName }: PeopleTableProps) {
  const { searchParams } = useUrlFilters()
  const [revoking, setRevoking] = React.useState<PortalPerson | null>(null)
  const { root, remember, recover } = useRowFocus(people)
  const { invite, sendingTo, linkDialog } = useInvitation(recover)
  const revoke = useOperation({ feedback: "toast" })
  const busy = revoke.pending || sendingTo !== null

  const menu = (person: PortalPerson) => {
    const items: RowAction[] = [
      { label: "Reenviar invitación", hidden: !portalOpen || person.status !== "invitada", onSelect: () => invite(person) },
      { label: "Devolver acceso", hidden: !portalOpen || person.status !== "sin_acceso", onSelect: () => invite(person, restoreAccessAction) },
      { label: "Quitar acceso", tone: "danger", hidden: person.status === "sin_acceso", onSelect: () => setRevoking(person) },
    ]
    return canManage ? <RowActions label={person.name} actions={items.map((item) => ({ ...item, disabled: busy }))} /> : null
  }
  /** Lo que resuelve una invitación vencida va a la vista; lo demás, en el menú. */
  const needsResend = (person: PortalPerson) => canManage && portalOpen && person.status === "vencida"
  const resend = (person: PortalPerson) => needsResend(person) && (
    <Button
      variant="secondary" size="sm" loading={sendingTo === person.userId} disabled={busy} aria-label={`Reenviar invitación: ${person.name}`}
      onClick={(event) => { remember(event.currentTarget, `[aria-label="Acciones de ${CSS.escape(person.name)}"]`); invite(person) }}
    >
      Reenviar invitación
    </Button>
  )

  const pending = people.filter(needsResend)
  const onlyPending = pending.length > 0 && searchParams.get("atencion") === "1"

  return (
    <div ref={root}>
      <DataTable
        toolbar={pending.length > 0 && (
          <ListingToolbar
            views={
              <ListingViews
                ariaLabel="Ver personas"
                historyMode="replace"
                views={[
                  { key: "todas", label: "Todas", count: people.length, active: !onlyPending, params: { atencion: null } },
                  { key: "atencion", label: "Requiere tu atención", count: pending.length, active: onlyPending, params: { atencion: "1" } },
                ]}
              />
            }
          />
        )}
        caption="Personas del mandante"
        columns={COLUMNS}
        rows={onlyPending ? pending : people}
        searchKeys={["name", "email", "jobTitle"]}
        getRowKey={(person) => person.userId}
        explainEmptySearch
        emptyTitle={`Nadie de ${clientName} tiene acceso todavía`}
        emptyDescription={canInvite ? "Invita a la primera persona con el botón de arriba."
          : canManage ? "Para invitar, el mandante necesita un contrato vigente y su portal abierto." : "Pide a la jefatura que invite a su contacto."}
        renderRow={(person) => (
          <TableRow key={person.userId}>
            <TableCell><Identity person={person} /></TableCell>
            <TableCell className="text-[var(--color-text-muted)]">{person.jobTitle ?? "Sin cargo"}</TableCell>
            <TableCell nowrap className="text-[var(--color-text-muted)]">{visitText(person)}</TableCell>
            <TableCell><div className="flex items-center justify-end gap-1">{resend(person)}{menu(person)}</div></TableCell>
          </TableRow>
        )}
        renderMobileCard={(person) => (
          <div key={person.userId} className={cn(cardSurface(), "flex items-start justify-between gap-3 p-4")}>
            <div className="min-w-0 space-y-2">
              <div><Identity person={person} /></div>
              <p className="text-sm text-[var(--color-text-muted)]">{person.jobTitle ? `${person.jobTitle}. ` : ""}Última visita: {visitText(person).toLowerCase()}</p>
              {resend(person)}
            </div>
            {menu(person)}
          </div>
        )}
      />
      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(open) => { if (!open) setRevoking(null) }}
        title={`Quitar el acceso a ${revoking?.name ?? ""}`}
        description="Deja de entrar al portal de inmediato, aunque lo tenga abierto. Se lo puedes devolver después."
        confirmLabel="Quitar acceso"
        loading={revoke.pending}
        onConfirm={() => revoke.run(() => revokeAccessAction(revoking!.userId), () => setRevoking(null))}
      />
      {linkDialog}
    </div>
  )
}
