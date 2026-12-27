"use client"

import * as React from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { CopyButton } from "@/components/ui/copy-button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RowActions } from "@/components/ui/row-actions"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { SubmitButton } from "@/components/ui/submit-button"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import type { ExitRow } from "@/lib/fleet/tolls/exits"
import { submitWithoutReset, useFormAction } from "@/lib/hooks/use-form-action"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { formatDateTime } from "@/lib/utils"
import type { ActionState } from "@/lib/validation/masters"
import { raiseTollExit, removeTollExit, saveTollExit, testTollExit } from "./actions"

const KINDS: { key: ExitRow["kind"]; label: string }[] = [
  { key: "ssh", label: "Equipo con SSH" },
  { key: "proxy", label: "Proxy" },
]

const address = (exit: ExitRow) => {
  if (exit.kind === "proxy") return `Proxy ${exit.host}:${exit.port}`
  return `${exit.user}@${exit.host}${exit.cloudflare ? ", por Cloudflare" : exit.port === 22 ? "" : `:${exit.port}`}`
}

/** Qué pasa al quitar una salida. */
function removalNote(exit: ExitRow, rows: ExitRow[]) {
  const last = rows.length === 1
  if (exit.kind === "proxy") return `${last ? "Las consultas saldrán sólo por el servidor." : "Las consultas dejan de usar este proxy."} También se borra su clave.`
  const first = last ? "Las consultas saldrán sólo por el servidor." : "Las consultas dejan de usar este equipo."
  return rows.filter((row) => row.kind === "ssh").length === 1
    ? `${first} Como es el último equipo con SSH, también se borra la llave: si agregas otro, habrá que autorizar una nueva.`
    : `${first} La llave sigue autorizada ahí hasta que borres su línea de ~/.ssh/authorized_keys.`
}

/** Equipos y proxies por los que se repite una consulta que el portal no le abrió al servidor. */
export function ExitTable({ rows, authorize, canStoreSecrets }: { rows: ExitRow[]; authorize: string | null; canStoreSecrets: boolean }) {
  const [open, setOpen] = React.useState<{ kind: "edit"; exit: ExitRow | null } | { kind: "remove"; exit: ExitRow } | null>(null)
  const op = useOperation({ feedback: "toast" })
  const close = React.useCallback(() => setOpen(null), [])
  const test = (exit: ExitRow) => op.run(() => testTollExit(exit.id))
  return (
    <div className="space-y-4">
      {rows.length > 0 && (
        <TableRoot scrollHint framed={false}>
          <Table>
            <TableCaption className="sr-only">Salidas de respaldo, en el orden en que se intentan</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Salida</TableHead>
                <TableHead>Última conexión</TableHead>
                <TableHead><span className="sr-only">Acciones</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((exit, i) => (
                <TableRow key={exit.id}>
                  <TableCell className="min-w-44">
                    <span className="font-medium">{exit.name}</span>
                    <span className="block text-xs [overflow-wrap:anywhere] text-[var(--color-text-muted)]">{address(exit)}</span>
                  </TableCell>
                  <TableCell><ExitState exit={exit} /></TableCell>
                  <TableCell nowrap>
                    <div className="flex items-center justify-end gap-1">
                      {!exit.at && !exit.testing && (
                        <Button type="button" size="sm" variant="secondary" disabled={op.pending} aria-label={`Probar ${exit.name}`} onClick={() => test(exit)}>
                          Probar
                        </Button>
                      )}
                      <RowActions
                        label={`la salida ${exit.name}`}
                        actions={[
                          { label: "Probar", disabled: op.pending || exit.testing, onSelect: () => test(exit) },
                          { label: "Editar", onSelect: () => setOpen({ kind: "edit", exit }) },
                          { label: `Intentar antes que ${rows[i - 1]?.name}`, hidden: i === 0, disabled: op.pending, onSelect: () => op.run(() => raiseTollExit(exit.id)) },
                          { label: "Quitar", tone: "danger", onSelect: () => setOpen({ kind: "remove", exit }) },
                        ]}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableRoot>
      )}
      <Button type="button" size="sm" variant="secondary" disabled={!canStoreSecrets} onClick={() => setOpen({ kind: "edit", exit: null })}>
        Agregar salida
      </Button>
      {authorize && (
        <div className="space-y-2 border-t border-[var(--color-border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">Autorizar la plataforma en cada equipo</h3>
            <CopyButton value={authorize} label="Copiar comando" />
          </div>
          <p className="text-sm text-[var(--color-text-muted)]">
            Ejecútalo una vez en cada equipo con SSH, con el usuario de la salida. Permite abrir páginas web desde ahí; no da consola ni acceso a archivos.
          </p>
          <pre tabIndex={0} aria-label="Comando que autoriza la plataforma" className="max-h-60 overflow-auto rounded-[var(--radius-md)] bg-[var(--color-surface-2)] p-3 text-xs break-all whitespace-pre-wrap">{authorize}</pre>
        </div>
      )}
      {open?.kind === "edit" && <ExitDialog exit={open.exit} onClose={close} />}
      <ConfirmDialog
        open={open?.kind === "remove"}
        onOpenChange={(next) => { if (!next) close() }}
        variant="destructive"
        title={`Quitar la salida ${open?.exit?.name ?? ""}`}
        description={open?.kind === "remove" ? removalNote(open.exit, rows) : ""}
        confirmLabel="Quitar salida"
        loading={op.pending}
        onConfirm={() => op.run(() => removeTollExit(open!.exit!.id), close)}
      />
    </div>
  )
}

function ExitState({ exit }: { exit: ExitRow }) {
  if (exit.testing) return <Badge size="sm" variant="info">Probando</Badge>
  if (!exit.at) return <span className="text-[var(--color-text-muted)]">Sin probar</span>
  if (!exit.error) return <>{formatDateTime(exit.at)}</>
  return (
    <>
      <Badge size="sm" variant="danger">No funcionó</Badge> {formatDateTime(exit.at)}
      <span className="block text-xs text-[var(--color-text-muted)]">{exit.error}</span>
    </>
  )
}

function ExitDialog({ exit, onClose }: { exit: ExitRow | null; onClose: () => void }) {
  const [kind, setKind] = React.useState(exit?.kind ?? "ssh")
  const proxy = kind === "proxy"
  const save = React.useCallback(
    async (prev: ActionState, data: FormData) => {
      const result = await saveTollExit(prev, data)
      if (result.ok) {
        toast.success(exit ? "Salida guardada" : proxy ? "Salida agregada" : "Salida agregada. Falta autorizar la plataforma en el equipo.")
        onClose()
      }
      return result
    },
    [exit, proxy, onClose],
  )
  const [state, action, pending, fieldError] = useFormAction(save)
  const [cloudflare, setCloudflare] = React.useState(exit?.kind === "ssh" && exit.cloudflare)
  return (
    <Dialog open onOpenChange={(next) => { if (!next && !pending) onClose() }}>
      <DialogContent stableHeight className="h-[min(90dvh,34rem)]">
        <DialogHeader>
          <DialogTitle>{exit ? `Editar ${exit.name}` : "Agregar salida"}</DialogTitle>
          <DialogDescription>
            {proxy
              ? "Un proxy HTTP con usuario y clave, como los de Webshare. Conviene uno de Chile: a un ingreso desde otro país el portal puede pedirle más verificaciones."
              : "Un equipo al que se entra por SSH, en otra red que el servidor. No se pide clave: la plataforma usa su propia llave."}
          </DialogDescription>
        </DialogHeader>
        {/* Sin reinicio al rechazar: la casilla quedaba desmarcada y la salida se guardaba sin Cloudflare. */}
        <form onSubmit={submitWithoutReset(action)} className="space-y-4">
          <input type="hidden" name="id" value={exit?.id ?? ""} />
          <input type="hidden" name="kind" value={kind} />
          {!exit && (
            <SegmentedControl
              variant="segmented"
              ariaLabel="Tipo de salida"
              items={KINDS.map(({ key, label }) => ({ key, label, active: key === kind, onClick: () => setKind(key) }))}
            />
          )}
          <Field label="Nombre" htmlFor="exit-name" required error={fieldError("name")}>
            <Input id="exit-name" name="name" required maxLength={40} defaultValue={exit?.name} autoComplete="off" />
          </Field>
          <Field label="Servidor" htmlFor="exit-host" required helper={proxy ? "En Webshare, el Proxy Address de la conexión Direct." : "Nombre o IP."} error={fieldError("host")}>
            <Input id="exit-host" name="host" required defaultValue={exit?.host} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Usuario" htmlFor="exit-user" required error={fieldError("user")}>
              <Input id="exit-user" name="user" required defaultValue={exit?.user} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            </Field>
            {cloudflare && !proxy ? (
              <input type="hidden" name="port" value={22} />
            ) : (
              <Field label="Puerto" htmlFor="exit-port" required error={fieldError("port")}>
                {/* `key`: el 22 es de SSH; al pasar a proxy el campo parte vacío. */}
                <Input key={kind} id="exit-port" name="port" type="number" min={1} max={65535} required defaultValue={exit?.port ?? (proxy ? undefined : 22)} />
              </Field>
            )}
          </div>
          {proxy ? (
            <Field label="Clave" htmlFor="exit-password" required={!exit} helper={exit ? "Guardada. Vacío la conserva." : undefined} error={fieldError("password")}>
              <Input id="exit-password" name="password" type="password" required={!exit} maxLength={160} autoComplete="new-password" />
            </Field>
          ) : (
            <Checkbox id="exit-cloudflare" name="cloudflare" label="Se llega por un túnel de Cloudflare" checked={cloudflare} onChange={(e) => setCloudflare(e.target.checked)} />
          )}
          {!state.ok && state.message && <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{state.message}</p>}
          <DialogFooter>
            <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>Cancelar</Button>
            <SubmitButton label={exit ? "Guardar salida" : "Agregar salida"} pending={pending} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
