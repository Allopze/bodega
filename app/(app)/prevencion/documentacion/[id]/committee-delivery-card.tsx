"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { MetaBadge } from "@/components/states/state-badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DatePicker } from "@/components/ui/date-picker"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useOperation } from "@/lib/hooks/use-operation"
import { formatDate, todayInChile } from "@/lib/utils"
import type { DocumentCommitteeDeliveryView } from "@/lib/services/prevention-documents/committee-delivery"
import { deliverDocumentToCommitteeAction, getDocumentCommitteeDeliveriesAction } from "./actions/committee-delivery"

/**
 * «Entregar al CPHS» (GOB-09, art. 46 DS 44): deja registrado que la versión
 * vigente del documento se entregó al comité paritario de la faena, con fecha y
 * quién la recibió. Sirve para el Reglamento Interno, el PTS, la difusión de la
 * MIPER, el programa y cualquier otro documento (tipo «Otro»).
 *
 * Carga sus datos al montarse: la pestaña Distribución no recibe esta lista de
 * su página, y así no se toca el contrato del detalle documental.
 */
export function CommitteeDeliveryCard({ documentId, canDeliver, isArchived }: {
  documentId: string
  canDeliver: boolean
  isArchived: boolean
}) {
  const router = useRouter()
  const operation = useOperation({ feedback: "toast" })
  const [view, setView] = React.useState<DocumentCommitteeDeliveryView | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [deliveredOn, setDeliveredOn] = React.useState(todayInChile())
  const [receivedBy, setReceivedBy] = React.useState("")
  const [refreshKey, setRefreshKey] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    void getDocumentCommitteeDeliveriesAction(documentId).then((result) => {
      if (cancelled) return
      if (result.ok) { setView(result.view); setError(null) } else setError(result.message)
    }).catch(() => { if (!cancelled) setError("No se pudo cargar las entregas al comité.") })
    return () => { cancelled = true }
  }, [documentId, refreshKey])

  if (error) return null
  if (!view) return null

  const submit = () => {
    operation.run(
      () => deliverDocumentToCommitteeAction({ documentId, deliveredOn, receivedByName: receivedBy.trim() || undefined }),
      (result) => {
        if (result.ok) { setReceivedBy(""); setRefreshKey((key) => key + 1); router.refresh() }
      },
    )
  }

  return (
    <Card as="section" aria-labelledby="committee-delivery-title">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle as="h2" id="committee-delivery-title">Entrega al comité paritario</CardTitle>
          {view.currentVersionId ? (
            <MetaBadge meta={view.currentDelivered
              ? { label: `Versión ${view.currentVersionNumber} entregada`, variant: "success" }
              : { label: `Versión ${view.currentVersionNumber} sin entregar`, variant: "warning" }} />
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="max-w-3xl text-sm text-[var(--color-text-muted)]">
          El art. 46 del DS 44 pide entregar al comité la documentación preventiva. Registra aquí cuándo se entregó esta versión
          ({view.kindLabel.toLowerCase()}) al comité de la faena y quién la recibió.
        </p>

        {view.deliveries.length > 0 ? (
          <ul className="divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
            {view.deliveries.map((delivery) => (
              <li key={delivery.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-medium text-[var(--color-text)]">{delivery.committeeName}</span>
                  <span className="text-[var(--color-text-subtle)]"> · {delivery.versionLabel}</span>
                </span>
                <span className="text-xs text-[var(--color-text-muted)]">
                  {formatDate(delivery.deliveredOn)}
                  {delivery.receivedByName ? ` · lo recibió ${delivery.receivedByName}` : " · sin nombre de quien recibió"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-[var(--color-text-muted)]">Todavía no se registra ninguna entrega de este documento al comité.</p>
        )}

        {canDeliver && view.currentVersionId && !isArchived && !view.currentDelivered ? (
          <form
            className="grid gap-3 md:grid-cols-[12rem_minmax(14rem,1fr)_auto] md:items-end"
            onSubmit={(event) => { event.preventDefault(); submit() }}
          >
            <Field label="Fecha de entrega" htmlFor="committee-delivery-date" required>
              <DatePicker id="committee-delivery-date" value={deliveredOn} onChange={setDeliveredOn} max={todayInChile()} />
            </Field>
            <Field label="Quién la recibió" htmlFor="committee-delivery-received-by" hint="Nombre de quien recibe por el comité">
              <Input id="committee-delivery-received-by" value={receivedBy} maxLength={120} onChange={(event) => setReceivedBy(event.target.value)} />
            </Field>
            <Button type="submit" className="min-h-11 sm:min-h-0" loading={operation.pending}>Entregar al CPHS</Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  )
}
