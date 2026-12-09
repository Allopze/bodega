"use client"

import * as React from "react"
import Link from "next/link"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { Card } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useOperation } from "@/lib/hooks/use-operation"
import type { MiperDiffusionView } from "@/lib/services/miper/diffusion"
import { formatDate, formatDateTime, todayInChile } from "@/lib/utils"
import { linkMiperDiffusionDocumentAction, loadMiperDiffusionAction, recordMiperDeliveryAction } from "./diffusion-actions"

/**
 * «Difusión de esta versión» (RIE-08), en Inicio bajo la cobertura. Ata a la
 * versión sellada vigente (con su huella) lo que el art. 7 del DS 44 pide
 * registrar: la difusión a la dotación (documentos `MIPER-DIF` con sus acuses)
 * y la entrega al CPHS. Un documento de difusión de una versión anterior no
 * cuenta como difusión de ésta y se rotula.
 *
 * Carga sus datos al montarse: el panel de Inicio es un componente de cliente
 * que no recibe esta información de la página.
 */
export function DiffusionCard({ matrixId }: { matrixId: string }) {
  const operation = useOperation({ feedback: "toast" })
  const [view, setView] = React.useState<MiperDiffusionView | null>(null)
  const [canRegister, setCanRegister] = React.useState(false)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [deliveredOn, setDeliveredOn] = React.useState(todayInChile())
  const [receivedBy, setReceivedBy] = React.useState("")

  React.useEffect(() => {
    let cancelled = false
    void loadMiperDiffusionAction({ matrixId }).then((result) => {
      if (cancelled || !result.ok || !result.data) return
      setView(result.data.view as MiperDiffusionView)
      setCanRegister(Boolean(result.data.canRegister))
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [matrixId, reloadKey])

  if (!view?.sealed) return null
  const { sealed } = view
  const forThis = view.documents.filter((doc) => doc.relation === "esta")
  const older = view.documents.filter((doc) => doc.relation === "anterior")
  const delivered = view.deliveries.length > 0
  const reload = () => setReloadKey((key) => key + 1)

  return (
    <Card as="section" aria-labelledby="miper-difusion" className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="miper-difusion" className="text-sm font-semibold">Difusión de esta versión</h2>
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Versión {sealed.versionNumber} sellada el {formatDateTime(sealed.approvedAt)} · huella <code title={sealed.sha256}>{sealed.sha256.slice(0, 12)}</code>.
            El art. 7 del DS 44 pide que la matriz esté informada a las personas trabajadoras, al comité y a la línea de mando, con registro.
          </p>
        </div>
      </div>

      <h3 className="mt-4 text-sm font-medium">A la dotación</h3>
      {forThis.length === 0 ? (
        <Callout tone="warning" className="mt-2" title="Esta versión no tiene difusión registrada">
          {older.length > 0
            ? "Los documentos de difusión que existen son de una versión anterior."
            : "No hay un documento de difusión de la MIPER en esta faena."}
          {" "}Registra la difusión como documento de tipo «Difusión de la matriz de riesgos MIPER» y asígnalo a la dotación.
          <span className="mt-2 block">
            <Button asChild size="sm" variant="secondary" className="min-h-11 sm:min-h-0">
              <Link href="/prevencion/documentacion">Registrar difusión en Documentación</Link>
            </Button>
          </span>
        </Callout>
      ) : null}
      {view.documents.length > 0 && (
        <ul className="mt-2 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
          {view.documents.map((doc) => (
            <li key={doc.documentId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <Link href={`/prevencion/documentacion/${doc.documentId}`} className="font-medium text-[var(--color-text)] hover:underline">{doc.title}</Link>
                <span className="block text-xs text-[var(--color-text-subtle)]">
                  Cargado el {formatDate(doc.createdAt)}
                  {doc.linkedBy === "fecha" ? " · versión inferida por la fecha" : ""}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-xs tabular-nums text-[var(--color-text-muted)]">
                  {doc.ackTotal === 0 ? "Sin destinatarios" : `${doc.ackDone} de ${doc.ackTotal} acusaron`}
                </span>
                {doc.relation === "anterior"
                  ? <MetaBadge meta={{ label: "Difusión de una versión anterior", variant: "warning" }} />
                  : <MetaBadge meta={{ label: "De esta versión", variant: "success" }} />}
                {canRegister && doc.relation === "esta" && doc.linkedBy === "fecha" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-11 sm:min-h-0"
                    disabled={operation.pending}
                    onClick={() => operation.run(() => linkMiperDiffusionDocumentAction({ matrixId, documentId: doc.documentId }), reload)}
                  >
                    Atar a esta versión
                  </Button>
                ) : null}
                {canRegister && doc.relation === "anterior" && doc.linkedBy === "fecha" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-11 sm:min-h-0"
                    disabled={operation.pending}
                    onClick={() => operation.run(() => linkMiperDiffusionDocumentAction({ matrixId, documentId: doc.documentId }), reload)}
                  >
                    Difunde esta versión
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}

      <h3 className="mt-4 text-sm font-medium">Al comité paritario</h3>
      {delivered ? (
        <ul className="mt-2 divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
          {view.deliveries.map((delivery) => (
            <li key={delivery.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm">
              <span className="font-medium">{delivery.committeeName}</span>
              <span className="text-xs text-[var(--color-text-muted)]">
                Entregada el {formatDate(delivery.deliveredOn)}{delivery.receivedByName ? ` · la recibió ${delivery.receivedByName}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : view.committee ? (
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">Esta versión no se ha entregado a {view.committee.name}.</p>
      ) : (
        <p className="mt-2 text-sm text-[var(--color-text-muted)]">La faena no tiene un comité paritario activo (puede tener un Delegado de seguridad).</p>
      )}
      {canRegister && !delivered && view.committee ? (
        <form
          className="mt-3 grid gap-3 md:grid-cols-[12rem_minmax(14rem,1fr)_auto] md:items-end"
          onSubmit={(event) => {
            event.preventDefault()
            operation.run(() => recordMiperDeliveryAction({ matrixId, deliveredOn, receivedByName: receivedBy.trim() || undefined }), () => { setReceivedBy(""); reload() })
          }}
        >
          <Field label="Fecha de entrega" htmlFor="miper-delivery-date" required>
            <DatePicker id="miper-delivery-date" value={deliveredOn} onChange={setDeliveredOn} max={todayInChile()} />
          </Field>
          <Field label="Quién la recibió" htmlFor="miper-delivery-received-by" hint="Nombre de quien recibe por el comité">
            <Input id="miper-delivery-received-by" value={receivedBy} maxLength={120} onChange={(event) => setReceivedBy(event.target.value)} />
          </Field>
          <Button type="submit" className="min-h-11 sm:min-h-0" loading={operation.pending}>Registrar entrega al CPHS</Button>
        </form>
      ) : null}
    </Card>
  )
}
