"use client"

import * as React from "react"
import { Pagination } from "@/components/ui/pagination"
import { PdtpApprovalButtons } from "../pdtp-approval-buttons"
import { PdtpEvidenceThumbs } from "../pdtp-evidence-thumbs"
import { countOf, formatDate, MONTH_LABELS } from "@/lib/utils"
import type { PendingPdtpExecution } from "@/lib/services/pdtp/executions"

type Group = { key: string; activityN: number; activityName: string; worksiteName: string; executions: PendingPdtpExecution[] }

function groupByActivityAndWorksite(executions: PendingPdtpExecution[]): Group[] {
  const groups = new Map<string, Group>()
  for (const execution of executions) {
    const key = `${execution.activityId}::${execution.worksiteId}`
    const group = groups.get(key) ?? {
      key, activityN: execution.activityN, activityName: execution.activityName, worksiteName: execution.worksiteName, executions: [],
    }
    group.executions.push(execution)
    groups.set(key, group)
  }
  return [...groups.values()]
}

/** Bloques por página: con un año de programa la bandeja medía decenas de pantallas y lo que va debajo no se encontraba. */
const GROUPS_PER_PAGE = 15

/**
 * Lo que espera aprobación: un bloque por actividad y faena, y dentro una línea
 * por semana con su evidencia, quién la registró y sus dos botones. Antes las
 * evidencias iban apiladas en una columna y los botones en otra: con seis
 * semanas pendientes no se sabía qué se estaba aprobando, y en teléfono los
 * botones quedaban fuera de la pantalla.
 */
export function PendingExecutionsList({ executions, currentUserId }: { executions: PendingPdtpExecution[]; currentUserId: string }) {
  const groups = groupByActivityAndWorksite(executions)
  const [page, setPage] = React.useState(1)
  // Al aprobar lo de la última página la lista se acorta: se muestra la última que queda.
  const current = Math.min(page, Math.max(1, Math.ceil(groups.length / GROUPS_PER_PAGE)))
  const listRef = React.useRef<HTMLUListElement>(null)
  return (
    <>
    {groups.length > GROUPS_PER_PAGE && (
      <p className="mb-3 text-sm text-[var(--color-text-muted)]">{countOf(executions.length, "semana")} por aprobar en total.</p>
    )}
    <ul ref={listRef} className="space-y-3" aria-label="Ejecuciones por aprobar">
      {groups.slice((current - 1) * GROUPS_PER_PAGE, current * GROUPS_PER_PAGE).map((group) => (
        <li key={group.key} className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="min-w-0 text-sm font-medium text-[var(--color-text)]">
              <span className="text-[var(--color-text-muted)]">N°{group.activityN}</span> {group.activityName}
            </h2>
            <p className="text-xs text-[var(--color-text-muted)]">{group.worksiteName} · {countOf(group.executions.length, "semana")} por aprobar</p>
          </div>
          <ul className="mt-2 divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
            {group.executions.map((execution) => (
              <li key={execution.id} className="grid gap-x-4 gap-y-2 py-2.5 md:grid-cols-[13rem_minmax(0,1fr)_auto] md:items-center">
                <div>
                  <p className="text-sm text-[var(--color-text)]">{MONTH_LABELS[execution.month - 1]} {execution.year} · semana {execution.week}</p>
                  <p className="text-xs text-[var(--color-text-muted)]">
                    {execution.executedByName ? `La registró ${execution.executedByName}` : "Llegó desde otro módulo"}
                    {execution.executedAt ? `, ${formatDate(execution.executedAt)}` : ""}
                  </p>
                </div>
                <div className="min-w-0">
                  {execution.evidenceUrl || execution.evidenceText || execution.evidencePhotos.length > 0
                    ? <PdtpEvidenceThumbs evidenceUrl={execution.evidenceUrl} evidencePhotos={execution.evidencePhotos} evidenceText={execution.evidenceText} origin={execution.origin} />
                    : !execution.lacksEvidence && <p className="text-xs text-[var(--color-text-muted)]">Sin evidencia adjunta</p>}
                  {execution.lacksEvidence && (
                    <p className="mt-1 text-xs text-[var(--color-warning-ink)]">
                      Falta el archivo de respaldo, así que no se puede aprobar. Recházala para que lo adjunten.
                    </p>
                  )}
                </div>
                <PdtpApprovalButtons
                  layout="row"
                  activityId={execution.activityId}
                  pendingApprovals={[execution]}
                  currentUserId={currentUserId}
                  context={`actividad N°${group.activityN}, ${group.worksiteName}`}
                />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
    <Pagination
      page={current}
      total={groups.length}
      perPage={GROUPS_PER_PAGE}
      onPage={(next) => { setPage(next); listRef.current?.scrollIntoView?.({ block: "start" }) }}
      className="border-t-0 px-0"
    />
    </>
  )
}
