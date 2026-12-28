"use client"

import * as React from "react"
import { PaperPlaneTilt } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Checkbox } from "@/components/ui/checkbox"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useOperation } from "@/lib/hooks/use-operation"
import type { InvitableWorker, InviteWorksite } from "@/lib/services/user-invitations"
import { pluralize } from "@/lib/utils"
import { inviteWorkersAction, loadInvitableAction } from "../actions"
import { canInvite, invitableText } from "./labels"

type Outcome = { invited: number; skipped: Array<{ workerId: string; name: string; reason: string }> }

/** Cada correo tarda: una faena entera en un solo envío se corta a los 100 segundos y no se sabe a quién le llegó. */
const BATCH = 10

export function InviteByWorksite({ worksites, companyDomain }: { worksites: InviteWorksite[]; companyDomain: string | null }) {
  const [open, setOpen] = React.useState(false)
  const [worksiteId, setWorksiteId] = React.useState("")
  const [people, setPeople] = React.useState<InvitableWorker[] | null>(null)
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set())
  const [outcome, setOutcome] = React.useState<Outcome | null>(null)
  const [progress, setProgress] = React.useState("")
  const load = useOperation()
  const send = useOperation()

  const worksite = worksites.find((item) => item.id === worksiteId)
  const ready = (people ?? []).filter((person) => person.state === "lista")
  const allReady = ready.length > 0 && ready.every((person) => selected.has(person.workerId))

  function fetchPeople(id: string) {
    setPeople(null)
    setSelected(new Set())
    load.run(() => loadInvitableAction(id), (result) => setPeople(result.data!.people as InvitableWorker[]))
  }

  function chooseWorksite(id: string) {
    setWorksiteId(id)
    setOutcome(null)
    send.setMessage("")
    fetchPeople(id)
  }

  function invite() {
    const chosen = people!.filter((person) => selected.has(person.workerId))
    // Al terminar, y también si una tanda falla: la lista dice a quiénes ya les salió.
    const refresh = () => fetchPeople(worksiteId)
    setOutcome(null)
    setProgress("Enviando las invitaciones…")
    send.run(async () => {
      let total: Outcome = { invited: 0, skipped: [] }
      for (let from = 0; from < chosen.length; from += BATCH) {
        const batch = chosen.slice(from, from + BATCH)
        const result = await inviteWorkersAction({
          worksiteId,
          workerIds: batch.map((person) => person.workerId),
          // Se marcaron con el aviso a la vista: el servidor las invita aunque ya tuvieran invitación o una cuenta parecida.
          confirmedIds: batch.filter((person) => person.state !== "lista").map((person) => person.workerId),
        })
        if (!result.ok) return result
        const { invited, skipped } = result.data as unknown as Outcome
        total = { invited: total.invited + invited, skipped: [...total.skipped, ...skipped] }
        setOutcome(total)
        setProgress(`Van ${from + batch.length} de ${chosen.length}…`)
      }
      return { ok: true }
    }, refresh, refresh)
  }

  function toggle(id: string) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  return (
    <>
      <Button type="button" variant="primary" onClick={() => setOpen(true)}>
        <PaperPlaneTilt size={15} aria-hidden />
        Invitar por faena
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <SheetHeader>
            <div>
              <SheetTitle>Invitar por faena</SheetTitle>
              <SheetDescription>Cada persona recibe en su correo personal un enlace que vale 30 días.</SheetDescription>
            </div>
            <SheetCloseButton />
          </SheetHeader>
          <SheetBody className="space-y-4">
            <Field label="Faena" htmlFor="invite-worksite">
              <OptionSelect
                id="invite-worksite"
                value={worksiteId}
                disabled={load.pending || send.pending}
                onValueChange={chooseWorksite}
                placeholder="Elige una faena"
                options={worksites.map((item) => ({ value: item.id, label: item.name }))}
              />
            </Field>
            {worksite && !worksite.open && (
              <Callout tone="warning">
                Esta faena todavía no está abierta en Chome. Quien entre verá sus datos y documentos, pero no podrá pedir
                vacaciones ni permisos: sus ausencias siguen en Talana.
              </Callout>
            )}
            {outcome && (
              <Callout tone={outcome.skipped.length > 0 ? "warning" : "success"}>
                <p className="font-semibold">
                  {outcome.invited === 0 ? "No salió ninguna invitación."
                    : outcome.invited === 1 ? "Salió 1 invitación." : `Salieron ${outcome.invited} invitaciones.`}
                </p>
                {outcome.skipped.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {outcome.skipped.map((item) => <li key={item.workerId}>{item.name}: {item.reason}</li>)}
                  </ul>
                )}
              </Callout>
            )}
            {send.message && <Callout tone="danger" role="alert">{send.message}</Callout>}
            {load.message && (
              <Callout tone="danger" role="alert">
                <p>{load.message}</p>
                <Button type="button" variant="secondary" size="sm" className="mt-2 min-h-11 sm:min-h-0" onClick={() => fetchPeople(worksiteId)}>Reintentar</Button>
              </Callout>
            )}
            {(load.pending || send.pending) && (
              <p role="status" className="text-sm text-[var(--color-text-subtle)]">{send.pending ? progress : "Cargando la faena…"}</p>
            )}
            {people && people.length === 0 && <p className="text-sm text-[var(--color-text-subtle)]">No hay personas con ficha en esta faena.</p>}
            {people && people.length > 0 && (
              <>
                {ready.length > 0 && (
                  <Checkbox
                    label={ready.length === 1 ? "Marcar la persona lista" : `Marcar las ${ready.length} listas`}
                    checked={allReady}
                    onChange={() => setSelected((previous) => {
                      const next = new Set(previous)
                      for (const person of ready) {
                        if (allReady) next.delete(person.workerId)
                        else next.add(person.workerId)
                      }
                      return next
                    })}
                  />
                )}
                <ul className="divide-y divide-[var(--color-border)]">
                  {people.map((person) => (
                    <li key={person.workerId} className="flex min-h-11 items-center py-2">
                      {/* Toda la fila es la etiqueta: en el teléfono se marca tocando el nombre. */}
                      <Checkbox
                        disabled={!canInvite(person)}
                        checked={selected.has(person.workerId)}
                        onChange={() => toggle(person.workerId)}
                        label={(
                          <span className="block">
                            <span className="block font-medium">{person.name}</span>
                            <span className="block break-all text-xs text-[var(--color-text-subtle)]">{person.email ?? person.positionName}</span>
                            <span className="block text-xs text-[var(--color-text-muted)]">{invitableText(person)}</span>
                          </span>
                        )}
                      />
                    </li>
                  ))}
                </ul>
                {companyDomain && (
                  <p className="text-xs text-[var(--color-text-subtle)]">
                    Un correo @{companyDomain}, el mismo dominio de tu cuenta, cuenta como correo de la empresa y no se usa para invitar.
                  </p>
                )}
              </>
            )}
          </SheetBody>
          <SheetFooter>
            <Button type="button" variant="primary" loading={send.pending} disabled={selected.size === 0 || send.pending} onClick={invite}>
              {selected.size === 0 ? "Invitar" : `Invitar a ${selected.size} ${pluralize(selected.size, "persona")}`}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  )
}
