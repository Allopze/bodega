"use client"

import * as React from "react"
import { LastLogin } from "@/app/(app)/peajes/portales/last-login"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RowActions } from "@/components/ui/row-actions"
import { SubmitButton } from "@/components/ui/submit-button"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import type { Login } from "@/lib/fleet/tolls/board"
import { useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { keptValues } from "@/lib/validation/action-values"
import type { ActionState } from "@/lib/validation/masters"
import { removeTollAccess, saveTollAccess, testSavedAccess } from "./actions"

export type AccessRow = {
  key: string
  name: string
  hasAccess: boolean
  login: Login | null
  /** Hay una prueba de ingreso esperando o en curso. */
  testing: boolean
}

/** Con qué se entra a cada portal y si la clave sirve. `initial` abre el acceso de esa concesionaria. */
export function AccessTable({ rows, canStoreSecrets, initial }: { rows: AccessRow[]; canStoreSecrets: boolean; initial?: string }) {
  const [open, setOpen] = React.useState<{ kind: "access" | "remove"; account: AccessRow } | null>(() => {
    const account = rows.find((row) => row.key === initial)
    return account ? { kind: "access", account } : null
  })
  const op = useOperation({ feedback: "toast" })
  const close = () => setOpen(null)
  const test = (row: AccessRow) => op.run(() => testSavedAccess(row.key))
  return (
    <>
      <TableRoot scrollHint framed={false}>
        <Table>
          <TableCaption className="sr-only">Accesos a los portales de las concesionarias</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Concesionaria</TableHead>
              <TableHead>Último ingreso</TableHead>
              <TableHead><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.key}>
                <TableCell nowrap className="font-medium">{row.name}</TableCell>
                <TableCell>
                  {row.testing ? <Badge size="sm" variant="info">Probando el ingreso</Badge> : <LastLogin hasAccess={row.hasAccess} login={row.login} />}
                </TableCell>
                <TableCell nowrap>
                  <div className="flex items-center justify-end gap-1">
                    {!row.hasAccess && (
                      <Button type="button" size="sm" variant="secondary" disabled={!canStoreSecrets} aria-label={`Agregar acceso de ${row.name}`} onClick={() => setOpen({ kind: "access", account: row })}>
                        Agregar acceso
                      </Button>
                    )}
                    {row.hasAccess && !row.login && !row.testing && (
                      <Button type="button" size="sm" variant="secondary" disabled={op.pending} aria-label={`Probar el ingreso de ${row.name}`} onClick={() => test(row)}>
                        Probar el ingreso
                      </Button>
                    )}
                    {row.hasAccess && (
                      <RowActions
                        label={row.name}
                        actions={[
                          { label: "Probar el ingreso", disabled: op.pending || row.testing, onSelect: () => test(row) },
                          { label: "Cambiar usuario y clave", onSelect: () => setOpen({ kind: "access", account: row }) },
                          { label: "Borrar el acceso", tone: "danger", onSelect: () => setOpen({ kind: "remove", account: row }) },
                        ]}
                      />
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableRoot>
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

function AccessDialog({ account, canStoreSecrets, onClose }: { account: AccessRow; canStoreSecrets: boolean; onClose: () => void }) {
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
