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
import { isPdtpProgramInProgress, listUnactivatedPdtpPrograms, nextFreePdtpYear, pdtpProgramOfYear, replaceablePdtpProgramOfYear } from "@/lib/prevention/pdtp/new-program-year"
import { cn, countOf, formatDate } from "@/lib/utils"
import { createPdtpProgramAction } from "../actions"
import type { EvaluationImprovementsOffer } from "./evaluation-improvements"

export type PdtpCopyCandidate = {
  year: number
  programId: string
  version: number
  status: string
  /** `false`: ese año nunca tuvo un programa vigente y se ofrece el que está sin activar. */
  isCurrent: boolean
  activityCount: number
  /** Faenas que hereda la copia; `"all"` = se aplica en todas. */
  worksites: number | "all"
}

export type PdtpExistingProgram = {
  year: number
  id: string
  version: number
  status: string
  /** `null`: nunca rigió. Archivado así, deja libre su año. */
  activatedAt: string | null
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

/** Las tres procedencias posibles; las dos copias viajan como `origin=previous_program`. */
type Source = "current" | "unactivated" | "base"

const CREATION_MODE_LABEL: Record<string, string> = {
  program_copy: "copiando el programa del año anterior",
  base_2026: "creado desde la Base preventiva 2026",
  template: "creado desde una plantilla",
  xlsx_import: "importado desde planilla",
  blank: "creado en blanco",
}

/** «Continuar el borrador 2027» lleva al editor; lo que está en revisión no se edita, se abre. */
function existingProgramLink(program: PdtpExistingProgram): { href: string; label: string } {
  if (program.status === "draft") return { href: `/prevencion/pdtp/${program.id}/editar`, label: `Continuar el borrador ${program.year}` }
  return {
    href: `/prevencion/pdtp/${program.id}`,
    label: program.status === "active" ? `Abrir el programa ${program.year}` : `Abrir el programa ${program.year} (v${program.version})`,
  }
}

/** Qué lleva una copia al año nuevo; vale igual para la versión vigente y para la que no se activó. */
function copyScope(year: number): string {
  return `Copia sus fechas (llevadas a ${year}), cómo se comprueba cada actividad, la evidencia que pide, los recordatorios, quién la registra y las faenas excluidas. `
    + "No copia las retiradas, los ajustes por faena ni las cantidades esperadas en cada una."
}

/** Qué pasa con las faenas si no se marca ninguna: la copia trae las de su origen y la Base no trae. */
function inheritedWorksitesText(copied: PdtpCopyCandidate | undefined): string {
  if (!copied || copied.worksites === 0) return "Marca las faenas del programa."
  return copied.worksites === "all"
    ? `Marca las faenas del programa. Si no marcas ninguna, se aplica en todas, igual que el ${copied.year}.`
    : `Marca las faenas del programa. Si no marcas ninguna, ${copied.worksites === 1 ? "queda la misma faena" : `quedan las mismas ${copied.worksites} faenas`} del ${copied.year}.`
}

const UNACTIVATED_PHRASE: Record<string, string> = { draft: "en borrador", in_review: "en revisión" }

const TEXT_ACTION = "inline-flex min-h-11 items-center font-medium text-[var(--color-primary-ink)] hover:underline sm:min-h-0"

type PdtpCreateProgramFormProps = {
  suggestedYear: number
  /** Por qué se propone ese año y no el pedido. */
  yearNotice?: string | null
  /** Año en curso: desde ahí se listan los programas que quedaron sin activar. */
  currentYear?: number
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
}

export function PdtpCreateProgramForm(props: PdtpCreateProgramFormProps) {
  // El formulario conserva la edición local del año; al cambiar la sugerencia
  // desde el servidor se remonta con una clave nueva, sin mostrar un valor viejo.
  return <PdtpCreateProgramFields key={props.suggestedYear} {...props} />
}

function PdtpCreateProgramFields({
  suggestedYear,
  yearNotice = null,
  currentYear = suggestedYear,
  existingPrograms,
  copyCandidates,
  baseRevision,
  currentMiper = [],
  canChooseWorksites = false,
  improvementsOffer = null,
  createFromEvaluationAction,
}: PdtpCreateProgramFormProps) {
  const [state, formAction] = useActionState(improvementsOffer && createFromEvaluationAction ? createFromEvaluationAction : createPdtpProgramAction, null)
  // Se guarda el texto: un campo recién borrado es «sin año», no el año 0.
  const [yearText, setYearText] = React.useState(() => String(suggestedYear))
  const year = yearText === "" ? null : Number(yearText)
  // `null` = sin elección explícita: vale la recomendada (D20, copiar el año anterior).
  const [chosenSource, setChosenSource] = React.useState<Source | null>(null)
  const [markedWorksites, setMarkedWorksites] = React.useState(0)
  const existing = year === null ? null : pdtpProgramOfYear(existingPrograms, year)
  const replaced = year === null ? null : replaceablePdtpProgramOfYear(existingPrograms, year)
  // Los demás que quedaron a medias: se nombran juntos para no crear otro año encima.
  const otherUnactivated = existing
    ? listUnactivatedPdtpPrograms(existingPrograms, currentYear).filter((program) => program.year !== existing.year)
    : []
  const previous = copyCandidates
    .filter((item) => year !== null && item.year < year)
    .sort((left, right) => right.year - left.year)
  // D20: la versión vigente más reciente ANTERIOR al destino es la recomendada. El
  // programa sin activar se ofrece sólo si es el del año anterior más próximo.
  const copies: Record<Exclude<Source, "base">, PdtpCopyCandidate | undefined> = {
    current: previous.find((item) => item.isCurrent),
    unactivated: previous[0]?.isCurrent === false ? previous[0] : undefined,
  }
  const defaultSource: Source = copies.current ? "current" : copies.unactivated ? "unactivated" : "base"
  const isAvailable = (source: Source) => source === "base" ? Boolean(baseRevision) : Boolean(copies[source])
  const source = chosenSource && isAvailable(chosenSource) ? chosenSource : defaultSource
  const copied = source === "base" ? undefined : copies[source]
  // PRG-16: el siguiente año sin programa, para salir de un año ya ocupado.
  const nextFreeYear = nextFreePdtpYear(existingPrograms, Math.max((year ?? 0) + 1, suggestedYear))
  // El aviso del servidor explica el año propuesto: al escribir otro deja de valer.
  const yearHelper = yearNotice && year === suggestedYear
    ? yearNotice
    : replaced
      ? `El programa ${year} v${replaced.version} se archivó sin activarse. El nuevo queda como v${replaced.version + 1}.`
      : year !== null && year >= 2024 && !existing ? `El ${year} aún no tiene programa.` : undefined
  // Sin marcar ninguna y sin heredarlas, el borrador nace sin faenas y no se puede enviar a revisión.
  const bornWithoutWorksites = canChooseWorksites && currentMiper.length > 0 && !existing && isAvailable(source)
    && markedWorksites === 0 && (!copied || copied.worksites === 0)
  const canCreate = year !== null && !existing && isAvailable(source)
  return (
    // `onReset`: React limpia el formulario al terminar la acción y las faenas quedan desmarcadas.
    <form action={formAction} onReset={() => setMarkedWorksites(0)} className={cn(cardSurface("floating"), "space-y-6 p-5 sm:p-6")}>
      <Field
        className="w-40"
        label="Año del programa"
        htmlFor="pdtp-year"
        helper={yearHelper}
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
        // `hidden` y no desmontar: al pasar por un año ocupado no se pierden las faenas ya marcadas.
        <section aria-labelledby="miper-heading" hidden={Boolean(existing)} className="border-t border-[var(--color-border)] pt-4">
          <h2 id="miper-heading" className="text-sm font-semibold text-[var(--color-text)]">
            {canChooseWorksites ? "¿En qué faenas se aplica?" : "MIPER vigente de cada faena"}
          </h2>
          {canChooseWorksites && <p className="mt-1 text-sm text-[var(--color-text)]">{inheritedWorksitesText(copied)}</p>}
          <p className={cn("mt-1", canChooseWorksites ? "text-xs text-[var(--color-text-muted)]" : "text-sm text-[var(--color-text)]")}>
            Puedes crear el borrador aunque falten MIPER. Se piden al enviarlo a revisión: ahí cada faena del programa debe tener la suya vigente.
          </p>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            El programa se elabora o actualiza a partir de la MIPER, dentro de los 30 días corridos desde su confección o actualización (art. 8 del DS 44).
          </p>
          <ul
            onChange={(event) => setMarkedWorksites(event.currentTarget.querySelectorAll('input[name="worksiteId"]:checked').length)}
            className="mt-2 divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)] text-sm"
          >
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
                  <span className="text-[var(--color-text-muted)]">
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
        <Callout tone="info" title={existing.status === "active"
          ? `El programa ${year} ya está vigente`
          : isPdtpProgramInProgress(existing.status) ? `El programa ${year} ya existe y aún no se activa` : `El ${year} ya tuvo su programa`}>
          <p>
            Versión v{existing.version}, {pdtpProgramStatusLabel(existing.status).toLowerCase()},{" "}
            {CREATION_MODE_LABEL[existing.creationMode] ?? "creado anteriormente"}. No se crea otro para el mismo año
            {existing.status === "active" || isPdtpProgramInProgress(existing.status) ? ": lo que falta se resuelve dentro de ese programa." : "."}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link className={TEXT_ACTION} href={existingProgramLink(existing).href}>{existingProgramLink(existing).label}</Link>
            <button type="button" className={TEXT_ACTION} onClick={() => setYearText(String(nextFreeYear))}>
              Crear el programa {nextFreeYear}
            </button>
          </div>
          {otherUnactivated.length > 0 && (
            <div className="mt-3 border-t border-[var(--color-info-line)] pt-2">
              <p>También {otherUnactivated.length === 1 ? "quedó sin activar" : "quedaron sin activar"}:</p>
              <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {otherUnactivated.map((program) => (
                  <li key={program.id}>
                    <Link className={TEXT_ACTION} href={existingProgramLink(program).href}>{existingProgramLink(program).label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Callout>
      ) : year === null ? null : (
        <section aria-labelledby="origin-heading" className="border-t border-[var(--color-border)] pt-4">
          <h2 id="origin-heading" className="text-sm font-semibold text-[var(--color-text)]">¿Desde dónde se crea el programa {year}?</h2>
          <input type="hidden" name="origin" value={source === "base" ? "base" : "previous_program"} />
          <input type="hidden" name="sourceProgramId" value={copied?.programId ?? ""} />
          {copies.current || copies.unactivated || baseRevision ? (
            <div role="radiogroup" aria-labelledby="origin-heading" className="mt-3 grid gap-2">
              {copies.current && (
                <SelectableCard
                  selected={source === "current"}
                  onClick={() => setChosenSource("current")}
                  icon={<CopySimple size={14} aria-hidden />}
                >
                  <SelectableCardTitle>Copiar el programa {copies.current.year} (v{copies.current.version})</SelectableCardTitle>
                  <SelectableCardDescription>
                    Recomendado. Versión vigente de {copies.current.year} ({pdtpProgramStatusLabel(copies.current.status).toLowerCase()}) ·{" "}
                    {countOf(copies.current.activityCount, "actividad", "actividades")}. {copyScope(year)} Las personas asignadas por nombre
                    pasan al activar.
                  </SelectableCardDescription>
                </SelectableCard>
              )}
              {copies.unactivated && (
                <SelectableCard
                  selected={source === "unactivated"}
                  onClick={() => setChosenSource("unactivated")}
                  icon={<CopySimple size={14} aria-hidden />}
                >
                  <SelectableCardTitle>
                    Copiar el programa {copies.unactivated.year} (v{copies.unactivated.version}), {UNACTIVATED_PHRASE[copies.unactivated.status] ?? "sin activar"}
                  </SelectableCardTitle>
                  <SelectableCardDescription>
                    {countOf(copies.unactivated.activityCount, "actividad", "actividades")}, con lo que se haya configurado hasta hoy. {copyScope(year)}
                  </SelectableCardDescription>
                </SelectableCard>
              )}
              {baseRevision && (
                <SelectableCard
                  selected={source === "base"}
                  onClick={() => setChosenSource("base")}
                  icon={<FileXls size={14} aria-hidden />}
                >
                  <SelectableCardTitle>Base preventiva 2026</SelectableCardTitle>
                  <SelectableCardDescription>
                    Revisión {baseRevision.version} · {countOf(baseRevision.activityCount, "actividad", "actividades")} ·{" "}
                    <span title={baseRevision.contentDigest}>contenido firmado</span>. Parte del documento oficial 2026:
                    lo configurado después en {copies.current ? "el programa vigente" : "otro programa"} habrá que volver a hacerlo.
                  </SelectableCardDescription>
                </SelectableCard>
              )}
            </div>
          ) : (
            <Callout tone="warning" role="alert" title={`No hay desde dónde crear el programa ${year}`} className="mt-3">
              No existe un programa de un año anterior para copiar ni la Base preventiva 2026 publicada. Quien
              administre el catálogo PDTP (Jefatura de Prevención u otro con el permiso correspondiente) debe publicar
              la Base antes de crear programas anuales.
            </Callout>
          )}
          {source === "unactivated" && copied && (
            <Callout tone="warning" title={`El programa ${copied.year} nunca se activó`} className="mt-3">
              Su contenido no está aprobado: revísalo antes de copiarlo. Lo que se cambie después en {copied.year} no pasa al {year}.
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

      {bornWithoutWorksites && (
        <Callout tone="warning" title="El programa quedará sin faenas">
          Marca arriba en cuáles se aplica. También puedes elegirlas después en el borrador, pero sin ellas no se puede enviar a revisión.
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
