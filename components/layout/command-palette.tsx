"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import type { Session } from "next-auth"
import { useQuery } from "@tanstack/react-query"
import {
  Dialog, DialogContent, DialogTitle,
} from "@/components/ui/dialog"
import { VisuallyHidden } from "@radix-ui/react-visually-hidden"
import { MagnifyingGlass, ArrowElbowDownLeft } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"
import { NAV_ICONS } from "./nav-icons"
import { flattenNavTargets, navTargetContext, type NavTarget } from "./nav-items"
import { OPEN_COMMAND_PALETTE_EVENT, consumePendingOpen } from "./command-palette-events"
import { startNavigationProgress } from "./navigation-progress"
import { navTransition } from "@/lib/navigation/transition-types"
import { VEHICLE_FICHA_AREA_ROUTES, vehicleFichaHref } from "@/lib/routing/vehicle-ficha"
import { looksLikeVehicleCode, searchVehicles, type VehicleSearchEntry } from "@/lib/fleet/vehicle-search"

function normalize(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
}

const AREA_ROUTES = new Set(Object.values(VEHICLE_FICHA_AREA_ROUTES))

async function fetchEquipos(): Promise<VehicleSearchEntry[]> {
  const response = await fetch("/api/apps/equipos")
  if (!response.ok) throw new Error("No se pudo consultar los equipos")
  return ((await response.json()) as { vehicles?: VehicleSearchEntry[] }).vehicles ?? []
}

type PaletteResult = NavTarget & { detail?: string; context?: string }

interface CodeShortcut {
  pattern:    RegExp
  href:       (q: string) => string
  label:      (q: string) => string
  areaLabel:  string
  groupLabel?: string
  iconName:   string
  /**
   * Href del destino del menú que la persona tiene que ver para que se le ofrezca el atajo: `targets` ya viene
   * filtrado por permiso y por módulos y submódulos habilitados, así que el atajo no se ofrece a quien no ve la lista.
   * Sin él, el atajo se ofrece a todos (Solicitudes y Compras, como antes).
   */
  requiresTarget?: string
}

const upperFolio = (q: string) => q.trim().toUpperCase()
/** Los folios de Mantención los resuelve el servidor (`/mantencion/ir`): vuelve a aplicar permiso y alcance por faena. */
const mantFolioHref = (q: string) => `/mantencion/ir?folio=${encodeURIComponent(upperFolio(q))}`

// When the user types a record code prefix, inject a direct "jump to list filtered"
// result so they can land on that record without knowing which page to go to.
// Los folios de Mantención exigen el guion y algo después (`OT-…`): sin eso «ot» o «np» son pedazos de palabras
// que la persona está escribiendo para buscar una pantalla.
const CODE_SHORTCUTS: CodeShortcut[] = [
  {
    pattern:   /^sol/i,
    href:      (q) => `/solicitudes?q=${encodeURIComponent(upperFolio(q))}`,
    label:     (q) => `Buscar "${upperFolio(q)}" en Solicitudes`,
    areaLabel: "Adquisiciones",
    iconName:  "ClipboardText",
  },
  {
    pattern:   /^oc/i,
    href:      (q) => `/compras?q=${encodeURIComponent(upperFolio(q))}`,
    label:     (q) => `Buscar "${upperFolio(q)}" en Compras`,
    areaLabel: "Adquisiciones",
    iconName:  "ShoppingCart",
  },
  {
    pattern:        /^ot-\S/i,
    href:           mantFolioHref,
    label:          (q) => `Abrir la orden de trabajo ${upperFolio(q)}`,
    areaLabel:      "Control operacional",
    groupLabel:     "Mantención",
    iconName:       "Wrench",
    requiresTarget: "/mantencion/ot",
  },
  {
    // `MP-` (preventiva) y `MC-` (correctiva) son registros firmados.
    pattern:        /^m[pc]-\S/i,
    href:           mantFolioHref,
    label:          (q) => `Abrir el registro firmado ${upperFolio(q)}`,
    areaLabel:      "Control operacional",
    groupLabel:     "Mantención",
    iconName:       "ClipboardText",
    requiresTarget: "/mantencion/registros",
  },
  {
    pattern:        /^np-\S/i,
    href:           mantFolioHref,
    label:          (q) => `Abrir la nota de pedido ${upperFolio(q)}`,
    areaLabel:      "Control operacional",
    groupLabel:     "Mantención",
    iconName:       "Tray",
    requiresTarget: "/mantencion/notas-pedido",
  },
]

/** Los atajos de folio que se le ofrecen a quien escribió `raw`, según los destinos del menú que ve. */
export function codeShortcutsFor(raw: string, targets: readonly Pick<NavTarget, "href">[]): NavTarget[] {
  const typed = raw.trim()
  return CODE_SHORTCUTS
    .filter((shortcut) => shortcut.pattern.test(typed))
    .filter((shortcut) => !shortcut.requiresTarget || targets.some((target) => target.href === shortcut.requiresTarget))
    .map((shortcut) => ({ href: shortcut.href(typed), label: shortcut.label(typed), areaLabel: shortcut.areaLabel, groupLabel: shortcut.groupLabel, iconName: shortcut.iconName }))
}

export function CommandPalette({ session, enabledModuleIds, disabledSubmoduleHrefs }: {
  session: Session
  enabledModuleIds?: string[]
  disabledSubmoduleHrefs?: string[]
}) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [active, setActive] = React.useState(0)
  const listRef = React.useRef<HTMLUListElement>(null)
  const listId = React.useId()
  const optionId = (index: number) => `${listId}-opt-${index}`

  const enabledSet = React.useMemo(
    () => (enabledModuleIds ? new Set(enabledModuleIds) : undefined),
    [enabledModuleIds],
  )
  const disabledSet = React.useMemo(
    () => (disabledSubmoduleHrefs ? new Set(disabledSubmoduleHrefs) : undefined),
    [disabledSubmoduleHrefs],
  )
  const targets = React.useMemo(
    () => flattenNavTargets(session, enabledSet, disabledSet),
    [session, enabledSet, disabledSet],
  )
  const canOpenVehicles = targets.some((target) => AREA_ROUTES.has(target.href))
  const vehiclesQuery = useQuery({
    queryKey: ["apps", "equipos"],
    queryFn: fetchEquipos,
    enabled: open && canOpenVehicles,
    staleTime: 5 * 60_000,
  })
  const vehicles = vehiclesQuery.data

  const results: PaletteResult[] = React.useMemo(() => {
    const raw = query.trim()
    const q = normalize(raw)
    const navResults = q
      ? targets.filter((t) => normalize(t.label).includes(q) || normalize(navTargetContext(t)).includes(q))
      : targets

    if (!raw) return navResults

    const vehicleResults: PaletteResult[] = vehicles
      ? searchVehicles(vehicles, raw).map((entry) => ({
          label: entry.label,
          detail: [entry.description, entry.plate !== entry.label ? entry.plate : null].filter(Boolean).join(" · "),
          context: entry.retired ? "Dado de baja" : entry.worksiteName,
          href: vehicleFichaHref(entry.id),
          areaLabel: "Control operacional",
          iconName: "Truck",
        }))
      : []

    // Primero los equipos, luego los atajos de folio (SOL-, OC-, OT-, MP-, MC-, NP-) y las páginas.
    return [...vehicleResults, ...codeShortcutsFor(raw, targets), ...navResults]
  }, [targets, query, vehicles])

  // Global hotkey + imperative open (el botón «Ir a…» de la barra superior dispara el evento)
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    function onOpen() { consumePendingOpen(); setOpen(true) }
    window.addEventListener("keydown", onKey)
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpen)
    // Un toque en el botón antes de que este fragmento cargara quedó anotado: se atiende al montar.
    if (consumePendingOpen()) setOpen(true)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpen)
    }
  }, [])

  React.useEffect(() => {
    if (open) { setQuery(""); setActive(0) }
  }, [open])

  function go(target: NavTarget | undefined) {
    if (!target) return
    setOpen(false)
    // `router.push` no pasa por un clic en un enlace: la barra se arranca a mano.
    startNavigationProgress()
    router.push(target.href, { transitionTypes: navTransition("navegar") })
  }

  function onInputKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, results.length - 1)) }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    else if (e.key === "Enter") { e.preventDefault(); go(results[active]) }
  }

  React.useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" })
  }, [active])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        // Anclada arriba: `DialogContent` centra con márgenes, y centrada saltaba de lugar cada vez que cambiaba la cantidad de resultados.
        className="mt-[12vh] z-[61] w-[min(36rem,calc(100vw-2rem))] max-w-none p-0 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--color-border)] shadow-[var(--shadow-lg)] [&>button:last-child]:hidden"
        aria-describedby={undefined}
      >
        <VisuallyHidden>
          <DialogTitle>Buscar y navegar</DialogTitle>
        </VisuallyHidden>

          <div className="flex items-center gap-1 border-b border-[var(--color-border)] px-4">
            <MagnifyingGlass size={18} className="shrink-0 text-(--color-text-subtle)" />
            <input
              autoFocus
              value={query}
              // Reiniciar el resaltado aquí (y no en un efecto sobre `query`)
              // evita un frame en que la fila resaltada apunta a otro resultado.
              onChange={(e) => { setQuery(e.target.value); setActive(0) }}
              onKeyDown={onInputKey}
              placeholder={canOpenVehicles
                ? "Página, folio (OT-, SOL-, OC-…) o equipo (KA-140)"
                : "Ir a... o escribe un folio (SOL-, OC-, OT-, MP-, MC-, NP-)"}
              aria-label="Buscar páginas"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={results.length > 0 ? optionId(active) : undefined}
              autoComplete="off"
              spellCheck={false}
              className="focus-ring-inset h-12 flex-1 rounded-lg bg-transparent px-2 text-base text-(--color-text) placeholder:text-(--color-text-subtle)"
            />
            <kbd className="hidden shrink-0 rounded border border-[var(--color-border)] px-1.5 py-0.5 font-mono text-2xs text-(--color-text-subtle) sm:block">esc</kbd>
          </div>

          {results.length > 0 && (
            <p role="status" className="sr-only">
              {results.length} {results.length === 1 ? "resultado" : "resultados"}.
            </p>
          )}

          {results.length === 0 ? (
            <p role="status" className="px-4 py-8 text-center text-sm text-(--color-text-muted)">
              {looksLikeVehicleCode(query.trim()) && vehiclesQuery.isLoading
                ? "Buscando equipos…"
                : looksLikeVehicleCode(query.trim()) && vehiclesQuery.isError
                  ? "No se pudo buscar equipos. Inténtalo de nuevo."
                  : `Sin resultados para “${query}”.`}
            </p>
          ) : (
            <ul ref={listRef} id={listId} role="listbox" aria-label="Resultados" className="max-h-[min(24rem,60vh)] overflow-y-auto p-2">
              {results.map((t, i) => {
                const Icon = NAV_ICONS[t.iconName]
                const isActive = i === active
                return (
                  <li key={`${t.href}-${t.label}`} role="option" id={optionId(i)} aria-selected={isActive}>
                    <button
                      type="button"
                      tabIndex={-1}
                      data-active={isActive}
                      onMouseMove={() => setActive(i)}
                      onClick={() => go(t)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-[var(--radius-md)] px-3 py-2.5 text-left transition-colors duration-(--duration-fast)",
                        isActive ? "bg-[var(--color-primary-tint)]" : "hover:bg-surface-2",
                      )}
                    >
                      {Icon && <Icon size={18} className={cn("shrink-0", isActive ? "text-(--color-primary)" : "text-(--color-text-muted)")} />}
                      <span title={t.detail ? `${t.label} · ${t.detail}` : t.label} className="min-w-0 flex-1 truncate text-sm font-medium text-(--color-text)">
                        <span className={cn(t.context !== undefined && "font-mono tabular-nums")}>{t.label}</span>
                        {t.detail && (
                          <>
                            {" "}
                            <span className="font-normal text-(--color-text-muted)">{t.detail}</span>
                          </>
                        )}
                      </span>
                      <span className="shrink-0 text-xs text-(--color-text-subtle)">{t.context ?? navTargetContext(t)}</span>
                      {isActive && <ArrowElbowDownLeft size={14} className="shrink-0 text-(--color-text-faint)" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
      </DialogContent>
    </Dialog>
  )
}
