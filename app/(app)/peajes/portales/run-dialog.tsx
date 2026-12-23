"use client"

import * as React from "react"
import { Play } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { OptionSelect } from "@/components/ui/option-select"
import { monthFullLabel } from "@/lib/combustibles/control/view-helpers"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatQty } from "@/lib/utils"
import { requestTollQueries } from "../actions"

/** Lo que hay que saber para armar una consulta. Viene de la página, que ya lo leyó. */
export type RunOptions = {
  year: string
  /** Meses por completar de ese año, sumando las cuentas con acceso y sin pausa. */
  missing: number
  /** Concesionarias con acceso guardado. */
  accounts: { key: string; name: string; paused: boolean }[]
  /** Meses que se pueden pedir, el más reciente primero. */
  months: string[]
  /** El último mes ya terminado: lo que casi siempre se quiere pedir. */
  lastMonth: string
  /** Lo que suele tardar una consulta, según las últimas. */
  minutes: number | null
}

const MINUTES = (n: number) => (n < 60 ? `${n} minutos` : `${formatQty(Math.round(n / 6) / 10)} horas`)

export function RunButton(options: RunOptions) {
  const [open, setOpen] = React.useState(false)
  return (
    <>
      <Button type="button" disabled={!options.accounts.length} onClick={() => setOpen(true)}>
        <Play size={16} weight="fill" aria-hidden />
        Consultar portales
      </Button>
      {open && <RunDialog {...options} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Se monta al abrirse, así que parte siempre de lo que corresponde pedir y no de lo elegido la vez anterior. */
export function RunDialog({ year, missing, accounts, months, lastMonth, minutes, account, onClose }: RunOptions & { account?: string; onClose: () => void }) {
  const op = useOperation({ feedback: "toast" })
  const [choose, setChoose] = React.useState(Boolean(account) || missing === 0)
  const [picked, setPicked] = React.useState(() => new Set(account ? [account] : accounts.filter((a) => !a.paused).map((a) => a.key)))
  const [from, setFrom] = React.useState(lastMonth)
  const [to, setTo] = React.useState(lastMonth)
  const [again, setAgain] = React.useState(false)
  const span = months.filter((m) => m >= from && m <= to).length
  const count = choose ? picked.size * span : missing
  const problem = !choose ? null : !picked.size ? "Elige al menos una concesionaria." : from > to ? "El mes de inicio es posterior al de término." : null
  const monthOptions = months.map((value) => ({ value, label: monthFullLabel(value) }))
  const radio = (value: boolean, label: string, detail?: string, disabled = false) => (
    <label className="flex min-h-11 cursor-pointer items-start gap-2.5 py-2 text-sm has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 sm:min-h-0">
      <input type="radio" name="toll-run" className="mt-0.5 size-4 accent-[var(--color-primary)]" checked={choose === value} disabled={disabled} onChange={() => setChoose(value)} />
      <span>
        <span className="font-medium">{label}</span>
        {detail && <span className="block text-[var(--color-text-muted)]">{detail}</span>}
      </span>
    </label>
  )
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !op.pending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Consultar portales</DialogTitle>
          <DialogDescription>La plataforma entra a cada portal y trae los cobros. Puedes cerrar la página: el trabajo sigue solo.</DialogDescription>
        </DialogHeader>
        <fieldset>
          <legend className="sr-only">Qué consultar</legend>
          {radio(
            false,
            `Lo que falta de ${year}`,
            missing === 0 ? "No falta ningún mes de las concesionarias activas." : missing === 1 ? "1 mes de una concesionaria" : `${missing} meses, sumando todas las concesionarias`,
            missing === 0,
          )}
          {radio(true, "Elegir concesionarias y meses")}
        </fieldset>
        {choose && (
          <div className="mt-3 space-y-4 border-t border-[var(--color-border)] pt-4">
            <fieldset>
              <legend className="text-sm font-medium">Concesionarias</legend>
              <div className="mt-1.5 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {accounts.map((a) => (
                  <Checkbox
                    key={a.key}
                    id={`run-${a.key}`}
                    label={a.paused ? `${a.name} (en pausa)` : a.name}
                    checked={picked.has(a.key)}
                    onChange={(event) => {
                      const next = new Set(picked)
                      if (event.target.checked) next.add(a.key)
                      else next.delete(a.key)
                      setPicked(next)
                    }}
                  />
                ))}
              </div>
              <Button type="button" variant="link" size="sm" className="mt-1 px-0" onClick={() => setPicked(new Set(picked.size === accounts.length ? [] : accounts.map((a) => a.key)))}>
                {picked.size === accounts.length ? "Quitar todas" : "Elegir todas"}
              </Button>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Desde" htmlFor="run-from">
                <OptionSelect id="run-from" options={monthOptions} value={from} onValueChange={(value) => { setFrom(value); if (value > to) setTo(value) }} />
              </Field>
              <Field label="Hasta" htmlFor="run-to">
                <OptionSelect id="run-to" options={monthOptions} value={to} onValueChange={(value) => { setTo(value); if (value < from) setFrom(value) }} />
              </Field>
            </div>
            <Checkbox id="run-again" label="Leer también los meses que ya están completos" checked={again} onChange={(event) => setAgain(event.target.checked)} />
          </div>
        )}
        <p role={problem ? "alert" : undefined} className="mt-4 text-sm text-[var(--color-text-muted)]">
          {problem ?? (
            <>
              {choose && !again ? (count === 1 ? "Hasta 1 consulta" : `Hasta ${count} consultas`) : count === 1 ? "1 consulta" : `${count} consultas`}, de a una
              {minutes ? `. A ${minutes} ${minutes === 1 ? "minuto" : "minutos"} cada una, cerca de ${MINUTES(count * minutes)}.` : "."}
            </>
          )}
        </p>
        <DialogFooter>
          <Button type="button" variant="secondary" disabled={op.pending} onClick={onClose}>Cancelar</Button>
          <Button
            type="button"
            loading={op.pending}
            disabled={problem !== null || count === 0}
            onClick={() => op.run(() => requestTollQueries(choose ? { accounts: [...picked], from, to, again } : { missing: year }), onClose)}
          >
            Consultar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
