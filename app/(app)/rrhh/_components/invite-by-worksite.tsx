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

export function InviteByWorksite({ worksites, companyDomain }: { worksites: InviteWorksite[]; companyDomain: string | null }) {
  const [open, setOpen] = React.useState(false)
  const [worksiteId, setWorksiteId] = React.useState("")
  const [people, setPeople] = React.useState<InvitableWorker[] | null>(null)
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set())
  const [outcome, setOutcome] = React.useState<Outcome | null>(null)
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
    fetchPeople(id)
  }

  function invite() {
    send.run(
      () => inviteWorkersAction({
        worksiteId,
        workerIds: [...selected],
        // Se marcaron con el aviso a la vista: el servidor las invita aunque ya tuvieran invitación o una cuenta parecida.
        confirmedIds: people!.filter((person) => person.state !== "lista" && selected.has(person.workerId)).map((person) => person.workerId),
      }),
      (result) => {
        setOutcome(result.data as unknown as Outcome)
        fetchPeople(worksiteId)
      },
    )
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
                <p className="font-semibold">{outcome.invited === 1 ? "Salió 1 invitación." : `Salieron ${outcome.invited} invitaciones.`}</p>
                {outcome.skipped.length > 0 && (
                  <ul className="mt-1 space-y-0.5">
                    {outcome.skipped.map((item) => <li key={item.workerId}>{item.name}: {item.reason}</li>)}
                  </ul>
                )}
              </Callout>
            )}
            {(load.message || send.message) && <Callout tone="danger" role="alert">{load.message || send.message}</Callout>}
            {load.pending && <p role="status" className="text-sm text-[var(--color-text-subtle)]">Cargando la faena…</p>}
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
