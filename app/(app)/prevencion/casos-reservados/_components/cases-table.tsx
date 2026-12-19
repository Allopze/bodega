"use client"

/**
 * Lista de los casos reservados de los que quien consulta es miembro. Sólo
 * metadatos: N.º de caso, faena, recepción, etapa y los días que quedan. Ni el
 * relato, ni nombres, ni el tipo de denuncia llegan a este componente.
 */
import Link from "next/link"
import { navTransition } from "@/lib/navigation/transition-types"
import { MetaBadge } from "@/components/states/state-badge"
import { DataTable } from "@/components/ui/data-table"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"
import { formatDate } from "@/lib/utils"

export type CaseListItem = {
  id: string
  code: string
  worksiteName: string
  categoryLabel: string
  receivedAt: string | null
  stageLabel: string
  /** Qué falta, en infinitivo (TB3). `null` si el caso está cerrado. */
  nextAction: string | null
  countdown: { label: string; overdue: boolean } | null
  derivationOverdue: boolean
}

const COLUMNS = [
  { key: "code", label: "Caso", sortable: true },
  { key: "worksiteName", label: "Faena", sortable: true },
  { key: "receivedAt", label: "Recepción", sortable: true },
  { key: "stageLabel", label: "Etapa", sortable: true },
  { key: "countdown", label: "Plazo de 30 días", sortable: false },
  { key: "nextAction", label: "Qué falta", sortable: false },
]

function CountdownText({ item }: { item: CaseListItem }) {
  if (!item.countdown) return <span className="text-xs text-[var(--color-text-subtle)]">—</span>
  return (
    <span className={item.countdown.overdue ? "text-sm font-medium text-[var(--color-danger-ink)]" : "text-sm tabular-nums"}>
      {item.countdown.label}
    </span>
  )
}

function NextAction({ item }: { item: CaseListItem }) {
  return (
    <div className="space-y-0.5">
      {item.nextAction
        ? <p className="text-sm">{item.nextAction}</p>
        : <p className="text-sm text-[var(--color-text-subtle)]">Nada pendiente</p>}
      {item.derivationOverdue && <p className="text-xs font-medium text-[var(--color-danger-ink)]">Pasaron los 3 días para derivar a la IT</p>}
    </div>
  )
}

export function CasesTable({ cases, canRegister }: { cases: CaseListItem[]; canRegister: boolean }) {
  return (
    <DataTable
      caption="Casos reservados"
      columns={COLUMNS}
      rows={cases}
      searchKeys={["code", "worksiteName", "stageLabel"]}
      emptyTitle="No tienes casos reservados asignados"
      emptyDescription={canRegister
        ? "Los casos aparecen aquí cuando alguien denuncia en una faena donde estás designado, o cuando registras una denuncia recibida."
        : "Los casos aparecen aquí cuando quedas designado como miembro. Pídelo a Gerencia Legal y RRHH."}
      renderMobileCard={(item) => (
        <ResponsiveDataListCard
          title={<Link href={`/prevencion/casos-reservados/${item.id}`} transitionTypes={navTransition("avanzar")} className="font-mono hover:underline">{item.code}</Link>}
          description={item.worksiteName}
        >
          {/* La etapa va como campo y no en `status`: junto al título, una etapa
              larga («Derivada a la Inspección del Trabajo») recortaba el folio a
              390 px, y el folio es lo que se dicta para ubicar el caso. */}
          <ResponsiveDataListField label="Etapa" className="col-span-2"><MetaBadge meta={{ label: item.stageLabel, variant: "default" }} /></ResponsiveDataListField>
          <ResponsiveDataListField label="Recepción">{item.receivedAt ? formatDate(item.receivedAt) : "—"}</ResponsiveDataListField>
          <ResponsiveDataListField label="Plazo de 30 días"><CountdownText item={item} /></ResponsiveDataListField>
          <ResponsiveDataListField label="Qué falta" className="col-span-2"><NextAction item={item} /></ResponsiveDataListField>
        </ResponsiveDataListCard>
      )}
      renderRow={(item) => (
        <TableRow key={item.id}>
          <TableCell>
            <Link href={`/prevencion/casos-reservados/${item.id}`} transitionTypes={navTransition("avanzar")} className="font-mono text-xs font-semibold text-[var(--color-primary-ink)] hover:underline">{item.code}</Link>
            <p className="mt-0.5 text-xs text-[var(--color-text-subtle)]">{item.categoryLabel}</p>
          </TableCell>
          <TableCell>{item.worksiteName}</TableCell>
          <TableCell className="tabular-nums">{item.receivedAt ? formatDate(item.receivedAt) : "—"}</TableCell>
          <TableCell><MetaBadge meta={{ label: item.stageLabel, variant: "default" }} /></TableCell>
          <TableCell><CountdownText item={item} /></TableCell>
          <TableCell><NextAction item={item} /></TableCell>
        </TableRow>
      )}
    />
  )
}
