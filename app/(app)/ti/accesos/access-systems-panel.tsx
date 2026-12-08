"use client"

import * as React from "react"
import { toast } from "@/lib/toast"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { keptValues } from "@/lib/validation/action-values"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Field, FieldGroup } from "@/components/ui/field"
import { INITIAL_STATE, type ActionState } from "@/lib/form-state"
import { useOperation } from "@/lib/hooks/use-operation"
import { Plus } from "@phosphor-icons/react"
import { createAccessSystemAction, toggleAccessSystemAction } from "./actions"
import {
  Sheet, SheetContent, SheetHeader, SheetBody, SheetFooter,
  SheetTitle, SheetDescription, SheetCloseButton,
} from "@/components/admin/sheet"
import { SubmitButton } from "@/components/ui/submit-button"

interface SystemRow {
  id: string
  name: string
  description: string | null
  isActive: boolean
  accessCount: number
}

/**
 * Acción de página "Nuevo sistema" (`PageHeader.actions`, pestaña Sistemas).
 * Antes el botón vivía dentro del panel, junto a un título que repetía el de la
 * pestaña; las acciones que operan sobre toda la lista van en el encabezado.
 */
export function NewSystemCta() {
  const [open, setOpen] = React.useState(false)

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus size={14} className="mr-1.5" /> Nuevo sistema
      </Button>
      <Sheet open={open} onOpenChange={(v) => { if (!v) setOpen(false) }}>
        <SheetContent className="sm:max-w-md">
          {/* Formulario aparte, dentro del contenido que Radix desmonta al cerrar: cada apertura parte de cero y no
              de lo que se rechazó la vez anterior (revisión 2026-12-06). */}
          <NewSystemForm onDone={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  )
}

function NewSystemForm({ onDone }: { onDone: () => void }) {
  const [state, formAction] = useFormAction<ActionState>(async (prev, formData) => {
    const result = await createAccessSystemAction(prev, formData)
    if (result.ok) {
      toast.success(result.message ?? "Sistema creado")
      onDone()
    } else if (result.message && !result.fieldErrors) toast.error(result.message)
    return result
  }, { initialState: INITIAL_STATE, keep: ["name", "description"] })
  const kept = keptValues(state)

  return (
    <form action={formAction} className="flex flex-col flex-1 min-h-0">
      <SheetHeader>
        <div>
          <SheetTitle>Nuevo sistema</SheetTitle>
          <SheetDescription>Un sistema o aplicación al que los trabajadores pueden tener acceso.</SheetDescription>
        </div>
        <SheetCloseButton />
      </SheetHeader>
      <SheetBody className="space-y-4">
        {state.message && !state.ok && !state.fieldErrors && (
          <p className="text-sm text-[var(--color-danger-ink)]" role="alert">{state.message}</p>
        )}
        <FieldGroup>
          <Field label="Nombre" required error={state.fieldErrors?.name?.[0]}>
            <Input name="name" maxLength={80} defaultValue={kept("name")} placeholder="Microsoft 365, VPN, Chipax…" />
          </Field>
          <Field label="Descripción">
            <Textarea name="description" maxLength={300} defaultValue={kept("description")} rows={3} />
          </Field>
        </FieldGroup>
      </SheetBody>
      <SheetFooter>
        <Button type="button" variant="secondary" onClick={onDone}>Cancelar</Button>
        <SubmitButton label="Crear sistema" loadingLabel="Creando..." />
      </SheetFooter>
    </form>
  )
}

export function AccessSystemsPanel({ systems, canManage }: { systems: SystemRow[]; canManage: boolean }) {
  const [toggleState, toggleAction] = useFormAction<ActionState>(toggleAccessSystemAction, { initialState: INITIAL_STATE })

  // Desactivar un sistema lo saca de la matriz sin revocar los accesos
  // vigentes: se confirma explícitamente diciendo cuántos quedan activos.
  const [pendingDeactivation, setPendingDeactivation] = React.useState<SystemRow | null>(null)
  const deactivate = useOperation({ feedback: "toast" })

  React.useEffect(() => {
    if (toggleState.message) {
      if (toggleState.ok) toast.success(toggleState.message)
      else toast.error(toggleState.message)
    }
  }, [toggleState])

  return (
    <section className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xs">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-h2">Sistemas</h2>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
            Catálogo configurable de sistemas a los que CHOME da acceso: correo, VPN, Ariba, Chipax, SIDREP…
          </p>
        </div>
      </div>

      <ul className="mt-4 flex flex-wrap gap-2">
        {systems.map((system) => (
          <li key={system.id} className="flex items-center gap-2 rounded-full border border-[var(--color-border)] bg-[var(--color-surface-2)] px-3 py-1.5">
            <span className={`text-sm ${system.isActive ? "text-[var(--color-text)]" : "text-[var(--color-text-subtle)] line-through"}`}>{system.name}</span>
            <MetaBadge meta={{ label: `${system.accessCount} con acceso activo`, variant: "outline" }} />
            {canManage && (
              system.isActive ? (
                <button
                  type="button"
                  onClick={() => setPendingDeactivation(system)}
                  className="-my-1 inline-flex min-h-11 items-center px-2 text-xs font-semibold text-[var(--color-text-muted)] hover:text-[var(--color-text)] sm:min-h-0 sm:px-0"
                  title="Desactivar sistema"
                >
                  Desactivar
                </button>
              ) : (
                <form action={toggleAction} className="flex items-center">
                  <input type="hidden" name="systemId" value={system.id} />
                  <input type="hidden" name="isActive" value="on" />
                  <SubmitButton
                    variant="link"
                    size="sm"
                    label="Activar"
                    loadingLabel="Activando..."
                    className="-my-1 inline-flex min-h-11 items-center px-2 text-xs font-semibold text-[var(--color-text-muted)] hover:text-[var(--color-text)] sm:min-h-0 sm:px-0"
                    title="Activar sistema"
                  />
                </form>
              )
            )}
          </li>
        ))}
        {systems.length === 0 && (
          <li className="w-full">
            <EmptyState
              compact
              align="start"
              title="Sin sistemas configurados"
              description={canManage ? "Crea el primer sistema para registrar los accesos de los trabajadores." : "El catálogo de sistemas aparecerá aquí cuando se configure."}
              action={canManage ? <NewSystemCta /> : undefined}
            />
          </li>
        )}
      </ul>

      <ConfirmDialog
        open={pendingDeactivation !== null}
        onOpenChange={(v) => { if (!v) setPendingDeactivation(null) }}
        title={`¿Desactivar ${pendingDeactivation?.name ?? "el sistema"}?`}
        description={
          pendingDeactivation && pendingDeactivation.accessCount > 0
            ? `${pendingDeactivation.accessCount} trabajador(es) mantienen su acceso activo a este sistema. Desactivarlo lo saca del catálogo y de la matriz, pero NO revoca esos accesos: revócalos primero si el sistema se dio de baja de verdad.`
            : "El sistema saldrá del catálogo y ya no podrá otorgarse a nuevos trabajadores. Podrás reactivarlo cuando quieras."
        }
        confirmLabel="Desactivar"
        variant={pendingDeactivation && pendingDeactivation.accessCount > 0 ? "destructive" : "warning"}
        loading={deactivate.pending}
        onConfirm={() => {
          const target = pendingDeactivation
          if (!target) return
          setPendingDeactivation(null)
          void deactivate.run(async () => {
            const formData = new FormData()
            formData.set("systemId", target.id)
            formData.set("isActive", "")
            // `feedback: "toast"` deja el aviso en manos del hook.
            return toggleAccessSystemAction(INITIAL_STATE, formData)
          })
        }}
      />
    </section>
  )
}
