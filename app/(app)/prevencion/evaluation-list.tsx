"use client"

import * as React from "react"
import Link from "next/link"
import { navTransition } from "@/lib/navigation/transition-types"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/ui/data-table"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { TableCell, TableRow } from "@/components/ui/table"
import { EmptyState } from "@/components/ui/empty-state"
import { ClipboardText, CaretRight } from "@phosphor-icons/react"
import {
  RESULTADO_LABELS,
  estadoLabel,
  estadoBadgeVariant,
  resultadoBadgeVariant,
} from "@/lib/sst/badges"
import type { WorkerEvaluationGroup } from "@/lib/services/sst"
import { ADMIN_CONTRATO_LABEL_OPTIONS } from "@/lib/prevention/admin-contrato-label"
import { EVALUATIONS_PAGE_SIZE } from "./evaluation-list-constants"

interface Props {
  workerGroups: WorkerEvaluationGroup[]
  canCreate: boolean
  canDelete: boolean
  /** Página pedida (1-based). El listado corta en `EVALUATIONS_PAGE_SIZE` trabajadores. */
  page?: number
  /** El servidor trae uno más que el tamaño de página: hay trabajadores fuera de esta página. */
  hasMore?: boolean
}

/**
 * El rótulo del cargo `admin_contrato` cambia por contrato (ver
 * `adminContratoLabel`), y esta lista cruza faenas: no hay uno solo que mostrar.
 * Se nombran los dos en uso en vez de fijar uno que sería falso la mitad del tiempo.
 */
const ADMIN_CONTRATO_CELL_LABEL = ADMIN_CONTRATO_LABEL_OPTIONS.join(" / ")

const COLUMNS = [
  { key: "workerName", label: "Trabajador", sortable: true },
  { key: "worksiteName", label: "Faena", sortable: true },
  { key: "prevencionista", label: "Prevencionista" },
  { key: "adminContrato", label: ADMIN_CONTRATO_CELL_LABEL },
  { key: "conductor", label: "Conductor líder" },
  { key: "ver", label: "", toggleable: false },
]

/**
 * Las evaluaciones anteriores a los tres evaluadores no tienen rol (`null`,
 * `db/schema/sst.ts`): las hacía el prevencionista y cuentan como suyas. Sin
 * esto, la columna «Prevencionista» decía «Pendiente» sobre una evaluación hecha.
 */
function evaluationsOf(group: WorkerEvaluationGroup, role: string) {
  return group.evaluations.find((evaluation) =>
    evaluation.evaluatorRole === role
    || (role === "prevencionista_faena" && evaluation.evaluatorRole == null))
}

function RoleCell({ role, group }: { role: string; group: WorkerEvaluationGroup }) {
  const evaluation = evaluationsOf(group, role)
  if (!evaluation) return <span className="text-xs text-[var(--color-text-subtle)]">Pendiente</span>
  return (
    <div className="flex flex-col items-start gap-1">
      <MetaBadge meta={{ label: estadoLabel(evaluation.estado), variant: estadoBadgeVariant(evaluation.estado) }} />
      {evaluation.resultadoFinal && (
        <MetaBadge meta={{
          label: RESULTADO_LABELS[evaluation.resultadoFinal] ?? evaluation.resultadoFinal,
          variant: resultadoBadgeVariant(evaluation.resultadoFinal),
        }} />
      )}
    </div>
  )
}

export function EvaluationList({ workerGroups, canCreate, page = 1, hasMore = false }: Props) {
  if (workerGroups.length === 0 && page === 1) {
    return (
      <EmptyState
        icon={<ClipboardText size={28} />}
        title="Sin evaluaciones"
        description="No hay evaluaciones SST registradas para tu faena."
        action={
          canCreate ? (
            <Button asChild>
              <Link href="/prevencion/nueva">Nueva evaluación</Link>
            </Button>
          ) : undefined
        }
      />
    )
  }

  return (
    <div className="space-y-3">
      {/* El corte era silencioso: con más trabajadores evaluados que el tamaño de
          página, el resto no aparecía y la búsqueda no podía alcanzarlos. */}
      <p role="status" data-testid="evaluations-page-notice" className="text-xs text-[var(--color-text-muted)]">
        {page > 1 ? `Página ${page}. ` : ""}
        Se muestran hasta {EVALUATIONS_PAGE_SIZE} trabajadores por página, del evaluado más recientemente al más antiguo.
        {hasMore ? " Hay más trabajadores: usa «Siguientes»." : ""}
      </p>

      <DataTable
        caption="Evaluaciones SST por trabajador"
        columns={COLUMNS}
        rows={workerGroups}
        searchKeys={["workerName", "workerRut", "worksiteName"]}
        pageSize={EVALUATIONS_PAGE_SIZE}
        emptyTitle="Ningún trabajador coincide"
        emptyDescription="Ajusta la búsqueda de la barra superior o revisa otra página."
        renderRow={(group) => {
          const href = `/prevencion/trabajador/${group.workerId}`
          return (
            <TableRow key={group.workerId}>
              <TableCell>
                <div>
                  <Link
                    href={href} transitionTypes={navTransition("avanzar")}
                    className="inline-flex min-h-6 items-center font-medium text-(--color-text) hover:underline"
                  >
                    {group.workerName || <span className="text-[var(--color-text-subtle)]">Sin nombre</span>}
                  </Link>
                  {group.workerRut && (
                    <div className="text-xs text-(--color-text-muted)">RUT: {group.workerRut}</div>
                  )}
                </div>
              </TableCell>
              <TableCell className="text-(--color-text-muted)">
                {group.worksiteName || <span className="text-[var(--color-text-subtle)]">—</span>}
              </TableCell>
              <TableCell><RoleCell role="prevencionista_faena" group={group} /></TableCell>
              <TableCell><RoleCell role="admin_contrato" group={group} /></TableCell>
              <TableCell><RoleCell role="conductor_lider" group={group} /></TableCell>
              <TableCell className="w-12 text-right text-(--color-text-muted)">
                <Link
                  href={href} transitionTypes={navTransition("avanzar")}
                  aria-label={`Ver evaluaciones SST de ${group.workerName || "trabajador sin nombre"}`}
                  className="inline-flex size-11 items-center justify-center rounded-[var(--radius)] hover:bg-[var(--color-surface-2)] sm:size-6"
                >
                  <CaretRight size={16} />
                </Link>
              </TableCell>
            </TableRow>
          )
        }}
        renderMobileCard={(group) => {
          const href = `/prevencion/trabajador/${group.workerId}`
          return (
            <ResponsiveDataListCard
              headingLevel={2}
              title={
                <Link href={href} transitionTypes={navTransition("avanzar")} className="hover:underline">
                  {group.workerName || "Sin nombre"}
                </Link>
              }
              description={group.workerRut ? `RUT ${group.workerRut}` : undefined}
              className="md:hidden"
            >
              <ResponsiveDataListField label="Faena">{group.worksiteName || "—"}</ResponsiveDataListField>
              <ResponsiveDataListField label="Prevencionista">
                <RoleCell role="prevencionista_faena" group={group} />
              </ResponsiveDataListField>
              <ResponsiveDataListField label={ADMIN_CONTRATO_CELL_LABEL}>
                <RoleCell role="admin_contrato" group={group} />
              </ResponsiveDataListField>
              <ResponsiveDataListField label="Conductor líder">
                <RoleCell role="conductor_lider" group={group} />
              </ResponsiveDataListField>
            </ResponsiveDataListCard>
          )
        }}
      />

      {(page > 1 || hasMore) && (
        <nav aria-label="Páginas de trabajadores" className="flex items-center justify-end gap-2">
          {page > 1 && (
            <Button asChild variant="secondary" size="sm">
              <Link href={page === 2 ? "/prevencion/evaluaciones" : `/prevencion/evaluaciones?page=${page - 1}`} prefetch={false} scroll={false}>
                Anteriores
              </Link>
            </Button>
          )}
          {hasMore && (
            <Button asChild variant="secondary" size="sm">
              <Link href={`/prevencion/evaluaciones?page=${page + 1}`} prefetch={false} scroll={false}>
                Siguientes
              </Link>
            </Button>
          )}
        </nav>
      )}
    </div>
  )
}
