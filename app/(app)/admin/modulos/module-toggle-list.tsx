"use client"

import { useActionState, useEffect, useId, useState } from "react"
import { CaretRight } from "@phosphor-icons/react"
import { useSafeShellHeader } from "@/components/layout/header-context"
import { toast } from "@/lib/toast"
import { cn, countOf } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Switch } from "@/components/ui/switch"
import {
  toggleModuleAction,
  toggleSubmoduleAction,
} from "./actions"

interface SubmoduleToggle {
  label:    string
  href:     string
  enabled:  boolean
  permissions?: readonly string[]
}

interface ModuleToggle {
  id:          string
  label:       string
  enabled:     boolean
  submodules:  SubmoduleToggle[]
}

interface ModuleToggleListProps {
  moduleToggles: ModuleToggle[]
}

const INITIAL_STATE = { ok: false, message: undefined as string | undefined }

/** Minúsculas y sin tildes: «Analítica» encuentra «analitica». */
function normalize(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
}

/** Un submódulo que se llama igual que su módulo es la pantalla principal del módulo: así se rotula. */
function submoduleName(mod: ModuleToggle, sub: SubmoduleToggle): string {
  return normalize(sub.label) === normalize(mod.label) ? "Pantalla principal" : sub.label
}

export function ModuleToggleList({ moduleToggles }: ModuleToggleListProps) {
  // El buscador es el del TopBar («Filtrar en esta página…»): la regla de páginas no permite otro dentro del contenido.
  const { searchQuery } = useSafeShellHeader()
  const query = normalize(searchQuery)
  const enabledCount = moduleToggles.filter((m) => m.enabled).length

  if (moduleToggles.length === 0) {
    return (
      <div className="rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-8 text-center">
        <p className="text-sm text-[var(--color-text-muted)]">
          No hay módulos registrados en el sistema.
        </p>
      </div>
    )
  }

  // Con búsqueda, un módulo se queda si su nombre o el de alguno de sus submódulos calza; si calza el del
  // módulo se muestran todos sus submódulos, y si sólo calzan algunos, sólo esos.
  const visible = moduleToggles
    .map((mod) => {
      if (!query) return { mod, submodules: mod.submodules }
      if (normalize(mod.label).includes(query)) return { mod, submodules: mod.submodules }
      const matching = mod.submodules.filter((sub) => normalize(submoduleName(mod, sub)).includes(query))
      return matching.length > 0 ? { mod, submodules: matching } : null
    })
    .filter((entry): entry is { mod: ModuleToggle; submodules: SubmoduleToggle[] } => entry !== null)

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 px-1">
        <span className="text-sm text-[var(--color-text-muted)]">
          {enabledCount} de {moduleToggles.length} módulos activos
        </span>
        <div className="h-3 w-px bg-[var(--color-border)]" aria-hidden />
        <span className="text-xs text-[var(--color-text-faint)]">
          Los cambios surten efecto inmediato en navegación y operación
        </span>
      </div>

      {visible.length === 0 ? (
        <p role="status" className="rounded-[var(--radius-xl)] border border-dashed border-[var(--color-border)] px-5 py-8 text-center text-sm text-[var(--color-text-muted)]">
          Ningún módulo ni pantalla coincide con «{searchQuery.trim()}».
        </p>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
          {visible.map(({ mod, submodules }) => (
            <ModuleCard key={mod.id} mod={mod} submodules={submodules} forceOpen={query !== ""} />
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Apagar un módulo lo retira de la navegación y bloquea su operación para **todos** los usuarios, y el
 * interruptor lo hacía en un gesto, sin decir qué se llevaba por delante. La
 * confirmación no pide "¿estás seguro?": nombra las pantallas que van a
 * desaparecer, que es la única información con la que se puede decidir.
 *
 * Encender no se confirma a propósito: no retira nada y se deshace con el mismo
 * interruptor. Tampoco se ofrece "Deshacer" en el toast — el rollback real es
 * volver a pulsar, y prometer un undo que no es transaccional es exactamente lo
 * que esta pantalla vino a dejar de hacer.
 */
function disableImpact(labels: string[]): string {
  if (labels.length === 0) {
    return "Dejará de aparecer y sus rutas, acciones y automatizaciones quedarán inactivas para todos los usuarios, incluidos los administradores."
  }
  const shown = labels.slice(0, 4).join(", ")
  const rest = labels.length > 4 ? ` y ${labels.length - 4} más` : ""
  return `Se ocultarán y bloquearán ${countOf(labels.length, "pantalla")} para todos los usuarios, incluidos los administradores: ${shown}${rest}. Sus rutas, acciones y automatizaciones quedarán inactivas.`
}

/**
 * Un módulo con sus submódulos plegados: la lista completa mide miles de píxeles y la mayoría de las veces se
 * necesita un solo interruptor. Con una búsqueda activa se abre sola, para ver lo que calzó.
 */
function ModuleCard({
  mod,
  submodules,
  forceOpen,
}: {
  mod: ModuleToggle
  /** Los que se muestran: todos, o sólo los que calzan con la búsqueda. */
  submodules: SubmoduleToggle[]
  forceOpen: boolean
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const panelId = useId()
  const [state, formAction, isPending] = useActionState(
    async () => toggleModuleAction(mod.id, !mod.enabled),
    INITIAL_STATE,
  )

  useEffect(() => {
    if (state.ok) {
      toast.success(state.message ?? "Módulo actualizado")
    } else if (state.message) {
      toast.error(state.message)
    }
  }, [state])

  function requestToggle() {
    if (mod.enabled) setConfirmOpen(true)
    else formAction()
  }

  function confirmDisable() {
    setConfirmOpen(false)
    formAction()
  }

  const enabledSubmodules = mod.submodules.filter((s) => s.enabled).length
  const expandable = mod.submodules.length > 0
  const open = expandable && (userOpen || forceOpen)

  const summary = (
    <>
      <span className="flex items-center gap-2">
        <span className={cn(
          "text-sm font-semibold",
          mod.enabled ? "text-[var(--color-text)]" : "text-[var(--color-text-muted)]",
        )}>
          {mod.label}
        </span>
        {/* El identificador técnico (`purchasing`, `traceability`) se retiró: cada módulo ya tiene nombre
            propio. «Activo» tampoco se repite en cada tarjeta (el interruptor ya lo dice): sólo se marca el
            módulo apagado. */}
        {!mod.enabled && <Badge variant="neutral" size="sm">Desactivado</Badge>}
      </span>
      <span className="mt-0.5 block text-xs font-normal text-[var(--color-text-subtle)]">
        {expandable
          ? `${countOf(mod.submodules.length, "submódulo")} · ${countOf(enabledSubmodules, "activo")}`
          : "Sin submódulos"}
      </span>
    </>
  )

  return (
    <section
      // El identificador ya no se pinta; sigue siendo el ancla estable con la
      // que las pruebas distinguen dos tarjetas de nombre parecido.
      data-module-id={mod.id}
      className={cn(
        "rounded-[var(--radius-xl)] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[var(--shadow-card)] transition-opacity duration-[var(--duration-fast)]",
        !mod.enabled && "opacity-70",
      )}
    >
      {/* Module header */}
      <div className="flex items-center gap-3 px-4 py-3">
        <h3 className="min-w-0 flex-1">
          {expandable ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setUserOpen((current) => !current)}
              className="flex w-full min-w-0 items-center gap-2 rounded-[var(--radius)] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
            >
              <CaretRight
                size={14}
                aria-hidden="true"
                className={cn("shrink-0 text-[var(--color-text-subtle)] transition-transform duration-[var(--duration-fast)]", open && "rotate-90")}
              />
              <span className="min-w-0">{summary}</span>
            </button>
          ) : (
            <span className="block pl-[22px]">{summary}</span>
          )}
        </h3>

        <Switch
          checked={mod.enabled}
          disabled={isPending}
          label={`${mod.enabled ? "Desactivar" : "Activar"} módulo ${mod.label}`}
          onCheckedChange={requestToggle}
        />
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Desactivar ${mod.label}`}
        description={disableImpact(mod.submodules.filter((s) => s.enabled).map((s) => s.label))}
        confirmLabel="Desactivar módulo"
        variant="warning"
        loading={isPending}
        onConfirm={confirmDisable}
      />

      {/* Submodules */}
      {expandable && (
        <div
          id={panelId}
          hidden={!open}
          className={cn(
            "border-t border-[var(--color-border)] divide-y divide-[var(--color-border)]",
            !mod.enabled && "pointer-events-none opacity-50",
          )}
        >
          {submodules.map((sub) => (
            <SubmoduleRow
              key={sub.href}
              moduleId={mod.id}
              name={submoduleName(mod, sub)}
              sub={sub}
              moduleEnabled={mod.enabled}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function SubmoduleRow({
  moduleId,
  name,
  sub,
  moduleEnabled,
}: {
  moduleId: string
  /** El nombre con que se muestra: «Pantalla principal» si se llama igual que su módulo. */
  name: string
  sub: SubmoduleToggle
  moduleEnabled: boolean
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [state, formAction, isPending] = useActionState(
    async () => toggleSubmoduleAction(moduleId, sub.href, !sub.enabled),
    INITIAL_STATE,
  )

  useEffect(() => {
    if (state.ok) {
      toast.success(state.message ?? "Submódulo actualizado")
    } else if (state.message) {
      toast.error(state.message)
    }
  }, [state])

  function requestToggle() {
    if (sub.enabled) setConfirmOpen(true)
    else formAction()
  }

  return (
    <div className="flex items-center gap-3 px-4 py-2.5 pl-8">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={cn(
            "text-sm",
            sub.enabled ? "text-[var(--color-text)]" : "text-[var(--color-text-muted)]",
          )}>
            {name}
          </span>
          {/* Sólo la excepción se marca: casi todas las pantallas están visibles y piden un permiso, y repetirlo
              en cada fila no informaba nada. La ruta cruda (`/prevencion/pdtp/nuevo`) tampoco se muestra. */}
          {!sub.enabled && <Badge variant="neutral" size="sm">Oculta para todos</Badge>}
        </div>
      </div>

      <Switch
        checked={sub.enabled}
        disabled={isPending || !moduleEnabled}
        label={`${sub.enabled ? "Desactivar" : "Activar"} ${sub.label}`}
        onCheckedChange={requestToggle}
      />

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Ocultar ${sub.label}`}
        description="La pantalla dejará de aparecer y sus rutas, acciones y endpoints quedarán inactivos para todos los usuarios, incluidos los administradores."
        confirmLabel="Ocultar pantalla"
        variant="warning"
        loading={isPending}
        onConfirm={() => { setConfirmOpen(false); formAction() }}
      />
    </div>
  )
}
