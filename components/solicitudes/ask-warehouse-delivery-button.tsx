"use client"

import * as React from "react"
import { Package } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { useOperation } from "@/lib/hooks/use-operation"
import { askWarehouseDeliveryAction } from "@/app/(app)/solicitudes/actions"

/**
 * «Pedir entrega a bodega» (M23): quien aprueba o compra ve que la bodega de la faena ya tiene lo que se pide y puede pedir que lo
 * entreguen contra la solicitud, en vez de comprarlo otra vez. Reutiliza el aviso de SRE-4 (regla `deliveries_create`).
 *
 * Es una acción secundaria y no frena nada (D38): aprobar o comprar siguen disponibles. Es un handler imperativo, no un `<form>`,
 * así que usa `useOperation`; el aviso sale desde el propio handler y sobrevive a la fila si ésta se desmonta al revalidar.
 */
export function AskWarehouseDeliveryButton({ requestId, requestCode, itemName, className }: {
  requestId: string
  requestCode: string
  /** Nombra la línea en el nombre accesible: en una lista hay un botón por línea. */
  itemName?: string
  className?: string
}) {
  const { pending, run } = useOperation({ feedback: "toast" })
  const [asked, setAsked] = React.useState(false)

  if (asked) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-info-ink)]" role="status">
        <Package size={13} aria-hidden />
        Entrega pedida a bodega
      </span>
    )
  }
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className={className}
      loading={pending}
      disabled={pending}
      aria-label={`Pedir entrega a bodega${itemName ? `: ${itemName}` : ""} de ${requestCode}`}
      onClick={() => run(() => askWarehouseDeliveryAction({ requestId }), () => setAsked(true))}
    >
      Pedir entrega a bodega
    </Button>
  )
}
