"use client"

import * as React from "react"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { useOperation } from "@/lib/hooks/use-operation"
import { PERMIT_CONTROLS_BATCH_DECLARATION, permitControlsBatchMissing } from "@/lib/prevention/permits"
import { toast } from "@/lib/toast"
import { verifyPermitControlsBatchAction } from "../actions"

interface BatchControl {
  id: string
  description: string
  isMandatory: boolean
  verified: boolean
  notApplicableReason: string | null
}

/** Un control está pendiente mientras nadie lo verificó ni declaró por qué no aplica. */
export function pendingPermitControls<T extends Pick<BatchControl, "verified" | "notApplicableReason">>(controls: readonly T[]): T[] {
  return controls.filter((control) => !control.verified && !control.notApplicableReason)
}

/** El botón dice exactamente lo que va a registrar. */
export function batchLabel(verified: number, exceptions: number): string {
  if (exceptions === 0) return verified === 1 ? "Verificar 1 control" : `Verificar ${verified} controles`
  const notApplicable = exceptions === 1 ? "Marcar 1 como no aplica" : `Marcar ${exceptions} como no aplica`
  if (verified === 0) return notApplicable
  return `Verificar ${verified} y ${notApplicable.charAt(0).toLowerCase()}${notApplicable.slice(1)}`
}

/**
 * PT-6 (D23): «Verificar pendientes». Los controles pendientes del permiso se verifican de una vez con una declaración
 * explícita («Verifiqué en terreno estos controles»); lo que no aplica se marca UNO por UNO y pide su propio motivo. No se
 * quita el control: cada uno queda con quién y cuándo (o por qué no aplica), igual que al verificarlo de a uno.
 *
 * Con menos de dos pendientes no se ofrece: el «Verificar» de la fila ya es un solo paso.
 */
export function ControlsBatchDialog({ permit, controls }: {
  permit: { id: string; code: string; version: number }
  controls: readonly BatchControl[]
}) {
  const pending = pendingPermitControls(controls)
  const [open, setOpen] = React.useState(false)
  const [declared, setDeclared] = React.useState(false)
  // Excepciones por id de control: presentes = «no aplica»; el valor es el motivo que se va escribiendo.
  const [exceptions, setExceptions] = React.useState<Record<string, string>>({})
  const operation = useOperation()

  if (pending.length < 2) return null

  // Una excepción cuyo control ya no está pendiente (otra persona lo resolvió y la ficha se refrescó) no cuenta.
  const exceptionIds = pending.filter((control) => control.id in exceptions).map((control) => control.id)
  const verifiedIds = pending.filter((control) => !(control.id in exceptions)).map((control) => control.id)
  const missing = permitControlsBatchMissing({ declared, exceptionReasons: exceptionIds.map((id) => exceptions[id] ?? "") })

  function changeOpen(next: boolean) {
    operation.setMessage("")
    setDeclared(false)
    setExceptions({})
    setOpen(next)
  }

  function toggleException(controlId: string, checked: boolean) {
    setExceptions((current) => {
      const next = { ...current }
      if (checked) next[controlId] = ""
      else delete next[controlId]
      return next
    })
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (missing.length > 0) return
    operation.run(() => verifyPermitControlsBatchAction({
      permitId: permit.id,
      expectedVersion: permit.version,
      declaration: true,
      verifiedControlIds: verifiedIds,
      exceptions: exceptionIds.map((controlId) => ({ controlId, notApplicableReason: (exceptions[controlId] ?? "").trim() })),
    }), (result) => {
      toast.success(result.message ?? "Controles verificados.")
      changeOpen(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="min-h-11 sm:min-h-0" variant="secondary">Verificar pendientes ({pending.length})</Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="max-h-[75vh] space-y-4 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Verificar controles · {permit.code}</DialogTitle>
            <DialogDescription>
              Confirma de una vez los {pending.length} controles pendientes. Si alguno no aplica, márcalo y explica por qué:
              cada excepción queda registrada con su motivo.
            </DialogDescription>
          </DialogHeader>

          <ul className="space-y-3" aria-label="Controles pendientes">
            {pending.map((control) => {
              const isException = control.id in exceptions
              return (
                <li key={control.id} className="space-y-2 rounded-md border border-[var(--color-border)] p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="text-sm">
                      {control.description}
                      {control.isMandatory && <MetaBadge meta={{ label: "Obligatorio", variant: "outline" }} className="ml-2" />}
                    </span>
                    <Checkbox
                      label="No aplica"
                      aria-label={`No aplica: ${control.description}`}
                      checked={isException}
                      onChange={(event) => toggleException(control.id, event.target.checked)}
                    />
                  </div>
                  {isException && (
                    <Field label="Por qué no aplica" hint="Obligatorio: mínimo 3 caracteres.">
                      <Textarea
                        aria-label={`Por qué no aplica: ${control.description}`}
                        value={exceptions[control.id] ?? ""}
                        onChange={(event) => setExceptions((current) => ({ ...current, [control.id]: event.target.value }))}
                        required minLength={3} maxLength={1000} rows={2}
                      />
                    </Field>
                  )}
                </li>
              )
            })}
          </ul>

          <Checkbox
            label={PERMIT_CONTROLS_BATCH_DECLARATION}
            checked={declared}
            onChange={(event) => setDeclared(event.target.checked)}
          />

          {operation.messageTone === "error" && operation.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{operation.message}</p>}
          {missing.length > 0 && <p id="permit-controls-batch-missing" className="text-sm text-[var(--color-text-subtle)]">Falta: {missing.join(" y ")}.</p>}
          <DialogFooter>
            <Button
              type="submit"
              loading={operation.pending}
              disabled={missing.length > 0}
              aria-describedby={missing.length > 0 ? "permit-controls-batch-missing" : undefined}
            >
              {batchLabel(verifiedIds.length, exceptionIds.length)}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
