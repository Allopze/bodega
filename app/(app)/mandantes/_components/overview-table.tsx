"use client"

import Link from "next/link"
import { cardSurface } from "@/components/ui/card"
import { DataTable, type ColumnDef } from "@/components/ui/data-table"
import { TableCell, TableRow } from "@/components/ui/table"
import type { ClientOverview } from "@/lib/services/client-portal/overview"
import { cn, countOf, formatDate } from "@/lib/utils"

const COLUMNS: ColumnDef<ClientOverview>[] = [
  { key: "name", label: "Mandante", sortable: true },
  { key: "contracts", label: "Contratos vigentes" },
  { key: "equipment", label: "Equipos que ve", sortable: true, sortValue: (row) => row.equipment.todos },
  { key: "people", label: "Personas con acceso", sortable: true },
  { key: "reports", label: "Informes publicados", sortable: true, numeric: true },
]

const CLOSED_NOTE = "Portal cerrado: inactivo en Facturación"

/** Lo que el mandante está viendo y conviene saber antes que él. */
function equipmentNotes({ equipment }: ClientOverview): string | null {
  const notes = [
    equipment.taller > 0 ? `${equipment.taller} en taller` : null,
    equipment.documentos > 0 ? `${equipment.documentos} con documentos vencidos` : null,
    equipment.preventiva > 0 ? `${equipment.preventiva} con la preventiva vencida` : null,
  ].filter(Boolean)
  return notes.length > 0 ? notes.join(", ") : null
}

function accessNote({ people, lastVisitAt }: ClientOverview): string {
  if (people === 0) return "Nadie invitado"
  return lastVisitAt ? `Última visita el ${formatDate(lastVisitAt)}` : "Aún no entran"
}

function Contracts({ contracts }: ClientOverview) {
  if (contracts.length === 0) return <p className="text-sm text-[var(--color-text-subtle)]">Sin contrato vigente</p>
  return (
    <ul className="space-y-0.5 text-sm text-[var(--color-text)]">
      {contracts.map((contract) => <li key={contract.id}>{[contract.worksiteName, contract.name].filter(Boolean).join(" · ")}</li>)}
    </ul>
  )
}

export function OverviewTable({ clients, emptyAction }: { clients: ClientOverview[]; emptyAction?: React.ReactNode }) {
  return (
    <DataTable
      caption="Mandantes"
      columns={COLUMNS}
      rows={clients}
      searchKeys={["name", "rut"]}
      emptyTitle="Todavía no hay mandantes con contratos"
      emptyDescription="Cada mandante ve los equipos asignados a sus contratos. Crea los contratos en la ficha de cada faena."
      emptyAction={emptyAction}
      explainEmptySearch
      renderRow={(client) => (
        <TableRow key={client.id}>
          <TableCell>
            <Link href={`/mandantes/${client.id}`} className="text-sm font-medium text-[var(--color-text)] hover:underline">{client.name}</Link>
            <p className="font-mono text-xs text-[var(--color-text-subtle)]">{client.rut}</p>
            {!client.isActive && <p className="text-xs text-[var(--color-warning-ink)]">{CLOSED_NOTE}</p>}
          </TableCell>
          <TableCell><Contracts {...client} /></TableCell>
          <TableCell>
            <p className="text-sm tabular-nums text-[var(--color-text)]">{client.equipment.todos}</p>
            {equipmentNotes(client) && <p className="text-xs text-[var(--color-warning-ink)]">{equipmentNotes(client)}</p>}
          </TableCell>
          <TableCell>
            <p className="text-sm tabular-nums text-[var(--color-text)]">{client.people}</p>
            <p className="text-xs text-[var(--color-text-muted)]">{accessNote(client)}</p>
          </TableCell>
          <TableCell className="text-right text-sm tabular-nums text-[var(--color-text)]">{client.reports}</TableCell>
        </TableRow>
      )}
      renderMobileCard={(client) => (
        <div key={client.id} className={cn(cardSurface(), "relative space-y-2 p-4")}>
          <Link href={`/mandantes/${client.id}`} className="font-medium text-[var(--color-text)] after:absolute after:inset-0">{client.name}</Link>
          <p className="text-sm text-[var(--color-text)]">{countOf(client.equipment.todos, "equipo")}{equipmentNotes(client) ? `: ${equipmentNotes(client)}` : ""}</p>
          <p className="text-sm text-[var(--color-text-muted)]">{countOf(client.people, "persona")} con acceso. {accessNote(client)}</p>
          {!client.isActive && <p className="text-sm text-[var(--color-warning-ink)]">{CLOSED_NOTE}</p>}
        </div>
      )}
    />
  )
}
