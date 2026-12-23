"use client"

import * as React from "react"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Pagination } from "@/components/ui/pagination"
import { useOperation } from "@/lib/hooks/use-operation"
import { approvePdtpExecutionsAction } from "../actions"
import { PdtpApprovalButtons } from "../pdtp-approval-buttons"
import { PdtpEvidenceThumbs } from "../pdtp-evidence-thumbs"
import { countOf, formatDate, formatQty, MONTH_LABELS } from "@/lib/utils"
import type { PendingPdtpExecution } from "@/lib/services/pdtp/executions"
import { BatchApprovalBar } from "./batch-approval-bar"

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

/**
 * Cómo se nombra cada semana. Un caso a demanda puede repetir actividad, faena y
 * semana: ahí se numera, porque si no dos casillas se llamaban igual.
 */
function describeWeeks(group: Group): Map<string, { period: string; repeat: string }> {
  const labels = new Map<string, { period: string; repeat: string }>()
  for (const execution of group.executions) {
    const same = group.executions.filter((other) => other.year === execution.year && other.month === execution.month && other.week === execution.week)
    labels.set(execution.id, {
      period: `${MONTH_LABELS[execution.month - 1]} ${execution.year} semana ${execution.week}`,
      repeat: same.length > 1 ? `, registro ${same.indexOf(execution) + 1} de ${same.length}` : "",
    })
  }
  return labels
}

/** Quién la envió. Lo que llega de otro módulo lleva el autor del hecho, que no la registró aquí. */
function registeredBy(execution: PendingPdtpExecution): string {
  if (execution.origin === "integration") return `Llegó desde otro módulo${execution.executedByName ? `, por ${execution.executedByName}` : ""}`
  return execution.executedByName ? `La registró ${execution.executedByName}` : "No consta quién la registró"
}

/** Casilla de un bloque completo: a medias si sólo algunas de sus semanas están elegidas. */
function GroupCheckbox({ label, checked, partial, disabled, onChange }: {
  label: string
  checked: boolean
  partial: boolean
  disabled: boolean
  onChange: () => void
}) {
  const ref = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => { if (ref.current) ref.current.indeterminate = partial }, [partial])
  return <Checkbox ref={ref} label={label} checked={checked} disabled={disabled} onChange={onChange} />
}

/** Bloques por página: con un año de programa la bandeja medía decenas de pantallas y lo que va debajo no se encontraba. */
const GROUPS_PER_PAGE = 15

/**
 * Lo que espera aprobación: un bloque por actividad y faena, y dentro una línea
 * por semana con su evidencia, quién la registró y sus dos botones. Antes las
 * evidencias iban apiladas en una columna y los botones en otra: con seis
 * semanas pendientes no se sabía qué se estaba aprobando, y en teléfono los
 * botones quedaban fuera de la pantalla.
 *
 * Las semanas con evidencia a la vista se pueden elegir y aprobar juntas, de una
 * faena a la vez. Lo propio, lo que no tiene respaldo y lo que exige un motivo no
 * lleva casilla: se decide solo.
 */
export function PendingExecutionsList({ executions, currentUserId }: { executions: PendingPdtpExecution[]; currentUserId: string }) {
  const groups = groupByActivityAndWorksite(executions)
  const [page, setPage] = React.useState(1)
  // Al aprobar lo de la última página la lista se acorta: se muestra la última que queda.
  const current = Math.min(page, Math.max(1, Math.ceil(groups.length / GROUPS_PER_PAGE)))
  const listRef = React.useRef<HTMLUListElement>(null)

  const [chosenIds, setChosenIds] = React.useState<ReadonlySet<string>>(new Set())
  const [failures, setFailures] = React.useState<Array<{ id: string; label: string; message: string }>>([])
  const failuresRef = React.useRef<HTMLDivElement>(null)
  // El clic se da en la barra del pie y el detalle va arriba de la lista: hay que llevar a la persona hasta él.
  React.useEffect(() => { if (failures.length > 0) failuresRef.current?.focus() }, [failures])
  const operation = useOperation({ feedback: "toast" })
  const isSelectable = (execution: PendingPdtpExecution) => execution.allowsBatchApproval && execution.executedByUserId !== currentUserId
  const selectable = executions.filter(isSelectable)
  const selectablePerWorksite = new Map<string, number>()
  for (const { worksiteId } of selectable) selectablePerWorksite.set(worksiteId, (selectablePerWorksite.get(worksiteId) ?? 0) + 1)
  // Con una sola semana por faena no hay nada que juntar: las casillas sólo estorban.
  const offersBatch = [...selectablePerWorksite.values()].some((count) => count > 1)
  // Lo que salió de la lista sale de la selección: si lo reenvían vuelve con el mismo id, y habría
  // vuelto ya marcado con una evidencia que nadie miró.
  const [seen, setSeen] = React.useState(executions)
  if (seen !== executions) {
    setSeen(executions)
    setChosenIds((previous) => new Set(selectable.filter((execution) => previous.has(execution.id)).map((execution) => execution.id)))
  }
  const weekLabels = new Map(groups.flatMap((group) => [...describeWeeks(group)]))
  const weekLabel = (execution: PendingPdtpExecution) => { const { period, repeat } = weekLabels.get(execution.id)!; return period + repeat }
  const chosen = selectable.filter((execution) => chosenIds.has(execution.id))
  const chosenWorksite = chosen[0]
  const isLocked = (worksiteId: string) => operation.pending || (chosenWorksite !== undefined && chosenWorksite.worksiteId !== worksiteId)
  const choose = (ids: string[], on: boolean) => setChosenIds((previous) => {
    const next = new Set(previous)
    for (const id of ids) {
      if (on) next.add(id)
      else next.delete(id)
    }
    return next
  })
  const approveChosen = () => {
    const labels = new Map(chosen.map((execution) => [execution.id, `N°${execution.activityN} ${execution.activityName}, ${weekLabel(execution)}`]))
    setFailures([])
    operation.run(async () => {
      const result = await approvePdtpExecutionsAction([...labels.keys()])
      setFailures(result.failures.map((failure) => ({ id: failure.executionId, label: labels.get(failure.executionId) ?? "Una semana", message: failure.message })))
      // Lo que falló hay que mirarlo aparte: dejarlo marcado invitaba a repetir el mismo error.
      if (result.approvedIds.length + result.failures.length > 0) setChosenIds(new Set())
      return { ok: result.ok, message: result.message }
    })
  }

  return (
    <>
    {failures.length > 0 && (
      <div ref={failuresRef} tabIndex={-1} className="mb-3 scroll-mt-4 rounded-[var(--radius-lg)]">
        <Callout tone="warning" role="alert" title={`${countOf(failures.length, "semana")} sin aprobar`}>
          <ul className="space-y-1">
            {failures.map((failure) => <li key={failure.id}>{failure.label}: {failure.message}</li>)}
          </ul>
        </Callout>
      </div>
    )}
    {executions.length === 0 && (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-5">
        <p className="font-medium text-[var(--color-text)]">Sin pendientes</p>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">No hay ejecuciones pendientes de aprobación.</p>
      </div>
    )}
    {offersBatch && (
      <p className="mb-3 text-sm text-[var(--color-text-muted)]">Marca varias semanas de una misma faena para aprobarlas juntas. Sólo llevan casilla las que muestran su evidencia.</p>
    )}
    {groups.length > GROUPS_PER_PAGE && (
      <p className="mb-3 text-sm text-[var(--color-text-muted)]">{countOf(executions.length, "semana")} por aprobar en total.</p>
    )}
    {groups.length > 0 && (
    <>
    <ul ref={listRef} className="space-y-3" aria-label="Ejecuciones por aprobar">
      {groups.slice((current - 1) * GROUPS_PER_PAGE, current * GROUPS_PER_PAGE).map((group) => {
        const groupSelectable = group.executions.filter(isSelectable)
        const groupChosen = groupSelectable.filter((execution) => chosenIds.has(execution.id)).length
        const worksiteId = group.executions[0]!.worksiteId
        return (
        <li key={group.key} className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="min-w-0 text-sm font-medium text-[var(--color-text)]">
              <span className="text-[var(--color-text-muted)]">N°{group.activityN}</span> {group.activityName}
            </h2>
            <p className="text-xs text-[var(--color-text-muted)]">{group.worksiteName} · {countOf(group.executions.length, "semana")} por aprobar</p>
          </div>
          {offersBatch && groupSelectable.length > 1 && (
            <GroupCheckbox
              label={`Marcar las ${groupSelectable.length} semanas con evidencia`}
              checked={groupChosen === groupSelectable.length}
              partial={groupChosen > 0 && groupChosen < groupSelectable.length}
              disabled={isLocked(worksiteId)}
              onChange={() => choose(groupSelectable.map((execution) => execution.id), groupChosen < groupSelectable.length)}
            />
          )}
          <ul className="mt-2 divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
            {group.executions.map((execution) => (
              <li key={execution.id} className="grid gap-x-4 gap-y-2 py-2.5 md:grid-cols-[13rem_minmax(0,1fr)_auto] md:items-center">
                <div className="flex items-start gap-2">
                  {/* El área pulsable mide 44 px en el teléfono: el margen negativo alinea la casilla con el borde del bloque. */}
                  {offersBatch && (
                    <div className="-ml-3.5 w-11 shrink-0 sm:-ml-1 sm:w-6">
                      {isSelectable(execution) && (
                        <Checkbox
                          labelHidden
                          label={`Marcar ${weekLabel(execution)}, actividad N°${group.activityN}, ${group.worksiteName}`}
                          checked={chosenIds.has(execution.id)}
                          disabled={isLocked(worksiteId)}
                          onChange={(event) => choose([execution.id], event.target.checked)}
                        />
                      )}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm text-[var(--color-text)]">{MONTH_LABELS[execution.month - 1]} {execution.year} · semana {execution.week}{weekLabels.get(execution.id)!.repeat}</p>
                    <p className="text-xs text-[var(--color-text-muted)]">
                      {registeredBy(execution)}
                      {execution.executedAt ? `, ${formatDate(execution.executedAt)}` : ""}
                    </p>
                    {execution.executedQuantity !== 1 && (
                      <p className="text-xs text-[var(--color-text)]">
                        Cantidad: {formatQty(execution.executedQuantity)}{execution.executedQuantity === 0 ? " (no suma cumplimiento)" : ""}
                      </p>
                    )}
                  </div>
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
                  context={`actividad N°${group.activityN}, ${group.worksiteName}${weekLabels.get(execution.id)!.repeat}`}
                />
              </li>
            ))}
          </ul>
        </li>
        )
      })}
    </ul>
    <Pagination
      page={current}
      total={groups.length}
      perPage={GROUPS_PER_PAGE}
      onPage={(next) => { setPage(next); listRef.current?.scrollIntoView?.({ block: "start" }) }}
      className="border-t-0 px-0"
    />
    </>
    )}
    <BatchApprovalBar
      count={chosen.length}
      worksiteName={chosenWorksite?.worksiteName ?? ""}
      otherWorksites={selectablePerWorksite.size > 1}
      pending={operation.pending}
      onApprove={approveChosen}
      onClear={() => setChosenIds(new Set())}
    />
    </>
  )
}
