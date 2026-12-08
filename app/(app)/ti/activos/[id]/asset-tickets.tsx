import Link from "next/link"
import { formatDateTime, cn } from "@/lib/utils"
import { MetaBadge } from "@/components/states/state-badge"
import { EmptyState } from "@/components/ui/empty-state"
import { IT_TICKET_STATUS_META, IT_TICKET_PRIORITY_META } from "@/lib/services/ti/constants"
import { cardSurface } from "@/components/ui/card"

interface TicketRow {
  id: string
  code: string
  subject: string
  status: string
  priority: string
  createdAt: string
  updatedAt: string
  requesterName: string | null
}

export function AssetTickets({ rows }: { rows: TicketRow[] }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        title="Sin tickets para este activo"
        description="Cuando un trabajador reporte un problema con este equipo, el ticket aparecerá acá."
        action={<Link href="/ti/tickets" className="text-sm font-semibold text-[var(--color-primary-ink)] hover:underline">Ir a la mesa de ayuda</Link>}
      />
    )
  }

  return (
    <div className="space-y-3">
      {rows.map((row) => (
        <Link
          key={row.id}
          href={`/ti/tickets/${row.id}`}
          className={cn(cardSurface("floating"), "block p-4 transition-colors hover:bg-[var(--color-surface-2)]")}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-semibold text-[var(--color-primary-ink)]">{row.code}</span>
              <MetaBadge meta={{ label: `${IT_TICKET_STATUS_META[row.status]?.label ?? row.status}`, variant: IT_TICKET_STATUS_META[row.status]?.variant ?? "default" }} />
            </div>
            <MetaBadge meta={{ label: `${IT_TICKET_PRIORITY_META[row.priority]?.label ?? row.priority}`, variant: IT_TICKET_PRIORITY_META[row.priority]?.variant ?? "default" }} />
          </div>
          <p className="mt-2 text-sm font-medium text-[var(--color-text)]">{row.subject}</p>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Creado {formatDateTime(row.createdAt)} · {row.requesterName ?? "Sistema"}
          </p>
        </Link>
      ))}
    </div>
  )
}
