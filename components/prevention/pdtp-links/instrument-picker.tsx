"use client"

import * as React from "react"
import Link from "next/link"
import { Check, MagnifyingGlass, Plus } from "@phosphor-icons/react"
import { searchPdtpInstrumentsAction } from "@/app/(app)/prevencion/pdtp/actions/instrument-links"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { PanelCloseButton } from "./panel-close-button"
import { cn, countOf } from "@/lib/utils"
import {
  samePdtpInstrument,
  type PdtpInstrumentKind,
  type PdtpInstrumentSummary,
} from "@/lib/services/pdtp/instrument-links-contract"
import { PdtpInstrumentCard } from "./instrument-card"
import { instrumentNoun } from "@/lib/prevention/pdtp/accreditation-preview"
import { kindKey } from "./labels"
import { settle } from "./use-action-data"

const PAGE_SIZE = 20
/** Lo que se espera antes de buscar al escribir: una petición por pausa, no una por tecla. */
const SEARCH_DEBOUNCE_MS = 250

type PickerProps = {
  connectorKey: string
  kinds: readonly PdtpInstrumentKind[]
  value: PdtpInstrumentSummary | null
  onChange: (value: PdtpInstrumentSummary | null) => void
  worksiteId?: string | null
  disabled?: boolean
  id?: string
  createHref?: string | null
  createLabel?: string
  /**
   * Embebe la búsqueda en el mismo panel en vez de abrir otro encima. Sin elección muestra la
   * lista; con elección, la tarjeta con «Cambiar», que vuelve a la lista. Es lo que usan los
   * paneles de vincular: una capa menos (el selector en panel aparte apilaba tres).
   */
  inline?: boolean
}

/** «curso», «plantilla de inspección»; con varias clases, «instrumento». */
function kindWord(kinds: readonly PdtpInstrumentKind[]): string {
  return instrumentNoun(kinds)
}

/**
 * Elegir el instrumento que acredita una actividad: un curso, una plantilla, un plan, un tipo
 * de documento. La lista vive en el servidor (puede haber cientos), así que el selector busca
 * ahí, con paginación («Cargar más»), en vez de traer todo al navegador.
 *
 * Sin elección es un solo botón; con elección, una tarjeta con «Cambiar» y «Quitar». El foco
 * vuelve siempre al control que abrió la lista (o a «Cambiar» si la elección lo reemplazó), así
 * que quien navega con teclado no pierde el lugar.
 */
export function PdtpInstrumentPicker({
  connectorKey,
  kinds,
  value,
  onChange,
  worksiteId = null,
  disabled = false,
  id,
  createHref = null,
  createLabel,
  inline = false,
}: PickerProps) {
  const [open, setOpen] = React.useState(false)
  const anchorRef = React.useRef<HTMLButtonElement>(null)
  const word = kindWord(kinds)

  if (inline) {
    return (
      <InlinePicker
        connectorKey={connectorKey}
        kinds={kinds}
        value={value}
        onChange={onChange}
        worksiteId={worksiteId}
        disabled={disabled}
        id={id}
        createHref={createHref}
        createLabel={createLabel}
        word={word}
      />
    )
  }

  function pick(instrument: PdtpInstrumentSummary) {
    onChange(instrument)
    setOpen(false)
  }

  return (
    <div>
      {value ? (
        <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
          <PdtpInstrumentCard instrument={value} showLinkCount={false}>
            <Button
              ref={anchorRef}
              id={id}
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              // El nombre accesible lo fija el propio control: un `<label for>` de quien lo usa en un
              // `Field` lo reemplazaría por el del campo y se perdería «Cambiar».
              aria-label={`Cambiar ${word}`}
              onClick={() => setOpen(true)}
            >
              Cambiar
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => onChange(null)}
              aria-label={`Quitar ${value.name}`}
            >
              Quitar
            </Button>
          </PdtpInstrumentCard>
        </div>
      ) : (
        <Button
          ref={anchorRef}
          id={id}
          type="button"
          variant="secondary"
          disabled={disabled}
          className="w-full justify-start font-normal"
          aria-haspopup="dialog"
          aria-label={`Elegir ${word}`}
          onClick={() => setOpen(true)}
        >
          <MagnifyingGlass size={14} aria-hidden />
          Elegir {word}
        </Button>
      )}

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          stableHeight
          onCloseAutoFocus={(event) => {
            // El control que abrió la lista pudo cambiar de forma (de «Elegir» a la tarjeta).
            event.preventDefault()
            anchorRef.current?.focus()
          }}
        >
          <SheetHeader>
            <div>
              <SheetTitle>Elegir {word}</SheetTitle>
              <SheetDescription>
                {kinds.length === 1
                  ? `Busca por código o nombre. Se toma ${kinds[0]!.eventLabel}.`
                  : `Busca por código o nombre. Cuenta ${kinds.map((kind) => kind.eventLabel).join(" o ")}.`}
              </SheetDescription>
            </div>
            <PanelCloseButton />
          </SheetHeader>
          <SheetBody>
            {open && (
              <PickerList
                connectorKey={connectorKey}
                kinds={kinds}
                worksiteId={worksiteId}
                selected={value}
                createHref={createHref}
                createLabel={createLabel}
                onPick={pick}
              />
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  )
}

type ListState = {
  items: PdtpInstrumentSummary[]
  page: number
  hasMore: boolean
  status: "loading" | "ready" | "loading-more" | "error"
  message: string
}

function PickerList({
  connectorKey,
  kinds,
  worksiteId,
  selected,
  createHref,
  createLabel,
  onPick,
  inputId,
  focusSearch = false,
}: {
  connectorKey: string
  kinds: readonly PdtpInstrumentKind[]
  worksiteId: string | null
  selected: PdtpInstrumentSummary | null
  createHref: string | null
  createLabel?: string
  onPick: (instrument: PdtpInstrumentSummary) => void
  inputId?: string
  /** Lleva el foco al buscador al montar (al volver a la lista con «Cambiar»). */
  focusSearch?: boolean
}) {
  const searchRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => { if (focusSearch) searchRef.current?.focus() }, [focusSearch])
  const [query, setQuery] = React.useState("")
  const [activeKind, setActiveKind] = React.useState(() => (kinds[0] ? kindKey(kinds[0]) : ""))
  const [state, setState] = React.useState<ListState>({ items: [], page: 1, hasMore: false, status: "loading", message: "" })
  const requestId = React.useRef(0)
  const word = kindWord(kinds)
  const kind = kinds.find((candidate) => kindKey(candidate) === activeKind) ?? kinds[0]
  // Primitivos y no el objeto: la lista de clases la arma quien llama y puede cambiar de
  // identidad en cada render sin cambiar de contenido; eso volvía a buscar sin motivo.
  const sourceType = kind?.sourceType
  const eventType = kind?.eventType

  const request = React.useCallback(async (page: number, mode: "replace" | "append") => {
    const id = ++requestId.current
    setState((previous) => ({
      ...previous,
      status: mode === "append" ? "loading-more" : "loading",
      message: "",
      items: mode === "replace" ? [] : previous.items,
    }))
    const result = await settle(() => searchPdtpInstrumentsAction({
      connectorKey,
      sourceType,
      eventType,
      query: query.trim() || undefined,
      page,
      pageSize: PAGE_SIZE,
      worksiteId,
    }))
    if (id !== requestId.current) return
    if (!result.ok) {
      setState((previous) => ({ ...previous, status: "error", message: result.message }))
      return
    }
    setState((previous) => ({
      items: mode === "append" ? [...previous.items, ...result.data.items] : result.data.items,
      page: result.data.page,
      hasMore: result.data.hasMore,
      status: "ready",
      message: "",
    }))
  }, [connectorKey, sourceType, eventType, query, worksiteId])

  React.useEffect(() => {
    const timer = window.setTimeout(() => { void request(1, "replace") }, query.trim() ? SEARCH_DEBOUNCE_MS : 0)
    return () => window.clearTimeout(timer)
  }, [request, query])

  React.useEffect(() => () => { requestId.current += 1 }, [])

  const loading = state.status === "loading"

  return (
    <div className="space-y-3">
      {kinds.length > 1 && (
        <SegmentedControl
          ariaLabel="Clase de instrumento"
          items={kinds.map((candidate) => ({
            key: kindKey(candidate),
            label: candidate.label,
            active: kindKey(candidate) === activeKind,
            onClick: () => setActiveKind(kindKey(candidate)),
          }))}
        />
      )}

      <Input
        ref={searchRef}
        id={inputId}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={`Buscar ${word}`}
        placeholder="Código o nombre"
      />

      {/* Anuncia el resultado sin robar el foco: quien escribe oye cuántos hay. */}
      <p role="status" aria-live="polite" className="sr-only">
        {loading ? "Buscando…" : state.status === "error" ? "" : countOf(state.items.length, "resultado", "resultados")}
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

      {state.status !== "error" && !loading && state.items.length === 0 && (
        <EmptyState
          compact
          title={query.trim() ? `Sin resultados para «${query.trim()}»` : "Todavía no hay ninguno"}
          description={query.trim()
            ? "Prueba con otro código o con parte del nombre."
            : "Créalo en su módulo y vuelve: aparecerá en esta lista."}
          action={createHref
            ? (
              <Button asChild size="sm" variant="secondary">
                <Link href={createHref}>
                  <Plus size={14} aria-hidden />
                  {createLabel ?? `Crear ${word}`}
                </Link>
              </Button>
            )
            : undefined}
        />
      )}

      {state.items.length > 0 && (
        <ul className="space-y-2">
          {state.items.map((instrument) => {
            const isSelected = selected ? samePdtpInstrument(selected.ref, instrument.ref) : false
            return (
              <li key={`${instrument.ref.sourceType}:${instrument.ref.sourceId}:${instrument.ref.eventType}`}>
                <button
                  type="button"
                  onClick={() => onPick(instrument)}
                  aria-current={isSelected ? "true" : undefined}
                  className={cn(
                    "w-full rounded-[var(--radius-lg)] border p-3 text-left transition-colors",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
                    isSelected
                      ? "border-[var(--color-primary)] bg-[var(--color-primary-tint)]"
                      : "border-[var(--color-border)] bg-[var(--color-surface)] hover:bg-[var(--color-surface-2)]",
                  )}
                >
                  <PdtpInstrumentCard instrument={instrument}>
                    {isSelected && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-primary-ink)]">
                        <Check size={14} weight="bold" aria-hidden />
                        Elegido
                      </span>
                    )}
                  </PdtpInstrumentCard>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {createHref && !loading && state.items.length > 0 && (
        <p className="text-sm text-[var(--color-text-muted)]">
          ¿No está en la lista?{" "}
          <Link href={createHref} className="font-medium text-[var(--color-primary-ink)] underline underline-offset-2 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">{createLabel ?? `Crear ${word}`}</Link>
        </p>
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

/**
 * La variante embebida: la lista de instrumentos vive en el panel de quien la usa. Al elegir, el
 * foco pasa a «Cambiar»; al pulsar «Cambiar», vuelve al buscador. Nunca queda sobre un control que
 * desapareció.
 */
function InlinePicker({
  connectorKey,
  kinds,
  value,
  onChange,
  worksiteId,
  disabled,
  id,
  createHref,
  createLabel,
  word,
}: {
  connectorKey: string
  kinds: readonly PdtpInstrumentKind[]
  value: PdtpInstrumentSummary | null
  onChange: (value: PdtpInstrumentSummary | null) => void
  worksiteId: string | null
  disabled: boolean
  id?: string
  createHref: string | null
  createLabel?: string
  word: string
}) {
  const changeRef = React.useRef<HTMLButtonElement>(null)
  const [returning, setReturning] = React.useState(false)
  const hadValue = React.useRef(Boolean(value))

  React.useEffect(() => {
    // Se acaba de elegir: el buscador desaparece y el foco pasa a la tarjeta.
    if (value && !hadValue.current) changeRef.current?.focus()
    hadValue.current = Boolean(value)
  }, [value])

  if (value) {
    return (
      <div className="rounded-[var(--radius-lg)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3">
        <PdtpInstrumentCard instrument={value} showLinkCount={false}>
          <Button
            ref={changeRef}
            id={id}
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            aria-label={`Cambiar ${word}`}
            onClick={() => { setReturning(true); onChange(null) }}
          >
            Cambiar
          </Button>
        </PdtpInstrumentCard>
      </div>
    )
  }

  return (
    <PickerList
      connectorKey={connectorKey}
      kinds={kinds}
      worksiteId={worksiteId}
      selected={null}
      createHref={createHref}
      createLabel={createLabel}
      onPick={onChange}
      inputId={id}
      focusSearch={returning}
    />
  )
}
