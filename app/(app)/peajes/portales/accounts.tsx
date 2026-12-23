"use client"

import * as React from "react"
import { SettingsKeyringCallout } from "@/components/admin/secret-setting-field"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RowActions } from "@/components/ui/row-actions"
import { SubmitButton } from "@/components/ui/submit-button"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { monthFullLabel } from "@/lib/combustibles/control/view-helpers"
import type { Login } from "@/lib/fleet/tolls/board"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { formatDateTime } from "@/lib/utils"
import { keptValues } from "@/lib/validation/action-values"
import type { ActionState } from "@/lib/validation/masters"
import { pauseTollAccount, removeTollAccess, saveTollAccess, testTollLogin } from "../actions"
import { RunDialog, type RunOptions } from "./run-dialog"

export type AccountRow = {
  key: string
  name: string
  hasAccess: boolean
  paused: boolean
  login: Login | null
  /** Último mes recibido completo. */
  lastMonth: string | null
}

type Open = { kind: "access" | "run" | "remove"; account: AccountRow }

/** Las concesionarias: con qué se entra, si la clave sirve y hasta dónde se ha leído cada una. */
export function AccountsTable({ rows, run, canStoreSecrets }: { rows: AccountRow[]; run: RunOptions; canStoreSecrets: boolean }) {
  const [open, setOpen] = React.useState<Open | null>(null)
  const op = useOperation({ feedback: "toast" })
  const close = () => setOpen(null)
  return (
    <>
      {!canStoreSecrets && <SettingsKeyringCallout />}
      <TableRoot scrollHint>
        <Table>
          <TableCaption className="sr-only">Concesionarias y estado de su acceso</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Concesionaria</TableHead>
              <TableHead>Último ingreso</TableHead>
              <TableHead>Último mes recibido</TableHead>
              <TableHead><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell nowrap className="font-medium">
                  {row.name}
                  {row.paused && <Badge size="sm" className="ml-2">En pausa</Badge>}
                </TableCell>
                <TableCell className="min-w-56">
                  <LastLogin row={row} />
                </TableCell>
                <TableCell nowrap>{row.lastMonth ? monthFullLabel(row.lastMonth) : "—"}</TableCell>
                <TableCell nowrap className="text-right">
                  {row.hasAccess ? (
                    <RowActions
                      label={row.name}
                      actions={[
                        { label: "Consultar meses", onSelect: () => setOpen({ kind: "run", account: row }) },
                        { label: "Probar el ingreso", disabled: op.pending, onSelect: () => op.run(() => testTollLogin(row.key)) },
                        { label: "Cambiar usuario y clave", onSelect: () => setOpen({ kind: "access", account: row }) },
                        { label: row.paused ? "Quitar la pausa" : "Poner en pausa", disabled: op.pending, onSelect: () => op.run(() => pauseTollAccount(row.key, !row.paused)) },
                        { label: "Borrar el acceso", tone: "danger", onSelect: () => setOpen({ kind: "remove", account: row }) },
                      ]}
                    />
                  ) : (
                    <Button type="button" size="sm" variant="secondary" disabled={!canStoreSecrets} aria-label={`Agregar acceso de ${row.name}`} onClick={() => setOpen({ kind: "access", account: row })}>
                      Agregar acceso
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>
      {open?.kind === "run" && <RunDialog {...run} account={open.account.key} onClose={close} />}
      {open?.kind === "access" && <AccessDialog account={open.account} canStoreSecrets={canStoreSecrets} onClose={close} />}
      <ConfirmDialog
        open={open?.kind === "remove"}
        onOpenChange={(next) => { if (!next) close() }}
        variant="destructive"
        title={`Borrar el acceso de ${open?.account.name ?? ""}`}
        description="La plataforma deja de consultar este portal y se cancela lo que esperaba en la cola. Los cobros ya recibidos se conservan. Para volver a consultarlo habrá que escribir de nuevo el usuario y la clave."
        confirmLabel="Borrar acceso"
        loading={op.pending}
        onConfirm={() => op.run(() => removeTollAccess(open!.account.key), close)}
      />
    </>
  )
}

function LastLogin({ row }: { row: AccountRow }) {
  if (!row.hasAccess) return <Badge size="sm" variant="warning">Sin acceso</Badge>
  if (!row.login) return <span className="text-[var(--color-text-muted)]">Sin probar</span>
  if (row.login.ok) return <>{formatDateTime(row.login.at)}</>
  return (
    <>
      <Badge size="sm" variant="danger">No pudo entrar</Badge> {formatDateTime(row.login.at)}
      {row.login.error && <span className="block text-xs text-[var(--color-text-muted)]">{row.login.error}</span>}
    </>
  )
}

function AccessDialog({ account, canStoreSecrets, onClose }: { account: AccountRow; canStoreSecrets: boolean; onClose: () => void }) {
  const save = React.useCallback(
    async (prev: ActionState, data: FormData) => {
      const result = await saveTollAccess(prev, data)
      if (result.ok) {
        toast.success(`Acceso de ${account.name} guardado`)
        onClose()
      }
      return result
    },
    [account.name, onClose],
  )
  const [state, action, pending, fieldError] = useFormAction(save, { keep: ["user"] })
  const kept = keptValues(state)
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !pending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{account.name}</DialogTitle>
          <DialogDescription>
            {account.hasAccess ? "Lo que escribas reemplaza el acceso guardado." : "Con estos datos la plataforma entra al portal."} Se guarda cifrado y no se vuelve a mostrar.
          </DialogDescription>
        </DialogHeader>
        <form action={action} className="space-y-4">
          <input type="hidden" name="account" value={account.key} />
          <Field label="Usuario" htmlFor="toll-user" required helper="Como se escribe en el portal; casi siempre el RUT." error={fieldError("user")}>
            <Input id="toll-user" name="user" required defaultValue={kept("user")} autoComplete="off" disabled={!canStoreSecrets} />
          </Field>
          <Field label="Clave" htmlFor="toll-password" required error={fieldError("password")}>
            <Input id="toll-password" name="password" type="password" required autoComplete="new-password" disabled={!canStoreSecrets} />
          </Field>
          {!state.ok && state.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{state.message}</p>}
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>Cancelar</Button>
            <SubmitButton label="Guardar acceso" pending={pending} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
