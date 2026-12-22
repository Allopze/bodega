"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatDate, todayInChile } from "@/lib/utils"
import {
  miperClassificationLabel,
  plainDaysUntil,
  type PdtpMiperClock,
  type PdtpMiperWorksiteCoverage,
} from "@/lib/prevention/pdtp/miper-coverage-shared"
import { linkPdtpMiperControlsBulkAction } from "../cobertura/actions"

function WorksiteCoverage({ row }: { row: PdtpMiperWorksiteCoverage }) {
  return (
    <div className="min-w-0">
      <p className="text-sm font-medium text-[var(--color-text)]">{row.worksiteName}</p>
      <p className="text-xs text-[var(--color-text-muted)]">
        {row.matrixLabel}
        {row.validFrom ? ` · vigente desde ${formatDate(row.validFrom)}` : ""}
        {" · "}
        <span className="tabular-nums">{row.covered} de {row.required}</span> cubiertos
      </p>
    </div>
  )
}

type ActivityOption = { id: string; n: number; activity: string }

const DEFAULT_JUSTIFICATION = "Medida de la MIPER vigente incorporada al programa preventivo."

/**
 * PRG-01 / PRG-07 (art. 8 inc. 1 DS 44): cuántos riesgos Importantes e
 * Intolerables de la MIPER vigente tienen una medida vinculada a una actividad
 * del programa, qué falta y cuánto queda del plazo de 30 días. La misma lista
 * frena el envío a revisión y la activación.
 */
export function MiperCoverageCard({
  rows,
  clocks = [],
  activities,
  canManage,
  canLink,
}: {
  rows: PdtpMiperWorksiteCoverage[]
  clocks?: PdtpMiperClock[]
  activities: ActivityOption[]
  canManage: boolean
  /** Falso mientras el programa está en revisión: su contenido está bloqueado. */
  canLink: boolean
}) {
  if (rows.length === 0) return null
  const required = rows.reduce((sum, row) => sum + row.required, 0)
  const covered = rows.reduce((sum, row) => sum + row.covered, 0)
  const without = rows.filter((row) => row.matrixId === null)
  const withMatrix = rows.filter((row) => row.matrixId !== null)
  const clockOf = (row: PdtpMiperWorksiteCoverage) => clocks.find((item) => item.worksiteId === row.worksiteId && item.matrixId === row.matrixId)
  // A la vista, sólo la faena con algo que hacer; las demás ocupaban media página diciendo que no falta nada.
  const attention = withMatrix.filter((row) => row.uncovered.length > 0 || (clockOf(row) && clockOf(row)!.status !== "addressed"))
  const settled = withMatrix.filter((row) => !attention.includes(row))
  const pendingRows = attention.filter((row) => row.uncovered.length > 0)
  const nothingRequired = without.length === 0 && required === 0
  const allCovered = without.length === 0 && !nothingRequired && required === covered

  return (
    <Card as="section" aria-labelledby="miper-coverage-title" className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="miper-coverage-title" className="text-sm font-semibold text-[var(--color-text)]">Cobertura de la MIPER vigente</h2>
        {allCovered && <Badge variant="success">Completa</Badge>}
      </div>
      <p className="mt-1 text-sm text-[var(--color-text-muted)]">
        {nothingRequired
          ? "La MIPER vigente no tiene riesgos Importantes ni Intolerables: no hay medidas que vincular."
          : <><strong className="font-semibold tabular-nums text-[var(--color-text)]">{covered} de {required}</strong>{" "}
            riesgos Importantes e Intolerables con una medida vinculada a una actividad.</>}
      </p>

      {without.length > 0 && (
        <Callout tone="warning" className="mt-3" title={`${without.length === 1 ? "Una faena" : `${without.length} faenas`} sin MIPER vigente`}>
          <ul className="list-disc space-y-0.5 pl-5">
            {without.map((row) => (
              <li key={row.worksiteId}>
                {row.worksiteName}.{" "}
                <Link className="font-medium underline" href="/prevencion/miper">Crear la MIPER</Link>
              </li>
            ))}
          </ul>
        </Callout>
      )}

      {attention.length > 0 && <ul className="mt-3 divide-y divide-[var(--color-border)] border-t border-[var(--color-border)]">
        {attention.map((row) => {
          const clock = clockOf(row)
          return (
            <li key={row.worksiteId} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <WorksiteCoverage row={row} />
                {row.uncovered.length > 0 && canManage && canLink && (
                  <LinkRisksDialog row={row} activities={activities} />
                )}
              </div>
              {clock && <ClockLine clock={clock} />}
              {row.uncovered.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer py-1 pointer-coarse:py-3.5 text-sm text-[var(--color-text)]">
                    {row.uncovered.length} {row.uncovered.length === 1 ? "riesgo sin medida vinculada" : "riesgos sin medida vinculada"}
                  </summary>
                  <ul className="mt-2 space-y-1 text-sm">
                    {row.uncovered.map((risk) => (
                      <li key={risk.entryId} className="flex flex-wrap items-center gap-2">
                        <MetaBadge meta={{ label: miperClassificationLabel(risk.classification), variant: risk.classification === "intolerable" ? "danger" : "warning" }} />
                        <span className="min-w-0 break-words">{risk.hazard}</span>
                        {risk.controls.length === 0 && (
                          <span className="text-xs text-[var(--color-text-muted)]">
                            Sin medidas:{" "}
                            <Link className="underline" href={`/prevencion/miper/${row.matrixId}`}>agrégalas en la MIPER</Link>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          )
        })}
      </ul>}
      {allCovered && pendingRows.length === 0 && (
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">Todos los riesgos exigidos tienen su medida en el programa.</p>
      )}
      {settled.length > 0 && (
        <details className="mt-2">
          <summary className="w-fit cursor-pointer py-1 pointer-coarse:py-3.5 text-sm text-[var(--color-text)]">
            {settled.length === 1 ? "Ver la faena sin pendientes" : `Ver las ${settled.length} faenas sin pendientes`}
          </summary>
          <ul className="mt-1 divide-y divide-[var(--color-border)]">
            {settled.map((row) => {
              const clock = clockOf(row)
              return (
                <li key={row.worksiteId} className="py-2">
                  <WorksiteCoverage row={row} />
                  {clock && <ClockLine clock={clock} />}
                </li>
              )
            })}
          </ul>
        </details>
      )}
    </Card>
  )
}

/** Plazo de 30 días corridos para actualizar el programa desde la MIPER sellada. */
function ClockLine({ clock }: { clock: PdtpMiperClock }) {
  const left = plainDaysUntil(todayInChile(), clock.dueAt)
  const closed = clock.status === "addressed"
  return (
    <p className="mt-1 text-xs text-[var(--color-text-muted)]">
      Plazo para actualizar el programa: <strong className="font-medium text-[var(--color-text)]">{formatDate(clock.dueAt)}</strong>{" "}
      {closed ? "(cerrado)" : left < 0 ? `(vencido hace ${-left} ${-left === 1 ? "día" : "días"})` : left === 0 ? "(vence hoy)" : `(faltan ${left} ${left === 1 ? "día" : "días"})`}
      {" · "}
      <span className="tabular-nums">{clock.covered} de {clock.required}</span> riesgos cubiertos
    </p>
  )
}

/**
 * Vincula, en una sola operación, la medida elegida de cada riesgo a una misma
 * actividad del programa. Todo o nada.
 */
function LinkRisksDialog({ row, activities }: { row: PdtpMiperWorksiteCoverage; activities: ActivityOption[] }) {
  const [open, setOpen] = React.useState(false)
  const [activityId, setActivityId] = React.useState("")
  const [justification, setJustification] = React.useState(DEFAULT_JUSTIFICATION)
  // Por riesgo: la medida elegida; `null` lo deja fuera de esta operación.
  const linkable = row.uncovered.filter((risk) => risk.controls.length > 0)
  const [picked, setPicked] = React.useState<Record<string, string | null>>({})
  const router = useRouter()
  const { pending, message, run, setMessage } = useOperation({ onSuccess: () => router.refresh() })

  function reset() {
    setActivityId("")
    setJustification(DEFAULT_JUSTIFICATION)
    setPicked(Object.fromEntries(linkable.map((risk) => [risk.entryId, risk.controls[0]!.id])))
    setMessage("")
  }

  const controlIds = linkable.flatMap((risk) => {
    const id = picked[risk.entryId]
    return id ? [id] : []
  })

  return (
    <Dialog open={open} onOpenChange={(value) => { if (value) reset(); setOpen(value) }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-0">Vincular</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Vincular riesgos de {row.worksiteName}</DialogTitle>
          <DialogDescription>
            Elige la actividad del programa que cubre estos riesgos y la medida de cada uno. Se vinculan todos juntos: si uno falla, no se vincula ninguno.
          </DialogDescription>
        </DialogHeader>
        {linkable.length === 0 ? (
          <Callout tone="info">Estos riesgos todavía no tienen medidas registradas en la MIPER.</Callout>
        ) : (
          <div className="space-y-4">
            <Field label="Actividad del programa" htmlFor={`miper-link-activity-${row.worksiteId}`}>
              <Select value={activityId} onValueChange={setActivityId}>
                <SelectTrigger id={`miper-link-activity-${row.worksiteId}`}><SelectValue placeholder="Elige la actividad" /></SelectTrigger>
                <SelectContent>
                  {activities.map((activity) => (
                    <SelectItem key={activity.id} value={activity.id}>N°{activity.n} · {activity.activity}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium text-[var(--color-text)]">Riesgos y su medida</legend>
              {linkable.map((risk) => {
                const current = picked[risk.entryId] ?? null
                return (
                  <div key={risk.entryId} className="rounded-lg border border-[var(--color-border)] p-3">
                    <Checkbox
                      id={`miper-risk-${risk.entryId}`}
                      label={<>{risk.hazard} <span className="text-xs text-[var(--color-text-muted)]">({miperClassificationLabel(risk.classification)})</span></>}
                      checked={current !== null}
                      onChange={(event) => setPicked({ ...picked, [risk.entryId]: event.target.checked ? risk.controls[0]!.id : null })}
                    />
                    {current !== null && risk.controls.length > 1 && (
                      <Select value={current} onValueChange={(value) => setPicked({ ...picked, [risk.entryId]: value })}>
                        <SelectTrigger aria-label={`Medida para ${risk.hazard}`} className="mt-2"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {risk.controls.map((control) => <SelectItem key={control.id} value={control.id}>{control.description}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                    {current !== null && risk.controls.length === 1 && (
                      <p className="mt-1 text-xs text-[var(--color-text-muted)]">Medida: {risk.controls[0]!.description}</p>
                    )}
                  </div>
                )
              })}
            </fieldset>
            <Field label="Justificación" htmlFor={`miper-link-justification-${row.worksiteId}`} helper="Mínimo 10 caracteres.">
              <Textarea
                id={`miper-link-justification-${row.worksiteId}`}
                value={justification}
                onChange={(event) => setJustification(event.target.value)}
                rows={2}
                maxLength={3000}
              />
            </Field>
          </div>
        )}
        {message && <p role="alert" className="text-sm text-[var(--color-danger)]">{message}</p>}
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="ghost">Cancelar</Button></DialogClose>
          <Button
            type="button"
            loading={pending}
            disabled={!activityId || controlIds.length === 0 || justification.trim().length < 10}
            onClick={() => run(
              () => linkPdtpMiperControlsBulkAction({ activityId, worksiteId: row.worksiteId, controlIds, justification }),
              () => setOpen(false),
            )}
          >
            Vincular {controlIds.length > 0 ? `(${controlIds.length})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
