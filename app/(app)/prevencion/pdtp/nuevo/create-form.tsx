"use client"

import { cardSurface } from "@/components/ui/card"
import * as React from "react"
import Link from "next/link"
import { useActionState } from "react"
import { ArrowRight, CopySimple, FileXls } from "@phosphor-icons/react"
import { SubmitButton } from "@/components/ui/submit-button"
import { Callout } from "@/components/ui/callout"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SelectableCard, SelectableCardDescription, SelectableCardTitle } from "@/components/ui/selectable-card"
import { pdtpProgramStatusLabel } from "@/lib/prevention/pdtp"
import { cn, countOf, formatDate } from "@/lib/utils"
import { createPdtpProgramAction } from "../actions"
import type { EvaluationImprovementsOffer } from "./evaluation-improvements"

export type PdtpCopyCandidate = {
  year: number
  programId: string
  version: number
  status: string
  activityCount: number
}

export type PdtpExistingProgram = {
  year: number
  id: string
  version: number
  status: string
  creationMode: string
}

/** PRG-16: la MIPER vigente de cada faena, de la que nace el programa. */
export type PdtpCurrentMiper = {
  worksiteId: string
  worksiteName: string
  matrixId: string | null
  matrixLabel: string
  validFrom: string | null
}

type BaseRevision = { version: number; activityCount: number; contentDigest: string } | null

type Origin = "previous_program" | "base"

const CREATION_MODE_LABEL: Record<string, string> = {
  program_copy: "copiando el programa del año anterior",
  base_2026: "creado desde la Base preventiva 2026",
  template: "creado desde una plantilla",
  xlsx_import: "importado desde planilla",
  blank: "creado en blanco",
}

export function PdtpCreateProgramForm(props: {
  suggestedYear: number
  /** Por qué se propone ese año y no el pedido. */
  yearNotice?: string | null
  existingPrograms: PdtpExistingProgram[]
  copyCandidates: PdtpCopyCandidate[]
  baseRevision: BaseRevision
  currentMiper?: PdtpCurrentMiper[]
  /** PRG-16: ofrecer elegir las faenas del programa en el alta (alcance global). */
  canChooseWorksites?: boolean
  /** PRG-05: medidas de mejora de la evaluación anual firmada, para confirmar una por una. */
  improvementsOffer?: EvaluationImprovementsOffer | null
  /** Acción que además crea como objetivos las medidas confirmadas (se pasa desde la página). */
  createFromEvaluationAction?: typeof createPdtpProgramAction
}) {
  // El formulario conserva la edición local del año; al cambiar la sugerencia
  // desde el servidor se remonta con una clave nueva, sin mostrar un valor viejo.
  return <PdtpCreateProgramFields key={props.suggestedYear} {...props} />
}

function PdtpCreateProgramFields({
  suggestedYear,
  yearNotice = null,
  existingPrograms,
  copyCandidates,
  baseRevision,
  currentMiper = [],
  canChooseWorksites = false,
  improvementsOffer = null,
  createFromEvaluationAction,
}: {
  suggestedYear: number
  yearNotice?: string | null
  existingPrograms: PdtpExistingProgram[]
  copyCandidates: PdtpCopyCandidate[]
  baseRevision: BaseRevision
  currentMiper?: PdtpCurrentMiper[]
  canChooseWorksites?: boolean
  improvementsOffer?: EvaluationImprovementsOffer | null
  createFromEvaluationAction?: typeof createPdtpProgramAction
}) {
  const [state, formAction] = useActionState(improvementsOffer && createFromEvaluationAction ? createFromEvaluationAction : createPdtpProgramAction, null)
  // Se guarda el texto: un campo recién borrado es «sin año», no el año 0.
  const [yearText, setYearText] = React.useState(() => String(suggestedYear))
  const year = yearText === "" ? null : Number(yearText)
  // `null` = sin elección explícita: vale la recomendada (D20, copiar el año anterior).
  const [chosenOrigin, setChosenOrigin] = React.useState<Origin | null>(null)
  const existing = existingPrograms
    .filter((program) => program.year === year)
    .sort((left, right) => right.version - left.version)[0]
  // D20: la versión vigente del año elegible más reciente, ANTERIOR al destino.
  const candidate = copyCandidates
    .filter((item) => year !== null && item.year < year)
    .sort((left, right) => right.year - left.year)[0]
  const origin: Origin = chosenOrigin === "base" && baseRevision
    ? "base"
    : chosenOrigin === "previous_program" && candidate
      ? "previous_program"
      : candidate ? "previous_program" : "base"
  // PRG-16: el siguiente año sin programa, para salir de un año ya ocupado.
  const nextFreeYear = (() => {
    let candidateYear = Math.max(year ?? 0, suggestedYear) + 1
    while (existingPrograms.some((program) => program.year === candidateYear)) candidateYear++
    return candidateYear
  })()
  const canCreate = year !== null && !existing && (origin === "previous_program" ? Boolean(candidate) : Boolean(baseRevision))
  return (
    <form action={formAction} className={cn(cardSurface("floating"), "space-y-6 p-5 sm:p-6")}>
      <Field
        className="w-40"
        label="Año del programa"
        htmlFor="pdtp-year"
        helper={yearNotice ?? "Se sugiere el siguiente año sin programa."}
        error={year === null ? "Escribe el año del programa." : undefined}
      >
        <Input
          id="pdtp-year"
          name="year"
          type="number"
          min={2024}
          max={2100}
          value={yearText}
          onChange={(event) => setYearText(event.target.value)}
          error={year === null}
          required
        />
      </Field>

      {currentMiper.length > 0 && (
        <section aria-labelledby="miper-heading" className="border-t border-[var(--color-border)] pt-4">
          <h2 id="miper-heading" className="text-sm font-semibold text-[var(--color-text)]">MIPER vigente de cada faena</h2>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            El programa se elabora o actualiza a partir de la MIPER, dentro de los 30 días corridos desde su confección o actualización (art. 8 del DS 44). Para enviarlo a revisión, cada faena debe tener su MIPER vigente.
          </p>
          {canChooseWorksites && (
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">
              Marca las faenas en las que opera el programa. Sin ninguna marcada se conserva el alcance del programa de origen; puedes ajustarlo después en el borrador.
            </p>
          )}
          <ul className="mt-2 divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] text-sm">
            {currentMiper.map((item) => (
              <li key={item.worksiteId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                {canChooseWorksites ? (
                  <label className="flex min-h-11 min-w-0 items-center gap-3 font-medium text-[var(--color-text)] sm:min-h-0">
                    <input type="checkbox" name="worksiteId" value={item.worksiteId} className="size-5 sm:size-4" />
                    {item.worksiteName}
                  </label>
                ) : (
                  <span className="min-w-0 font-medium text-[var(--color-text)]">{item.worksiteName}</span>
                )}
                {item.matrixId ? (
                  <span className="text-[var(--color-text-muted)]">
                    {item.matrixLabel}
                    {item.validFrom ? ` · vigente desde ${formatDate(item.validFrom)}` : ""}
                  </span>
                ) : (
                  <span className="text-[var(--color-warning-ink)]">
                    Sin MIPER vigente ·{" "}
                    <Link className="font-medium underline" href="/prevencion/miper">Crear la MIPER</Link>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {improvementsOffer && !existing && (
        <section aria-labelledby="improvements-heading" className="border-t border-[var(--color-border)] pt-4">
          <input type="hidden" name="fromEvaluationProgramId" value={improvementsOffer.fromProgramId} />
          <h2 id="improvements-heading" className="text-sm font-semibold text-[var(--color-text)]">
            Medidas de mejora de la evaluación anual {improvementsOffer.year}
          </h2>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            El art. 14 del DS 44 pide que la evaluación termine en medidas de mejora para el programa siguiente. Marca las que quieras llevar:
            cada una queda como un objetivo del programa nuevo, que puedes editar. No se crea ninguna sin tu confirmación.
          </p>
          <ul className="mt-2 space-y-1">
            {improvementsOffer.items.map((item) => (
              <li key={item.index}>
                <label className="flex min-h-11 items-start gap-3 text-sm sm:min-h-0">
                  <input type="checkbox" name="improvement" value={item.index} className="mt-1 size-5 sm:size-4" />
                  <span>
                    {item.description}
                    {(item.ownerName || item.dueOn) && (
                      <span className="block text-xs text-[var(--color-text-muted)]">
                        {item.ownerName ? `Responsable: ${item.ownerName}` : ""}
                        {item.ownerName && item.dueOn ? " · " : ""}
                        {item.dueOn ? `Plazo: ${formatDate(item.dueOn)}` : ""}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </section>
      )}

      {existing ? (
        <Callout tone="info" title={existing.status === "active" ? `El programa ${year} ya está vigente` : `El programa ${year} ya existe y aún no se activa`}>
          <p>
            Versión v{existing.version}, {pdtpProgramStatusLabel(existing.status).toLowerCase()},{" "}
            {CREATION_MODE_LABEL[existing.creationMode] ?? "creado anteriormente"}. No se crea otro para el mismo año: lo que falta se resuelve dentro de ese programa.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link className="inline-flex min-h-11 items-center font-medium text-[var(--color-primary-ink)] hover:underline sm:min-h-0" href={`/prevencion/pdtp/${existing.id}`}>
              {existing.status === "active" ? `Abrir el programa ${year}` : `Abrir el programa ${year} (v${existing.version})`}
            </Link>
            <button
              type="button"
              className="inline-flex min-h-11 items-center font-medium text-[var(--color-primary-ink)] hover:underline sm:min-h-0"
              onClick={() => setYearText(String(nextFreeYear))}
            >
              Crear el programa {nextFreeYear}
            </button>
          </div>
        </Callout>
      ) : year === null ? null : (
        <section aria-labelledby="origin-heading" className="border-t border-[var(--color-border)] pt-4">
          <h2 id="origin-heading" className="text-sm font-semibold text-[var(--color-text)]">¿Desde dónde se crea el programa {year}?</h2>
          <input type="hidden" name="origin" value={origin} />
          <input type="hidden" name="sourceProgramId" value={origin === "previous_program" && candidate ? candidate.programId : ""} />
          {candidate || baseRevision ? (
            <div role="radiogroup" aria-labelledby="origin-heading" className="mt-3 grid gap-2">
              {candidate && (
                <SelectableCard
                  selected={origin === "previous_program"}
                  onClick={() => setChosenOrigin("previous_program")}
                  icon={<CopySimple size={14} aria-hidden />}
                >
                  <SelectableCardTitle>Copiar el programa {candidate.year} (v{candidate.version})</SelectableCardTitle>
                  <SelectableCardDescription>
                    Recomendado. Versión vigente de {candidate.year} ({pdtpProgramStatusLabel(candidate.status).toLowerCase()}) ·{" "}
                    {countOf(candidate.activityCount, "actividad", "actividades")}. Copia sus fechas (llevadas a {year}), cómo se
                    comprueba cada actividad, la evidencia que pide, los recordatorios, quién la registra y las faenas excluidas.
                    No copia las retiradas, los ajustes por faena ni las cantidades esperadas en cada una. Las personas asignadas por nombre
                    pasan al activar.
                  </SelectableCardDescription>
                </SelectableCard>
              )}
              {baseRevision && (
                <SelectableCard
                  selected={origin === "base"}
                  onClick={() => setChosenOrigin("base")}
                  icon={<FileXls size={14} aria-hidden />}
                >
                  <SelectableCardTitle>Base preventiva 2026</SelectableCardTitle>
                  <SelectableCardDescription>
                    Revisión {baseRevision.version} · {countOf(baseRevision.activityCount, "actividad", "actividades")} ·{" "}
                    <span title={baseRevision.contentDigest}>contenido firmado</span>. Parte del documento oficial 2026:
                    lo configurado después en el programa vigente habrá que volver a hacerlo.
                  </SelectableCardDescription>
                </SelectableCard>
              )}
            </div>
          ) : (
            <Callout tone="warning" role="alert" title={`No hay desde dónde crear el programa ${year}`} className="mt-3">
              No existe un programa vigente de un año anterior para copiar ni la Base preventiva 2026 publicada. Quien
              administre el catálogo PDTP (Jefatura de Prevención u otro con el permiso correspondiente) debe publicar
              la Base antes de crear programas anuales.
            </Callout>
          )}
          <p className="mt-3 text-xs text-[var(--color-text-muted)]">
            Ejecuciones, evidencias, firmas y aprobaciones comienzan vacías en cualquier caso.
          </p>
        </section>
      )}

      {state?.message && (
        <Callout
          tone={state.ok ? "success" : "danger"}
          role="status"
          title={state.ok ? "Programa disponible" : "No se pudo crear"}
        >
          {state.message}
          {"programId" in state && state.programId && (
            <Link className="ml-1 font-medium text-[var(--color-primary-ink)] hover:underline" href={`/prevencion/pdtp/${state.programId}`}>
              Abrir el programa
            </Link>
          )}
        </Callout>
      )}

      {!existing && (
        <div className="flex justify-end">
          <SubmitButton disabled={!canCreate} label="Crear programa anual" loadingLabel="Creando...">
            <ArrowRight size={16} aria-hidden />
          </SubmitButton>
        </div>
      )}
    </form>
  )
}
