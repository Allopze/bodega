import { Badge } from "@/components/ui/badge"
import { Callout } from "@/components/ui/callout"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { VehicleTransferHistoryRow } from "@/lib/services/fleet-transfers"
import { formatDate, formatDateTime } from "@/lib/utils"

/** Faena que no administras: su nombre no se muestra, pero el traslado sí (folio, fecha, motivo). */
const OUT_OF_SCOPE = "otra faena"

/**
 * Traslados del equipo, del más reciente al más antiguo: de dónde a dónde, desde cuándo, quién lo autorizó y quién
 * lo registró, con su motivo. Un traslado anulado sigue en la lista, marcado, con el motivo de la anulación.
 *
 * `blockedReason` es lo que impide cambiar de faena ahora (OT abierta, equipo dado de baja); se dice aquí porque es
 * donde se buscaría el botón. Sin traslados, el estado vacío lo dice en vez de quedar en blanco.
 */
export function VehicleTransfersCard({ rows, blockedReason }: {
  rows: VehicleTransferHistoryRow[]
  blockedReason: string | null
}) {
  return (
    <Card id="traslados" className="scroll-mt-4">
      <CardHeader><CardTitle as="h2" className="text-base">Traslados de faena</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {blockedReason && <Callout tone="warning">{blockedReason}</Callout>}
        {rows.length === 0 ? (
          <p className="text-sm text-[var(--color-text-muted)]">Sin traslados registrados.</p>
        ) : (
          <ol className="divide-y divide-[var(--color-border)]">
            {rows.map((row) => (
              <li key={row.transferId} className="grid gap-1 py-3 text-sm sm:grid-cols-[12rem_1fr] sm:gap-4">
                <div className="space-y-0.5">
                  <p className="font-mono text-xs text-[var(--color-text-muted)]">{row.folio}</p>
                  <p className="font-medium">{formatDate(row.effectiveDate)}</p>
                  {row.voidedAt && <Badge variant="danger" title={row.voidReason ?? undefined}>Anulado</Badge>}
                </div>
                <div className="space-y-1 text-xs text-[var(--color-text-muted)]">
                  <p className="text-sm text-[var(--color-text)]">
                    De {row.fromWorksiteName ?? OUT_OF_SCOPE} a {row.toWorksiteName ?? OUT_OF_SCOPE}
                  </p>
                  <p>Motivo: {row.reason}</p>
                  <p>Autorizado por {row.authorizedBy} · registrado por {row.createdByName ?? "—"} el {formatDateTime(row.createdAt)}</p>
                  {row.voidedAt && (
                    <p>Anulado el {formatDate(row.voidedAt)}{row.voidReason ? `: ${row.voidReason}` : ""}</p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
