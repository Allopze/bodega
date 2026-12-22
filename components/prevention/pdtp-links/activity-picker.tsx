"use client"

import * as React from "react"
import { Check } from "@phosphor-icons/react"
import { searchPdtpActivitiesForInstrumentAction } from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn, codeYear, countOf } from "@/lib/utils"
import { pdtpProgramStatusLabel } from "@/lib/prevention/pdtp"
import {
  PDTP_LINK_STATES,
  PDTP_LINK_STATE_LABELS,
  type PdtpActivityCandidate,
  type PdtpInstrumentRef,
  type PdtpLinkState,
} from "@/lib/services/pdtp/instrument-links-contract"
import { PdtpLinkStateBadge } from "./link-state-badge"
import { ALL_WORKSITES_LABEL, programLabel } from "./labels"
import { settle } from "./use-action-data"

const PAGE_SIZE = 20
const SEARCH_DEBOUNCE_MS = 250
/** Radix no admite `value=""` en un ítem: este centinela es «sin filtro». */
const ANY = "_all"

type Props = {
  instrument: PdtpInstrumentRef
  value: PdtpActivityCandidate | null
  onChange: (value: PdtpActivityCandidate | null) => void
  defaultYear?: number
  defaultWorksiteId?: string | null
  id?: string
}

type ListState = {
  items: PdtpActivityCandidate[]
  page: number
  hasMore: boolean
  status: "loading" | "ready" | "loading-more" | "error"
  message: string
}

/**
 * Elegir la actividad del programa que un instrumento va a acreditar.
 *
 * La lista sale del servidor (año, programa, faena, texto y estado) y se ordena para que lo
 * útil quede arriba: las actividades compatibles que aún no tienen instrumento primero y, al
 * final, las que no admiten este instrumento. Estas últimas se ven pero no se pueden elegir, y
 * dicen por qué: esconderlas dejaba a la persona buscando una actividad que «no existe».
 *
 * Es una lista de selección única (`radiogroup`): las flechas mueven la elección y la elegida
 * se marca con un punto, no sólo con color.
 */
export function PdtpActivityPicker({ instrument, value, onChange, defaultYear, defaultWorksiteId = null, id }: Props) {
  const baseYear = defaultYear ?? codeYear()
  const [query, setQuery] = React.useState("")
  const [year, setYear] = React.useState(String(baseYear))
  const [stateFilter, setStateFilter] = React.useState<PdtpLinkState | typeof ANY>(ANY)
  const [programId, setProgramId] = React.useState(ANY)
  const [worksiteId, setWorksiteId] = React.useState(defaultWorksiteId ?? ANY)
  const [state, setState] = React.useState<ListState>({ items: [], page: 1, hasMore: false, status: "loading", message: "" })
  // Las opciones de programa y faena salen de lo que ya se vio: el servidor no expone un
  // catálogo aparte, y una lista que se acorta al filtrar no debe quitarse opciones a sí misma.
  const [programOptions, setProgramOptions] = React.useState<Record<string, string>>({})
  const [worksiteOptions, setWorksiteOptions] = React.useState<Record<string, string>>({})
  const requestId = React.useRef(0)
  const groupName = React.useId()

  const sourceType = instrument.sourceType
  const sourceId = instrument.sourceId
  const eventType = instrument.eventType

  const request = React.useCallback(async (page: number, mode: "replace" | "append") => {
    const id = ++requestId.current
    setState((previous) => ({
      ...previous,
      status: mode === "append" ? "loading-more" : "loading",
      message: "",
      items: mode === "replace" ? [] : previous.items,
    }))
    const result = await settle(() => searchPdtpActivitiesForInstrumentAction({
      instrument: { sourceType, sourceId, eventType },
      year: year === ANY ? null : Number(year),
      programId: programId === ANY ? null : programId,
      worksiteId: worksiteId === ANY ? null : worksiteId,
      query: query.trim() || null,
      state: stateFilter === ANY ? "all" : stateFilter,
      page,
      pageSize: PAGE_SIZE,
    }))
    if (id !== requestId.current) return
    if (!result.ok) {
      setState((previous) => ({ ...previous, status: "error", message: result.message }))
      return
    }
    const fresh = result.data.items
    setProgramOptions((previous) => {
      const next = { ...previous }
      for (const item of fresh) next[item.programId] = `${programLabel(item.programYear, item.programVersion)} · ${pdtpProgramStatusLabel(item.programStatus)}`
      return next
    })
    setWorksiteOptions((previous) => {
      const next = { ...previous }
      for (const item of fresh) for (const worksite of item.worksites ?? []) next[worksite.id] = worksite.name
      return next
    })
    setState((previous) => ({
      items: mode === "append" ? [...previous.items, ...fresh] : fresh,
      page: result.data.page,
      hasMore: result.data.hasMore,
      status: "ready",
      message: "",
    }))
  }, [sourceType, sourceId, eventType, year, programId, worksiteId, query, stateFilter])

  React.useEffect(() => {
    const timer = window.setTimeout(() => { void request(1, "replace") }, query.trim() ? SEARCH_DEBOUNCE_MS : 0)
    return () => window.clearTimeout(timer)
  }, [request, query])

  React.useEffect(() => () => { requestId.current += 1 }, [])

  // Lo útil primero: compatibles sin instrumento, luego el resto de compatibles, al final las que no admiten este instrumento.
  const ordered = React.useMemo(() => {
    const rank = (candidate: PdtpActivityCandidate) => {
      if (!candidate.compatible) return 2
      return candidate.alreadyLinked || candidate.state === "configured" ? 1 : 0
    }
    return state.items
      .map((candidate, index) => ({ candidate, index }))
      .sort((a, b) => rank(a.candidate) - rank(b.candidate) || a.index - b.index)
      .map(({ candidate }) => candidate)
  }, [state.items])

  const extraFilters = (programId !== ANY ? 1 : 0) + (worksiteId !== ANY ? 1 : 0)
  const loading = state.status === "loading"
  const years = [baseYear + 1, baseYear, baseYear - 1]

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_12rem]">
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label="Buscar actividad"
          placeholder="N° o parte del título"
        />
        <Select value={year} onValueChange={setYear}>
          <SelectTrigger aria-label="Año del programa"><SelectValue placeholder="Año" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Todos los años</SelectItem>
            {years.map((option) => <SelectItem key={option} value={String(option)}>{option}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={stateFilter} onValueChange={(next) => setStateFilter(next as PdtpLinkState | typeof ANY)}>
          <SelectTrigger aria-label="Estado de la actividad"><SelectValue placeholder="Estado" /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Todos los estados</SelectItem>
            {PDTP_LINK_STATES.map((option) => <SelectItem key={option} value={option}>{PDTP_LINK_STATE_LABELS[option]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <details className="group rounded-[var(--radius-md)] border border-[var(--color-border)] px-3 py-2 text-sm">
        <summary className="inline-flex min-h-6 cursor-pointer select-none items-center text-[var(--color-text-muted)] pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
          Más filtros{extraFilters > 0 ? ` (${extraFilters})` : ""}
        </summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <Select value={programId} onValueChange={setProgramId}>
            <SelectTrigger aria-label="Filtrar por programa"><SelectValue placeholder="Programa" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>Todos los programas</SelectItem>
              {Object.entries(programOptions).map(([optionId, label]) => <SelectItem key={optionId} value={optionId}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={worksiteId} onValueChange={setWorksiteId}>
            <SelectTrigger aria-label="Filtrar por faena"><SelectValue placeholder="Faena" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ANY}>{ALL_WORKSITES_LABEL}</SelectItem>
              {Object.entries(worksiteOptions).map(([optionId, name]) => <SelectItem key={optionId} value={optionId}>{name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </details>

      <p role="status" aria-live="polite" className="sr-only">
        {loading ? "Buscando…" : state.status === "error" ? "" : countOf(ordered.length, "actividad", "actividades")}
      </p>

      {state.status === "error" && (
        <div role="alert" className="rounded-[var(--radius-lg)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-3 text-sm text-[var(--color-danger-ink)]">
          <p>{state.message}</p>
          <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => { void request(1, "replace") }}>
            Reintentar
          </Button>
        </div>
      )}

      {loading && <p aria-hidden className="py-6 text-center text-sm text-[var(--color-text-subtle)]">Buscando…</p>}

      {state.status !== "error" && !loading && ordered.length === 0 && (
        <EmptyState
          compact
          title="No hay actividades con estos filtros"
          description="Prueba con otro año o quita los filtros. Un programa sin actividades de este submódulo no aparece aquí."
        />
      )}

      {ordered.length > 0 && (
        <div
          role="radiogroup"
          id={id}
          aria-label={id ? undefined : "Actividades del programa"}
          aria-labelledby={id ? `${id}-label` : undefined}
          className="space-y-2"
        >
          {ordered.map((candidate) => {
            const checked = value?.activityId === candidate.activityId
            const disabled = !candidate.compatible
            return (
              <div key={candidate.activityId}>
                <label
                  className={cn(
                    "flex items-start gap-3 rounded-[var(--radius-lg)] border p-3 transition-colors",
                    "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--color-primary)]",
                    disabled
                      ? "cursor-not-allowed border-[var(--color-border)] bg-[var(--color-surface-2)]"
                      : "cursor-pointer hover:bg-[var(--color-surface-2)]",
                    checked && "border-[var(--color-primary)] bg-[var(--color-primary-tint)] hover:bg-[var(--color-primary-tint)]",
                    !checked && !disabled && "border-[var(--color-border)] bg-[var(--color-surface)]",
                  )}
                >
                  <input
                    type="radio"
                    name={groupName}
                    className="peer sr-only"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => { if (!disabled) onChange(candidate) }}
                  />
                  <span
                    aria-hidden
                    className={cn(
                      "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border",
                      checked
                        ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
                        : "border-[var(--color-border-control)] bg-[var(--color-surface)]",
                    )}
                  >
                    {checked && <Check size={10} weight="bold" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-mono text-xs text-[var(--color-text-subtle)]">N°{candidate.n}</span>
                      <span className="text-sm font-medium text-[var(--color-text)]">{candidate.title}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">
                      {programLabel(candidate.programYear, candidate.programVersion)} · {pdtpProgramStatusLabel(candidate.programStatus)}
                      {" · "}
                      {candidate.worksites === null ? ALL_WORKSITES_LABEL : candidate.worksites.map((worksite) => worksite.name).join(", ")}
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      {/* Una incompatible no «está pendiente» de nada: sólo se dice por qué no se puede elegir. */}
                      {candidate.compatible && <PdtpLinkStateBadge state={candidate.state} />}
                      {candidate.compatible && candidate.alreadyLinked && <MetaBadge meta={{ label: "Ya vinculada", variant: "info" }} size="sm" />}
                      {disabled && candidate.incompatibleReason && (
                        <span className="text-xs text-[var(--color-text-muted)]">{candidate.incompatibleReason}</span>
                      )}
                    </span>
                  </span>
                </label>
              </div>
            )
          })}
        </div>
      )}

      {state.hasMore && (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={state.status === "loading-more"}
            onClick={() => { void request(state.page + 1, "append") }}
          >
            Cargar más
          </Button>
        </div>
      )}
    </div>
  )
}
