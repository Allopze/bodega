"use client"

import * as React from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Field } from "@/components/ui/field"
import { FileInput } from "@/components/ui/file-input"
import { Input } from "@/components/ui/input"
import { OptionSelect } from "@/components/ui/option-select"
import { SubmitButton } from "@/components/ui/submit-button"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { categories } from "@/lib/fleet/tolls/options"
import type { TollSchedule, TollSettingsStatus } from "@/lib/fleet/tolls/settings"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatDate, formatDateTime } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import { publishCatalog, refreshTariffs, saveMailbox, scheduleTolls } from "./actions"

const range = (from: number, to: number, label: (n: number) => string) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ value: String(from + i), label: label(from + i) }))
// Hasta el 28: todos los meses lo tienen.
const DAYS = range(1, 28, (n) => `Día ${n}`)
const HOURS = range(0, 23, (n) => `${String(n).padStart(2, "0")}:00`)

/** Cuándo se consulta solo el mes anterior. El interruptor se guarda al tocarlo; día y hora, con el botón. */
export function ScheduleForm({ schedule }: { schedule: TollSchedule }) {
  const op = useOperation()
  const [value, setValue] = React.useState(schedule)
  const [saved, setSaved] = React.useState(schedule)
  const save = (next: TollSchedule) => {
    setValue(next)
    op.run(() => scheduleTolls(next), () => setSaved(next), () => setValue((now) => ({ ...now, auto: saved.auto })))
  }
  const changed = value.day !== saved.day || value.hour !== saved.hour
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <Switch checked={value.auto} disabled={op.pending} onCheckedChange={(auto) => save({ ...value, auto })} label="Consultar los portales cada mes" />
        <div className="text-sm">
          <p className="font-medium">Consultar los portales cada mes</p>
          <p className="text-[var(--color-text-muted)]">
            {value.auto
              ? "Pide el mes anterior una vez al día, desde la fecha elegida, hasta completarlo. Tras tres fallas seguidas de una concesionaria espera a que alguien la revise."
              : "Apagada: los meses se piden a mano desde Portales."}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Desde el día" htmlFor="toll-day" className="w-36">
          <OptionSelect id="toll-day" options={DAYS} value={String(value.day)} disabled={!value.auto} onValueChange={(day) => setValue({ ...value, day: Number(day) })} />
        </Field>
        <Field label="A las" htmlFor="toll-hour" className="w-36">
          <OptionSelect id="toll-hour" options={HOURS} value={String(value.hour)} disabled={!value.auto} onValueChange={(hour) => setValue({ ...value, hour: Number(hour) })} />
        </Field>
        <Button type="button" variant="secondary" loading={op.pending} done={op.justSucceeded} disabled={!changed} onClick={() => save(value)}>
          Guardar horario
        </Button>
      </div>
      {op.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{op.message}</p>}
    </div>
  )
}

/** El correo donde llegan los códigos de ingreso de los portales que los piden. */
export function MailboxForm({ status }: { status: TollSettingsStatus }) {
  const [state, action, pending, , done] = useFormAction(saveMailbox, { keep: ["host", "port", "user"] })
  const kept = keptValues(state)
  const { mailbox, canStoreSecrets } = status
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Servidor IMAP" htmlFor="mailHost">
          <Input id="mailHost" name="host" required defaultValue={kept("host") ?? mailbox.host} autoComplete="off" />
        </Field>
        <Field label="Puerto" htmlFor="mailPort">
          <Input id="mailPort" name="port" type="number" min={1} max={65535} required defaultValue={kept("port") ?? mailbox.port} />
        </Field>
        <Field label="Correo" htmlFor="mailUser">
          <Input id="mailUser" name="user" type="email" required defaultValue={kept("user") ?? mailbox.user} autoComplete="off" />
        </Field>
        <Field label="Clave del correo" htmlFor="mailPassword" helper={mailbox.password ? "Guardada. Vacío la conserva." : undefined}>
          <Input id="mailPassword" name="password" type="password" required={!mailbox.password} autoComplete="new-password" disabled={!canStoreSecrets} />
        </Field>
      </div>
      {!state.ok && state.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{state.message}</p>}
      <SubmitButton label="Guardar buzón" variant="secondary" pending={pending} done={done} />
    </form>
  )
}

/** Dónde están los puntos de cobro y cuánto cuestan: con esto se estima por GPS. */
export type TariffRow = { name: string; url: string; until: string; expired: boolean }

/** Hasta cuándo hay tarifas de cada concesionaria y qué documento del MOP no se pudo leer. */
export function TariffTable({ rows, problems, checkedAt, failedSince }: { rows: TariffRow[]; problems: string[]; checkedAt?: string; failedSince?: string }) {
  const op = useOperation({ feedback: "toast" })
  return (
    <div className="space-y-3">
      {problems.length > 0 && (
        <Callout title={problems.length === 1 ? "Un tarifario no se pudo cargar" : `${problems.length} tarifarios no se pudieron cargar`}>
          {problems.map((problem) => <p key={problem}>{problem}</p>)}
        </Callout>
      )}
      <TableRoot scrollHint framed={false}>
        <Table>
          <TableCaption className="sr-only">Tarifas vigentes por concesionaria</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Concesionaria</TableHead>
              <TableHead>Tarifas hasta</TableHead>
              <TableHead>Documento</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.name}>
                <TableCell className="font-medium">{row.name}</TableCell>
                <TableCell nowrap>{row.expired ? <Badge size="sm" variant="warning">Vencidas</Badge> : formatDate(row.until)}</TableCell>
                <TableCell nowrap>
                  <a href={row.url} target="_blank" rel="noreferrer" aria-label={`Ver el tarifario de ${row.name} en el MOP`} className="text-[var(--color-primary-ink)] hover:underline">
                    Ver PDF
                  </a>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--color-text-muted)]">
          {checkedAt ? `Última revisión: ${formatDateTime(checkedAt)}.` : "Todavía no se revisan."}
          {failedSince && ` El sitio del MOP falla desde el ${formatDate(failedSince)}.`}
        </p>
        <Button type="button" size="sm" variant="secondary" loading={op.pending} onClick={() => op.run(refreshTariffs)}>
          Revisar ahora
        </Button>
      </div>
    </div>
  )
}

export function CatalogUpload({ catalog, version }: { catalog: string; version: string }) {
  const [state, action, pending, , done] = useFormAction(publishCatalog)
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="version" value={version} />
      <details>
        <summary className="min-h-11 cursor-pointer py-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] sm:min-h-0 sm:py-0">
          Ver el catálogo vigente
        </summary>
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">Orden de los importes por categoría: {categories.join(", ")}.</p>
        <pre className="mt-2 max-h-80 overflow-auto rounded-[var(--radius-md)] bg-[var(--color-surface-2)] p-3 text-xs" tabIndex={0}>{catalog}</pre>
      </details>
      <Field
        label="Catálogo nuevo"
        htmlFor="catalog"
        helper="Reemplaza el catálogo completo y recalcula los cruces disponibles. Verifica ubicaciones y vigencias antes de publicar."
        error={!state.ok ? state.message : undefined}
      >
        <FileInput id="catalog" name="file" accept=".json" required />
      </Field>
      <SubmitButton label="Publicar catálogo" variant="secondary" pending={pending} done={done} doneLabel="Publicado" />
    </form>
  )
}
