"use client"

import * as React from "react"
import { PencilSimple, Power, QrCode } from "@phosphor-icons/react"
import { PublicFormQrDialog, type PublicFormQrOption } from "@/components/public-access/public-form-qr-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { Field, FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ResponsiveDataListCard, ResponsiveDataListField } from "@/components/ui/responsive-data-list"
import { RowActions } from "@/components/ui/row-actions"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRoot, TableRow } from "@/components/ui/table"
import { taeAccessUrl } from "@/lib/combustibles/tae-access-url"
import { useOperation } from "@/lib/hooks/use-operation"
import { toast } from "@/lib/toast"
import { formatDateTime } from "@/lib/utils"
import { createTaePublicLinkAction, renameTaeLoadingPointAction, revokeTaePublicLinkAction, setTaeLoadingPointActiveAction, setTaeLoadingPointStorageAction } from "../../tae/actions"
import { loadingPointTypeLabel, type LoadingPointRow, type PublicLinkRow, type StorageOption } from "./point-types"

const NO_STORAGE = "_none"

export function LoadingPointsPanel({ points, links, storageLocations, emptyAction }: {
  points: LoadingPointRow[]
  links: PublicLinkRow[]
  storageLocations: StorageOption[]
  /** El mismo «Nuevo punto de carga» de la cabecera, para el estado vacío. */
  emptyAction?: React.ReactNode
}) {
  const storage = useOperation({ feedback: "toast" })
  // Estanque elegido: se muestra de inmediato; si la acción falla, vuelve al guardado.
  const [storageOverrides, setStorageOverrides] = React.useState<Record<string, string | null>>({})
  const [generating, setGenerating] = React.useState<LoadingPointRow | null>(null)
  const [generated, setGenerated] = React.useState<{ option: PublicFormQrOption; pointName: string } | null>(null)
  const [revoking, setRevoking] = React.useState<PublicLinkRow | null>(null)
  const [renaming, setRenaming] = React.useState<LoadingPointRow | null>(null)
  const [deactivating, setDeactivating] = React.useState<LoadingPointRow | null>(null)
  const revoke = useOperation()
  const rename = useOperation()
  const activation = useOperation()
  function changeStorage(point: LoadingPointRow, value: string) {
    const next = value === NO_STORAGE ? null : value
    setStorageOverrides((current) => ({ ...current, [point.id]: next }))
    storage.run(
      () => setTaeLoadingPointStorageAction(point.id, next),
      undefined,
      () => setStorageOverrides((current) => { const { [point.id]: _failed, ...rest } = current; return rest }),
    )
  }
  function confirmRevoke(reason: string) {
    if (!revoking) return
    const target = revoking
    revoke.run(
      () => revokeTaePublicLinkAction(target.id, reason),
      (result) => {
        toast.success(result.message ?? "Enlace revocado")
        setRevoking(null)
      },
    )
  }
  const activeLinks = links.filter((link) => !link.revokedAt)
  const revokedLinks = links.filter((link) => link.revokedAt)
  return (
    <div className="space-y-8">
      {generated ? (
        <Callout tone="success" role="status" title={`QR listo para «${generated.pointName}»`}>
          <div className="flex flex-wrap items-center gap-3">
            <p className="max-w-2xl">Se muestra una sola vez: la plataforma no guarda el enlace, sólo puede revocarlo. Descarga o copia el QR ahora. Si lo pierdes, revoca este enlace y genera otro.</p>
            <PublicFormQrDialog
              title="Acceso para cargar en terreno"
              description="Pega este QR sólo en el punto de carga indicado. El enlace se puede revocar."
              selectorLabel="Punto de carga"
              options={[generated.option]}
              selectedOptionId={generated.option.id}
              onSelectedOptionChange={() => {}}
              hideSelector
              triggerLabel="Ver QR y enlace"
              pdfSubtitle="Formulario de carga en terreno"
              qrAlt={(option) => `Código QR para ${option.label}`}
            />
          </div>
        </Callout>
      ) : null}

      {points.length === 0 ? (
        <EmptyState
          compact
          align="start"
          title="Aún no hay puntos de carga"
          description="Un punto de carga es el lugar donde se carga combustible: un surtidor fijo, un camión surtidor, el estanque de una camioneta, un bidón o una estación con tarjeta. Cada punto tiene su propio QR. Crea el primero."
          action={emptyAction}
        />
      ) : (
        <>
          <div className="hidden md:block">
            <TableRoot aria-label="Puntos de carga">
              <Table className="min-w-[720px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Punto de carga</TableHead>
                    <TableHead>Faena</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Estanque</TableHead>
                    <TableHead className="text-right">Enlaces activos</TableHead>
                    <TableHead className="text-right"><span className="sr-only">Acciones</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {points.map((point) => {
                    const options = storageLocations.filter((location) => location.worksiteId === point.worksiteId)
                    const storageId = point.id in storageOverrides ? storageOverrides[point.id] : point.storageLocationId
                    return (
                      <TableRow key={point.id}>
                        <TableCell>
                          <span className="font-medium">{point.name}</span>
                          {point.isActive ? null : <Badge variant="neutral" className="ml-2">Inactivo</Badge>}
                        </TableCell>
                        <TableCell className="text-[var(--color-text-muted)]">{point.worksiteName}</TableCell>
                        <TableCell>{loadingPointTypeLabel(point.type)}</TableCell>
                        <TableCell>
                          <Select value={storageId ?? NO_STORAGE} onValueChange={(value) => changeStorage(point, value)} disabled={storage.pending}>
                            <SelectTrigger className="w-44" aria-label={`Estanque de ${point.name}`}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NO_STORAGE}>Sin vincular</SelectItem>
                              {options.map((location) => <SelectItem key={location.id} value={location.id}>{location.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          {storageId ? null : <span className="mt-1 block max-w-44 text-xs text-[var(--color-text-subtle)]">Sin este enlace, lo que se entrega aquí no se descuenta del saldo de ningún estanque.</span>}
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{point.activeLinks}</TableCell>
                        <TableCell className="text-right">
                          <PointRowActions
                            point={point}
                            onGenerate={() => setGenerating(point)}
                            onRename={() => { rename.setMessage(""); setRenaming(point) }}
                            onToggleActive={() => { activation.setMessage(""); setDeactivating(point) }}
                          />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableRoot>
          </div>

          {/* TB6: en el teléfono la fila es una tarjeta con identidad, la acción que resuelve y dos datos. */}
          <div className="grid grid-cols-1 gap-2 md:hidden">
            {points.map((point) => {
              const options = storageLocations.filter((location) => location.worksiteId === point.worksiteId)
              const storageId = point.id in storageOverrides ? storageOverrides[point.id] : point.storageLocationId
              return (
                <ResponsiveDataListCard
                  key={point.id}
                  title={point.name}
                  description={point.worksiteName}
                  status={point.isActive ? null : <Badge variant="neutral">Inactivo</Badge>}
                  actions={
                    <PointRowActions
                      point={point}
                      onGenerate={() => setGenerating(point)}
                      onRename={() => { rename.setMessage(""); setRenaming(point) }}
                      onToggleActive={() => { activation.setMessage(""); setDeactivating(point) }}
                    />
                  }
                >
                  <ResponsiveDataListField label="Tipo">{loadingPointTypeLabel(point.type)}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Enlaces activos">{point.activeLinks}</ResponsiveDataListField>
                  <ResponsiveDataListField label="Estanque" className="col-span-2">
                    <Select value={storageId ?? NO_STORAGE} onValueChange={(value) => changeStorage(point, value)} disabled={storage.pending}>
                      <SelectTrigger className="w-full" aria-label={`Estanque de ${point.name}`}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_STORAGE}>Sin vincular</SelectItem>
                        {options.map((location) => <SelectItem key={location.id} value={location.id}>{location.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    {storageId ? null : <span className="mt-1 block text-xs text-[var(--color-text-subtle)]">Sin este enlace no se descuenta del saldo de ningún estanque.</span>}
                  </ResponsiveDataListField>
                </ResponsiveDataListCard>
              )
            })}
          </div>
        </>
      )}

      <section aria-labelledby="enlaces-emitidos-title" className="space-y-3">
        <div>
          <h2 id="enlaces-emitidos-title" className="text-h3 text-[var(--color-text)]">Enlaces emitidos</h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--color-text-muted)]">
            Cada QR abre el formulario en terreno de un punto de carga. Al revocar un enlace, el QR impreso deja de funcionar al instante.
          </p>
        </div>
        {activeLinks.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">No hay enlaces vigentes. Genera un QR desde un punto de carga.</p>
        ) : (
          <LinksTable rows={activeLinks} ariaLabel="Enlaces vigentes" onRevoke={setRevoking} />
        )}
        {revokedLinks.length > 0 ? (
          <details className="rounded-xl border border-[var(--color-border)] p-4 [&_summary]:cursor-pointer">
            <summary className="text-sm font-semibold text-[var(--color-text)]">Enlaces revocados ({revokedLinks.length})</summary>
            <div className="mt-3"><LinksTable rows={revokedLinks} ariaLabel="Enlaces revocados" framed={false} /></div>
          </details>
        ) : null}
      </section>

      {generating ? (
        <GenerateQrDialog
          point={generating}
          onClose={() => setGenerating(null)}
          onGenerated={(option) => { setGenerated({ option, pointName: generating.name }); setGenerating(null) }}
        />
      ) : null}

      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(next) => { if (!next && !activation.pending) { setDeactivating(null); activation.setMessage("") } }}
        title={deactivating?.isActive ? "¿Desactivar el punto de carga?" : "¿Reactivar el punto de carga?"}
        description={deactivating
          ? deactivating.isActive
            ? deactivationEffect(deactivating)
            : `«${deactivating.name}» vuelve a ofrecerse en el formulario de terreno. Sus QR revocados no se reactivan: si hace falta, genera uno nuevo.`
          : ""}
        confirmLabel={deactivating?.isActive ? "Desactivar punto" : "Reactivar punto"}
        reasonLabel={deactivating?.isActive ? "Motivo de la desactivación" : undefined}
        reasonPlaceholder="Por qué se retira este punto (p. ej. se desmontó el surtidor)"
        variant="destructive"
        loading={activation.pending}
        error={activation.message || undefined}
        onConfirm={(reason) => {
          if (!deactivating) return
          const target = deactivating
          activation.run(
            () => setTaeLoadingPointActiveAction({ id: target.id, isActive: !target.isActive, reason }),
            (result) => { toast.success(result.message ?? "Punto actualizado"); setDeactivating(null) },
          )
        }}
      />

      {renaming ? (
        <RenamePointDialog
          point={renaming}
          operation={rename}
          onClose={() => setRenaming(null)}
        />
      ) : null}

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(next) => { if (!next && !revoke.pending) { setRevoking(null); revoke.setMessage("") } }}
        title="Revocar enlace"
        description={revoking
          ? `El QR «${revoking.label}»${revoking.loadingPointName ? ` de ${revoking.loadingPointName}` : ""} dejará de funcionar al instante y no se puede reactivar. Para volver a cargar con ese punto tendrás que generar un QR nuevo e imprimirlo.`
          : ""}
        confirmLabel="Revocar enlace"
        reasonLabel="Motivo de la revocación"
        reasonPlaceholder="Por qué se revoca este enlace (p. ej. QR extraviado)"
        variant="destructive"
        loading={revoke.pending}
        error={revoke.message || undefined}
        onConfirm={confirmRevoke}
      />
    </div>
  )
}

/**
 * Lo que pasa al desactivar, dicho entero (M8, revisión 2026-12-08). Antes decía
 * «Las cargas ya registradas no cambian», y era cierto sólo para las que ya
 * llegaron: una carga guardada sin señal en un teléfono viaja con el QR del
 * punto, y con el QR revocado el servidor la rechaza al enviarla (no se
 * reintenta). Revocar es deliberado —un QR de un surtidor retirado no debe
 * seguir registrando—, así que lo que corresponde es avisar antes y decir cómo
 * recuperar una rechazada.
 */
function deactivationEffect(point: LoadingPointRow): string {
  const links = point.activeLinks
  const revoked = `«${point.name}» deja de ofrecerse en el formulario de terreno de ${point.worksiteName}`
  if (links === 0) return `${revoked}. Las cargas ya registradas no cambian.`
  return `${revoked} y sus ${links} enlace${links === 1 ? "" : "s"} QR se revoca${links === 1 ? "" : "n"} al instante. `
    + "Las cargas que ya llegaron a la plataforma no cambian, pero las que sigan guardadas sin enviar en un teléfono (por falta de señal) serán rechazadas. "
    + "Antes de desactivar, pide que esos teléfonos se conecten y las envíen; si alguna queda rechazada, reactiva el punto, genera un QR nuevo y reenvíala desde el teléfono con «Corregir y reenviar»."
}

/**
 * Acciones de un punto de carga (UIUX-211). Antes la única era «Generar QR»: un
 * punto creado con un error de tipeo no se podía corregir ni retirar del
 * formulario de terreno, aunque la tabla ya supiera pintar «Inactivo».
 * TB4: la acción frecuente a la vista y las raras en el menú «⋯».
 */
function PointRowActions({ point, onGenerate, onRename, onToggleActive }: {
  point: LoadingPointRow
  onGenerate: () => void
  onRename: () => void
  onToggleActive: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      <Button
        size="sm"
        variant="secondary"
        className="min-h-11 md:min-h-0"
        onClick={onGenerate}
        disabled={!point.isActive}
        aria-label={`Generar QR de ${point.name}`}
        aria-describedby={point.isActive ? undefined : `point-inactive-${point.id}`}
      >
        <QrCode size={15} aria-hidden />Generar QR
      </Button>
      <RowActions
        label={`el punto de carga ${point.name}`}
        actions={[
          { label: "Renombrar", icon: <PencilSimple size={15} aria-hidden />, onSelect: onRename },
          { label: point.isActive ? "Desactivar" : "Reactivar", tone: "danger", icon: <Power size={15} aria-hidden />, onSelect: onToggleActive },
        ]}
      />
      {point.isActive ? null : <span id={`point-inactive-${point.id}`} className="sr-only">Un punto inactivo no entrega QR: reactívalo primero.</span>}
    </div>
  )
}

function RenamePointDialog({ point, operation, onClose }: {
  point: LoadingPointRow
  operation: ReturnType<typeof useOperation>
  onClose: () => void
}) {
  const [name, setName] = React.useState(point.name)
  const nameError = operation.fieldError("name")
  function submit(event: React.FormEvent) {
    event.preventDefault()
    operation.run(
      () => renameTaeLoadingPointAction({ id: point.id, name }),
      (result) => { toast.success(result.message ?? "Nombre actualizado"); onClose() },
    )
  }
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Renombrar punto de carga</DialogTitle>
          <DialogDescription>{point.worksiteName}. El nombre es el que ve el operador en el formulario de terreno.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate>
          <FieldGroup>
            <Field label="Nombre" htmlFor="point-rename" required error={nameError} helper="Único por faena, por ejemplo «Surtidor principal».">
              <Input id="point-rename" value={name} onChange={(event) => setName(event.target.value)} error={Boolean(nameError)} autoComplete="off" />
            </Field>
            {operation.message && operation.messageTone === "error" ? <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{operation.message}</p> : null}
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={operation.pending} disabled={name.trim().length < 2}>Guardar nombre</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function LinksTable({ rows, ariaLabel, onRevoke, framed = true }: { rows: PublicLinkRow[]; ariaLabel: string; onRevoke?: (link: PublicLinkRow) => void; framed?: boolean }) {
  return (
    <TableRoot framed={framed} aria-label={ariaLabel}>
      <Table className="min-w-[720px]">
        <TableHeader>
          <TableRow>
            <TableHead>Enlace</TableHead>
            <TableHead>Punto de carga</TableHead>
            <TableHead>Emitido</TableHead>
            <TableHead>{onRevoke ? "Último uso" : "Revocado"}</TableHead>
            {onRevoke ? <TableHead className="text-right"><span className="sr-only">Acciones</span></TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((link) => (
            <TableRow key={link.id}>
              <TableCell className="font-medium">{link.label}</TableCell>
              <TableCell className="text-[var(--color-text-muted)]">{link.worksiteName}{link.loadingPointName ? ` · ${link.loadingPointName}` : ""}</TableCell>
              <TableCell className="font-mono text-xs tabular-nums text-[var(--color-text-muted)]">{formatDateTime(link.createdAt)}</TableCell>
              <TableCell className="font-mono text-xs tabular-nums text-[var(--color-text-muted)]">
                {onRevoke ? (link.lastUsedAt ? formatDateTime(link.lastUsedAt) : "Sin uso") : link.revokedAt ? formatDateTime(link.revokedAt) : "—"}
              </TableCell>
              {onRevoke ? (
                <TableCell className="text-right">
                  <Button size="sm" variant="ghost-danger" onClick={() => onRevoke(link)} aria-label={`Revocar el enlace ${link.label}`}>Revocar</Button>
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableRoot>
  )
}

function GenerateQrDialog({ point, onClose, onGenerated }: { point: LoadingPointRow; onClose: () => void; onGenerated: (option: PublicFormQrOption) => void }) {
  const op = useOperation()
  const [label, setLabel] = React.useState("")
  function submit(event: React.FormEvent) {
    event.preventDefault()
    op.run(
      () => createTaePublicLinkAction({ worksiteId: point.worksiteId, loadingPointId: point.id, label: label.trim() || point.name }),
      (result) => {
        const accessToken = typeof result.data?.accessToken === "string" ? result.data.accessToken : ""
        const id = typeof result.data?.id === "string" ? result.data.id : ""
        if (!accessToken || !id) { toast.error("No se pudo generar el QR"); return }
        onGenerated({
          id,
          label: `${point.worksiteName} · ${point.name}`,
          url: taeAccessUrl(window.location.origin, accessToken),
          pdfTitle: point.worksiteName,
          pdfFileName: `acceso-carga-${id}.pdf`,
        })
        toast.success("Enlace generado. Descarga o copia el QR ahora.")
      },
    )
  }
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Generar QR</DialogTitle>
          <DialogDescription>{point.worksiteName} · {point.name}. El QR queda limitado a este punto de carga.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate>
          <FieldGroup>
            <Field label="Etiqueta (opcional)" htmlFor="qr-label" helper="Para reconocer este enlace en la lista, p. ej. «Turno noche». Sin etiqueta usa el nombre del punto.">
              <Input id="qr-label" value={label} onChange={(event) => setLabel(event.target.value)} placeholder={point.name} autoComplete="off" />
            </Field>
            {op.message ? <p role="alert" className="text-sm text-[var(--color-danger-ink)]">{op.message}</p> : null}
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={op.pending}>Generar QR</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
