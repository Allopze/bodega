"use client"

import {useEffect} from "react"
import { useFormAction } from "@/lib/hooks/use-form-action"
import Link from "next/link"
import { Trash, Calendar } from "@phosphor-icons/react"
import { DataTable } from "@/components/ui/data-table"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableRow, TableCell } from "@/components/ui/table"
import { toast } from "@/lib/toast"
import { formatDateTime } from "@/lib/utils"
import { INITIAL_STATE } from "@/lib/form-state"
import { notificationTypeLabel } from "@/components/admin/notification-labels"
import { cleanupReadNotificationsAction } from "./actions"
import * as React from "react"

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
  const [state, formAction] = useFormAction(cleanupReadNotificationsAction, { initialState: INITIAL_STATE })
  useEffect(() => {
    if (state.message) {
      (state.ok ? toast.success : toast.error).call(null, state.message)
    }
  }, [state])
  const dataRows = rows as (AdminNotificationView & Record<string, unknown>)[]

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm">
        <div className="flex items-center gap-2 text-[var(--color-text-muted)]">
          <Calendar size={14} />
          <span>
            Notificación leída más antigua:{" "}
            {oldestReadDate ? formatDateTime(oldestReadDate) : "—"}
          </span>
          <span>· Retención configurada: {retentionDays} días</span>
        </div>
        <form action={formAction}>
          <Button type="submit" variant="secondary" size="sm">
            <Trash size={14} />Purgar leídas antiguas ({retentionDays}d)
          </Button>
        </form>
      </div>
      <DataTable
        caption="Notificaciones de la plataforma"
        columns={COLUMNS}
        rows={dataRows}
        searchKeys={["title", "body", "userEmail", "type"]}
        pageSize={25}
        emptyTitle="Sin notificaciones"
        emptyDescription="El servicio no ha registrado notificaciones recientemente."
        renderMobileCard={(row) => {
          const r = row as AdminNotificationView
          return (
            <ResponsiveDataListCard
              title={r.entityHref ? <Link href={r.entityHref} className="underline-offset-2 hover:underline">{r.title}</Link> : r.title}
              description={r.body}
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
                        {r.title}
                      </Link>
                    ) : (
                      <span className="font-medium">{r.title}</span>
                    )}
                    {r.body && (
                      <span className="text-xs text-[var(--color-text-muted)]">{r.body}</span>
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
