"use client"

import * as React from "react"
import Link from "next/link"
import { Trash, Calendar } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { OptionSelect } from "@/components/ui/option-select"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableRow, TableCell } from "@/components/ui/table"
import { useOperation } from "@/lib/hooks/use-operation"
import { countOf, formatDateTime } from "@/lib/utils"
import { notificationTypeLabel } from "@/components/admin/notification-labels"
import { INITIAL_STATE } from "@/lib/form-state"
import { cleanupReadNotificationsAction } from "./actions"

export interface AdminNotificationView {
  id: string
  type: string
  title: string
  body: string
  isRead: boolean
  createdAt: string
  userEmail: string
  userName: string
  entityHref: string | null
}

/**
 * Los avisos de órdenes de trabajo se guardaron como «OT OT-0001»: el productor antepone «OT » a un
 * folio que ya trae «OT-». Se normaliza al mostrar; los registros ya guardados no se reescriben.
 */
export function tidyNotificationText(text: string): string {
  return text.replace(/\bOT\s+(OT-)/gi, "$1")
}

const READ_STATE_OPTIONS = [
  { value: "unread", label: "Sin leer" },
  { value: "read", label: "Leídas" },
]

const COLUMNS = [
  { key: "title", label: "Título", sortable: true },
  { key: "type", label: "Tipo", sortable: true, width: "w-32" },
  { key: "userEmail", label: "Usuario", sortable: true, width: "w-56" },
  { key: "isRead", label: "Estado", sortable: true, width: "w-28" },
  { key: "createdAt", label: "Fecha", sortable: true, width: "w-48" },
]

interface NotificationAdminListProps {
  rows: AdminNotificationView[]
  oldestReadDate: string | null
  retentionDays: number
}

export function NotificationAdminList({ rows, oldestReadDate, retentionDays }: NotificationAdminListProps) {
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  // Imperativo (botón + confirmación, sin `<form>`): `useOperation`, con el mensaje del servidor en un toast.
  const cleanup = useOperation({ feedback: "toast" })
  const [readState, setReadState] = React.useState("")
  const [type, setType] = React.useState("")
  const [user, setUser] = React.useState("")

  const typeOptions = React.useMemo(
    () => [...new Set(rows.map((r) => r.type))]
      .map((value) => ({ value, label: notificationTypeLabel(value) }))
      .sort((a, b) => a.label.localeCompare(b.label, "es")),
    [rows],
  )
  const userOptions = React.useMemo(() => {
    const byEmail = new Map<string, string>()
    for (const r of rows) if (r.userEmail) byEmail.set(r.userEmail, r.userName || r.userEmail)
    return [...byEmail].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "es"))
  }, [rows])

  const filtered = rows.filter((r) =>
    (!readState || (readState === "read") === r.isRead)
    && (!type || r.type === type)
    && (!user || r.userEmail === user))
  const filtersActive = Boolean(readState || type || user)
  const dataRows = filtered as (AdminNotificationView & Record<string, unknown>)[]

  function confirmCleanup() {
    cleanup.run(
      () => cleanupReadNotificationsAction(INITIAL_STATE, new FormData()),
      () => setConfirmOpen(false),
      () => setConfirmOpen(false),
    )
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[var(--color-text-muted)]">
          <Calendar size={14} aria-hidden />
          <span>
            Notificación leída más antigua:{" "}
            {oldestReadDate ? formatDateTime(oldestReadDate) : "—"}
          </span>
          <span>· Se conservan {countOf(retentionDays, "día")}</span>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={() => setConfirmOpen(true)}>
          <Trash size={14} />Eliminar leídas antiguas
        </Button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <OptionSelect aria-label="Filtrar por estado" emptyLabel="Todas, leídas y sin leer" options={READ_STATE_OPTIONS} value={readState} onValueChange={setReadState} className="w-52" />
        <OptionSelect aria-label="Filtrar por tipo" emptyLabel="Todos los tipos" options={typeOptions} value={type} onValueChange={setType} className="w-56" />
        <OptionSelect aria-label="Filtrar por usuario" emptyLabel="Todos los usuarios" options={userOptions} value={user} onValueChange={setUser} className="w-56" />
        {filtersActive && (
          <>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setReadState(""); setType(""); setUser("") }}>
              Limpiar filtros
            </Button>
            <span className="text-xs text-[var(--color-text-muted)]" role="status">
              {countOf(filtered.length, "notificación", "notificaciones")}
            </span>
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Eliminar notificaciones leídas antiguas"
        description={`Se eliminarán las notificaciones ya leídas con más de ${countOf(retentionDays, "día")}. Las que están sin leer no se tocan. Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar"
        cancelLabel="Cancelar"
        variant="destructive"
        loading={cleanup.pending}
        onConfirm={confirmCleanup}
      />
      <DataTable
        caption="Notificaciones de la plataforma"
        columns={COLUMNS}
        rows={dataRows}
        searchKeys={["title", "body", "userEmail", "type"]}
        pageSize={25}
        emptyTitle={filtersActive ? "Ninguna notificación coincide" : "Sin notificaciones"}
        emptyDescription={filtersActive ? "Cambia o limpia los filtros para ver más." : "La plataforma no ha registrado notificaciones recientemente."}
        renderMobileCard={(row) => {
          const r = row as AdminNotificationView
          return (
            <ResponsiveDataListCard
              title={r.entityHref ? <Link href={r.entityHref} className="underline-offset-2 hover:underline">{tidyNotificationText(r.title)}</Link> : tidyNotificationText(r.title)}
              description={tidyNotificationText(r.body)}
              status={r.isRead ? <MetaBadge meta={{ label: "Leída", variant: "success" }} /> : <MetaBadge meta={{ label: "Sin leer", variant: "warning" }} />}
            >
              <ResponsiveDataListField label="Tipo">{notificationTypeLabel(r.type)}</ResponsiveDataListField>
              <ResponsiveDataListField label="Usuario">
                {r.userName || r.userEmail}
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Correo" className="col-span-2">
                {r.userEmail}
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Fecha" className="col-span-2">
                {formatDateTime(r.createdAt)}
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        }}
        renderRow={(row) => {
          const r = row as AdminNotificationView
          return (
            <React.Fragment key={r.id}>
              <TableRow>
                <TableCell>
                  <div className="flex flex-col">
                    {r.entityHref ? (
                      <Link href={r.entityHref} className="font-medium underline-offset-2 hover:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]">
                        {tidyNotificationText(r.title)}
                      </Link>
                    ) : (
                      <span className="font-medium">{tidyNotificationText(r.title)}</span>
                    )}
                    {r.body && (
                      <span className="text-xs text-[var(--color-text-muted)]">{tidyNotificationText(r.body)}</span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-xs">{notificationTypeLabel(r.type)}</TableCell>
                <TableCell className="text-xs text-[var(--color-text-muted)]">
                  {r.userName && <span className="block">{r.userName}</span>}
                  <span>{r.userEmail}</span>
                </TableCell>
                <TableCell>
                  {r.isRead ? <MetaBadge meta={{ label: "Leída", variant: "success" }} /> : <MetaBadge meta={{ label: "Sin leer", variant: "warning" }} />}
                </TableCell>
                <TableCell className="text-xs text-[var(--color-text-muted)]">
                  {formatDateTime(r.createdAt)}
                </TableCell>
              </TableRow>
            </React.Fragment>
          )
        }}
      />
    </>
  )
}
