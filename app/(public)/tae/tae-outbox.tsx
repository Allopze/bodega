"use client"

import * as React from "react"
import { ArrowsClockwise } from "@phosphor-icons/react"
import { BigButton } from "@/components/combustibles/field-load/big-controls"
import { formatDateTime, formatQty } from "@/lib/utils"
import type { QueuedTaeSubmission } from "@/lib/pwa/tae-offline-queue"

/** Lo que la cola sabe de una carga, en palabras: equipo, litros y cuándo se registró. */
function submissionDetail(item: QueuedTaeSubmission): string {
  const payload = item.payload
  const vehicle = [payload.equipmentCode, payload.plate].filter((value): value is string => typeof value === "string" && value.length > 0)
  const liters = typeof payload.liters === "number" ? `${formatQty(payload.liters, "L")}` : null
  return [vehicle.length > 0 ? vehicle.join(" · ") : null, liters].filter(Boolean).join(" · ")
}

/**
 * Cola del dispositivo: cargas sin enviar (con reintento uno a uno) y cargas que
 * el servidor rechazó (se corrigen y reenvían, o se descartan con confirmación).
 *
 * Antes sólo aparecían las rechazadas y las pendientes eran un contador gris de
 * 14 px: una carga que no salía no se podía ver ni empujar (UIUX-88).
 */
export function TaeOutbox({
  pending,
  failed,
  onFix,
  onDiscard,
  onRetry,
}: {
  pending: QueuedTaeSubmission[]
  failed: QueuedTaeSubmission[]
  onFix: (item: QueuedTaeSubmission) => void
  onDiscard: (id: string) => void
  onRetry?: (item: QueuedTaeSubmission) => void
}) {
  const [confirming, setConfirming] = React.useState<string | null>(null)
  if (pending.length === 0 && failed.length === 0) return null
  return (
    <>
      {pending.length > 0 ? (
        <section className="mb-5 space-y-3 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface-2)] p-4" aria-label="Cargas sin enviar">
          <p className="text-lg font-semibold text-[var(--color-text)]">
            {pending.length === 1 ? "1 carga esperando salir de este teléfono" : `${pending.length} cargas esperando salir de este teléfono`}
          </p>
          <ul className="space-y-3">
            {pending.map((item) => (
              <li key={item.id} className="space-y-1 text-base text-[var(--color-text)]">
                <p className="font-medium">{submissionDetail(item) || "Carga de combustible"}</p>
                <p className="text-sm text-[var(--color-text-muted)]">
                  Registrada el {formatDateTime(item.createdAt)}.
                  {item.attempts > 0 ? ` Intentos de envío: ${formatQty(item.attempts)}.` : ""}
                  {item.lastError ? ` Último aviso: ${item.lastError}` : ""}
                </p>
                {onRetry ? (
                  <BigButton type="button" variant="secondary" onClick={() => onRetry(item)}>
                    <ArrowsClockwise size={22} aria-hidden="true" /> Enviar ahora
                  </BigButton>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {failed.length > 0 ? (
        <section className="mb-5 space-y-3 rounded-[var(--radius-md)] border border-[var(--color-danger-line)] bg-[var(--color-danger-tint)] p-4" aria-label="Cargas rechazadas">
          <p className="text-lg font-semibold text-[var(--color-danger-ink)]">
            {failed.length === 1 ? "Hay 1 carga que no se pudo enviar" : `Hay ${failed.length} cargas que no se pudieron enviar`}
          </p>
          <ul className="space-y-4">
            {failed.map((item) => (
              <li key={item.id} className="space-y-2 text-base text-[var(--color-danger-ink)]">
                <p className="font-medium">{submissionDetail(item) || "Carga de combustible"}</p>
                <p><strong>{item.lastError ?? "La plataforma rechazó esta carga."}</strong></p>
                <p className="text-sm">Registrada el {formatDateTime(item.createdAt)}. Corrígela y vuelve a enviarla.</p>
                {confirming === item.id ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold">Se perderá esta carga y sus fotos.</span>
                    <BigButton type="button" variant="destructive" onClick={() => { setConfirming(null); onDiscard(item.id) }}>Sí, descartar</BigButton>
                    <BigButton type="button" variant="secondary" onClick={() => setConfirming(null)}>No</BigButton>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <BigButton type="button" onClick={() => onFix(item)}>Corregir y reenviar</BigButton>
                    <BigButton type="button" variant="secondary" onClick={() => setConfirming(item.id)}>Descartar</BigButton>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}
