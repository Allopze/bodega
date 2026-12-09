"use client"

/**
 * Quién está designado en cada caso abierto, para quien gestiona solicitudes de
 * privacidad. Permite retirar a una persona con conflicto de interés (p. ej. la
 * persona denunciada). Nombre y rol, jamás el contenido del caso.
 */
import * as React from "react"
import { useRouter } from "next/navigation"
import { OperationMessage } from "@/components/prevention/operation-message"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { removeReservedCaseMemberAction } from "../actions"

export type CaseAssignmentItem = {
  id: string
  code: string
  worksiteName: string
  categoryLabel: string
  members: Array<{ userId: string; name: string; roleLabel: string }>
}

type Target = { caseId: string; code: string; userId: string; name: string }

function RemoveDialogBody({ target, onDone }: { target: Target; onDone: () => void }) {
  const router = useRouter()
  const [state, action, pending, fieldError] = useFormAction(removeReservedCaseMemberAction)
  React.useEffect(() => {
    if (state.ok) {
      onDone()
      router.refresh()
    }
  }, [state, onDone, router])
  return (
    <>
      <DialogHeader>
        <DialogTitle>Retirar a {target.name} del caso {target.code}</DialogTitle>
        <DialogDescription>
          Pierde el acceso de inmediato y no puede volver a asumir este caso. El motivo y quién lo retiró quedan registrados.
        </DialogDescription>
      </DialogHeader>
      <form action={action} className="space-y-4">
        <input type="hidden" name="caseId" value={target.caseId} />
        <input type="hidden" name="userId" value={target.userId} />
        <Field label="Motivo" htmlFor="remove-reason" required error={fieldError("reason")} helper="Por ejemplo: conflicto de interés. No escribas datos de la denuncia.">
          <Textarea id="remove-reason" name="reason" rows={3} minLength={5} maxLength={500} required />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="destructive" className="min-h-11 sm:min-h-0" disabled={pending}>{pending ? "Retirando…" : "Retirar del caso"}</Button>
          <OperationMessage operation={{ message: state.message, messageTone: state.ok ? "success" : "error" }} />
        </div>
      </form>
    </>
  )
}

export function CaseAssignments({ items }: { items: CaseAssignmentItem[] }) {
  const [target, setTarget] = React.useState<Target | null>(null)
  return (
    <section aria-labelledby="case-assignments-title" className="space-y-2">
      <h2 id="case-assignments-title" className="text-sm font-semibold text-[var(--color-text)]">Designados en los casos abiertos</h2>
      {items.length === 0 ? (
        <Callout tone="info">No hay casos abiertos en tu alcance.</Callout>
      ) : (
        <Card className="divide-y divide-[var(--color-border)] overflow-hidden">
          {items.map((item) => (
            <div key={item.id} className="space-y-2 px-4 py-3">
              <p className="text-sm">
                <span className="font-mono font-semibold">{item.code}</span>
                <span className="text-[var(--color-text-subtle)]"> · {item.categoryLabel} · {item.worksiteName}</span>
              </p>
              {item.members.length === 0 ? (
                <p className="text-sm font-medium text-[var(--color-danger-ink)]">Sin investigador: alguien con permiso de investigar en la faena debe asumirlo.</p>
              ) : (
                <ul className="space-y-1">
                  {item.members.map((member) => (
                    <li key={member.userId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span>{member.name} <span className="text-xs text-[var(--color-text-subtle)]">({member.roleLabel})</span></span>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="min-h-11 sm:min-h-0"
                        onClick={() => setTarget({ caseId: item.id, code: item.code, userId: member.userId, name: member.name })}
                      >
                        Retirar del caso
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </Card>
      )}
      <Dialog open={target !== null} onOpenChange={(open) => { if (!open) setTarget(null) }}>
        <DialogContent>
          {target && <RemoveDialogBody target={target} onDone={() => setTarget(null)} />}
        </DialogContent>
      </Dialog>
    </section>
  )
}
